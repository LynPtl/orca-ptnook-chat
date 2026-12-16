// Ptnook chat worker: owns one WebSocket to the room, the message buffer, polling and config.
import type { OrcaWorkerApi } from 'orca/worker'
import { MessageBuffer } from './buffer'
import { buildWsUrl, DEFAULT_SERVER, normalizeConfig, sanitizeRoom } from './net'
import { PollHub } from './poll'
import type { ChatConfig, ChatSendResult, ChatState, ChatStatus } from './protocol'

const CONFIG_KEY = 'config'
const DEFAULT_POLL_MS = 15000
const MAX_POLL_MS = 20000
const RECONNECT_MIN_MS = 500
const RECONNECT_MAX_MS = 8000

let deactivateCurrent: (() => void) | null = null

export default function activate(orca: OrcaWorkerApi): void {
  let deactivated = false
  let config: ChatConfig | null = null
  let loaded = false
  let loadPromise: Promise<void> | null = null
  let socket: WebSocket | null = null
  let generation = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let reconnectDelay = RECONNECT_MIN_MS
  let status: ChatStatus = 'idle'
  let online = 0
  let error = ''
  const buffer = new MessageBuffer(100)
  const hub = new PollHub()

  function currentState(): ChatState {
    return {
      configured: Boolean(config && config.room),
      server: config?.server ?? DEFAULT_SERVER,
      room: config?.room ?? '',
      nick: config?.nick ?? '',
      connected: status === 'open',
      online,
      status,
      error,
      messages: buffer.snapshot()
    }
  }

  async function ensureLoaded(): Promise<void> {
    if (loaded) return
    if (!loadPromise) {
      loadPromise = (async () => {
        try {
          const stored = await orca.storage.get(CONFIG_KEY)
          if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
            const record = stored as Record<string, unknown>
            const parsed = normalizeConfig({
              server: record.server,
              room: record.room,
              nick: record.nick
            })
            if (parsed.ok) config = parsed.config
          }
        } catch {
          // Storage unreadable: start unconfigured instead of failing the worker.
        }
        loaded = true
      })()
    }
    await loadPromise
  }

  function teardownSocket(): void {
    generation++
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
    const ws = socket
    socket = null
    if (ws) {
      ws.onopen = null
      ws.onmessage = null
      ws.onclose = null
      ws.onerror = null
      try {
        ws.close()
      } catch {
        // Ignore close failures on a socket that never opened.
      }
    }
  }

  function scheduleReconnect(): void {
    if (deactivated || !config || !config.room || reconnectTimer) return
    const delay = reconnectDelay
    reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined
      if (deactivated || !config) return
      connect()
    }, delay)
  }

  function handleFrame(raw: unknown): void {
    if (typeof raw !== 'string') return
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
    const frame = parsed as Record<string, unknown>
    switch (frame.type) {
      case 'history': {
        buffer.replace(frame.items, Date.now())
        hub.bump()
        break
      }
      case 'chat': {
        if (typeof frame.text !== 'string' || !frame.text) return
        const nick = typeof frame.nick === 'string' && frame.nick ? frame.nick : '访客'
        const ts = typeof frame.ts === 'number' && Number.isFinite(frame.ts) ? frame.ts : Date.now()
        buffer.append('chat', frame.text, { nick, ts })
        hub.bump()
        break
      }
      case 'system': {
        if (typeof frame.text !== 'string' || !frame.text) return
        const ts = typeof frame.ts === 'number' && Number.isFinite(frame.ts) ? frame.ts : Date.now()
        buffer.append('system', frame.text, { ts })
        hub.bump()
        break
      }
      case 'presence': {
        if (typeof frame.count === 'number' && Number.isFinite(frame.count)) {
          const count = Math.max(0, Math.floor(frame.count))
          if (count !== online) {
            online = count
            hub.bump()
          }
        }
        break
      }
      case 'ddz_error': {
        if (typeof frame.text === 'string' && frame.text) {
          buffer.append('system', '⚠️ ' + frame.text, { ts: Date.now() })
          hub.bump()
        }
        break
      }
      case 'poker_error': {
        if (typeof frame.text === 'string' && frame.text) {
          buffer.append('system', '♠ ' + frame.text, { ts: Date.now() })
          hub.bump()
        }
        break
      }
      default:
        break
    }
  }

  function connect(): void {
    if (deactivated || !config || !config.room) return
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) {
      return
    }
    teardownSocket()

    let url: string
    try {
      url = buildWsUrl(config.server, config.room, config.nick)
    } catch (err) {
      status = 'closed'
      error = err instanceof Error ? err.message : '服务器地址无效'
      hub.bump()
      scheduleReconnect()
      return
    }

    const myGeneration = generation
    let ws: WebSocket
    status = 'connecting'
    error = ''
    hub.bump()
    try {
      ws = new WebSocket(url)
    } catch {
      status = 'closed'
      error = '无法创建连接'
      hub.bump()
      scheduleReconnect()
      return
    }
    socket = ws

    ws.onopen = () => {
      if (myGeneration !== generation || socket !== ws) return
      status = 'open'
      error = ''
      reconnectDelay = RECONNECT_MIN_MS
      hub.bump()
    }
    ws.onmessage = (event) => {
      if (myGeneration !== generation || socket !== ws) return
      handleFrame(event.data)
    }
    ws.onclose = () => {
      if (myGeneration !== generation || socket !== ws) return
      socket = null
      status = 'closed'
      online = 0
      hub.bump()
      scheduleReconnect()
    }
    ws.onerror = () => {
      // A close event follows; nothing else to do here.
    }
  }

  async function ensureReady(): Promise<void> {
    await ensureLoaded()
    if (deactivated || !config || !config.room) return
    if (!socket && !reconnectTimer && status !== 'connecting') connect()
  }

  orca.panels.handle('chat.snapshot', async (_input, context) => {
    await ensureReady()
    const version = hub.current
    const next = currentState()
    hub.record(context?.panel?.id ?? 'default', version)
    return next
  })

  orca.panels.handle('chat.poll', async (input, context) => {
    await ensureReady()
    const id = context?.panel?.id ?? 'default'
    const requested =
      input && typeof input.waitMs === 'number' && Number.isFinite(input.waitMs)
        ? input.waitMs
        : DEFAULT_POLL_MS
    const waitMs = Math.max(0, Math.min(MAX_POLL_MS, requested))
    await hub.wait(id, waitMs, context.signal)
    const version = hub.current
    const next = currentState()
    hub.record(id, version)
    return next
  })

  orca.panels.handle('chat.configure', async (input) => {
    await ensureLoaded()
    const raw =
      input && typeof input === 'object' && !Array.isArray(input)
        ? (input as Record<string, unknown>)
        : {}
    const room = sanitizeRoom(raw.room)
    if (!room) {
      teardownSocket()
      config = null
      status = 'idle'
      online = 0
      error = ''
      buffer.clear()
      try {
        await orca.storage.delete(CONFIG_KEY)
      } catch {
        // Disconnect still succeeds in memory.
      }
      hub.bump()
      return currentState()
    }

    const parsed = normalizeConfig({ server: raw.server, room, nick: raw.nick })
    if (!parsed.ok) {
      error = parsed.error
      hub.bump()
      return currentState()
    }

    config = parsed.config
    try {
      await orca.storage.set(CONFIG_KEY, { ...config })
    } catch {
      error = '保存配置失败'
      hub.bump()
      return currentState()
    }

    teardownSocket()
    buffer.clear()
    online = 0
    error = ''
    status = 'idle'
    reconnectDelay = RECONNECT_MIN_MS
    hub.bump()
    connect()
    return currentState()
  })

  orca.panels.handle('chat.send', async (input): Promise<ChatSendResult> => {
    await ensureReady()
    const raw =
      input && typeof input === 'object' && !Array.isArray(input)
        ? (input as Record<string, unknown>)
        : {}
    const text = typeof raw.text === 'string' ? raw.text.trim() : ''
    if (!text) return { ok: false, error: '消息不能为空' }
    if (!config || !config.room) return { ok: false, error: '未连接' }
    if (status !== 'open' || !socket || socket.readyState !== WebSocket.OPEN) {
      return { ok: false, error: '未连接' }
    }
    try {
      socket.send(JSON.stringify({ type: 'chat', text }))
      return { ok: true }
    } catch {
      return { ok: false, error: '发送失败' }
    }
  })

  deactivateCurrent = () => {
    deactivated = true
    teardownSocket()
    hub.cancelAll()
  }
}

export function deactivate(): void {
  deactivateCurrent?.()
  deactivateCurrent = null
}
