import { renderMd } from './markdown.js'
import { buildWebUrl } from './web-url.js'

const DEFAULT_SERVER = 'http://101.200.130.139:8089'
const POLL_WAIT_MS = 15000
const POLL_TIMEOUT_MS = 25000
const BACKOFF_MS = [1000, 5000, 15000]

const byId = (id) => document.getElementById(id)
const els = {
  loading: byId('loading'),
  setupView: byId('setup-view'),
  chatView: byId('chat-view'),
  settingsView: byId('settings-view'),
  setupForm: byId('setup-form'),
  setupServer: byId('setup-server'),
  setupRoom: byId('setup-room'),
  setupNick: byId('setup-nick'),
  setupError: byId('setup-error'),
  setupSubmit: byId('setup-submit'),
  settingsForm: byId('settings-form'),
  cfgServer: byId('cfg-server'),
  cfgRoom: byId('cfg-room'),
  cfgNick: byId('cfg-nick'),
  settingsError: byId('settings-error'),
  settingsSave: byId('settings-save'),
  settingsDisconnect: byId('settings-disconnect'),
  settingsCancel: byId('settings-cancel'),
  roomName: byId('room-name'),
  onlineCount: byId('online-count'),
  statusDot: byId('status-dot'),
  openWebBtn: byId('open-web-btn'),
  settingsBtn: byId('settings-btn'),
  connectionHint: byId('connection-hint'),
  messageScroll: byId('message-scroll'),
  messages: byId('messages'),
  newMessagesBtn: byId('new-messages'),
  composerError: byId('composer-error'),
  composerForm: byId('composer'),
  composerInput: byId('composer-input'),
  sendBtn: byId('send-btn')
}

/** @type {any} */
let state = null
let settingsOpen = false
let pollDown = false
let pollGeneration = 0
let backoffIndex = 0
let disposed = false
let currentView = 'loading'
let lastRenderedKey = ''
/** @type {any[]} */
let previousMessages = []
let pendingNewMessages = false
let sending = false
/** @type {AbortController | null} */
let currentPollAbort = null

function errorMessage(error) {
  if (!error) return '未知错误'
  if (typeof error === 'string') return error
  if (typeof error.message === 'string' && error.message) {
    return error.code ? `${error.code}: ${error.message}` : error.message
  }
  if (typeof error.code === 'string') return error.code
  return '未知错误'
}

function formatTime(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return ''
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function showView(name) {
  currentView = name
  els.loading.hidden = name !== 'loading'
  els.setupView.hidden = name !== 'setup'
  els.chatView.hidden = name !== 'chat'
  els.settingsView.hidden = name !== 'settings'
}

function fillForm(prefix, values) {
  const server = prefix === 'setup' ? els.setupServer : els.cfgServer
  const room = prefix === 'setup' ? els.setupRoom : els.cfgRoom
  const nick = prefix === 'setup' ? els.setupNick : els.cfgNick
  server.value = values.server || DEFAULT_SERVER
  room.value = values.room || ''
  nick.value = values.nick || ''
}

function setFormError(prefix, message) {
  const el = prefix === 'setup' ? els.setupError : els.settingsError
  el.textContent = message || ''
  el.hidden = !message
}

function setComposerError(message) {
  els.composerError.textContent = message || ''
  els.composerError.hidden = !message
}

function nearBottom() {
  const box = els.messageScroll
  return box.scrollHeight - box.scrollTop - box.clientHeight <= 40
}

function hideNewMessagesButton() {
  pendingNewMessages = false
  els.newMessagesBtn.hidden = true
}

function scrollToBottom() {
  els.messageScroll.scrollTop = els.messageScroll.scrollHeight
  hideNewMessagesButton()
}

function effectiveConnection() {
  if (!state || pollDown) {
    return { label: '未连接', dot: 'closed', connected: false }
  }
  if (state.connected && state.status === 'open') {
    return { label: '已连接', dot: 'open', connected: true }
  }
  if (state.status === 'connecting') {
    return { label: '连接中…', dot: 'connecting', connected: false }
  }
  if (state.status === 'closed') {
    return { label: '已断开，重连中', dot: 'closed', connected: false }
  }
  if (state.status === 'open') {
    return { label: '连接中…', dot: 'connecting', connected: false }
  }
  return { label: '未连接', dot: 'closed', connected: false }
}

function renderHeaderAndComposer() {
  const conn = effectiveConnection()
  els.roomName.textContent = state.room || ''
  els.roomName.title = state.room || ''
  els.onlineCount.textContent = `在线 ${Number.isFinite(state.online) ? state.online : 0} 人`
  els.statusDot.className = `dot ${conn.dot}`
  els.statusDot.title = conn.label
  els.statusDot.setAttribute('aria-label', conn.label)
  const webUrl = currentWebUrl()
  els.openWebBtn.disabled = !webUrl
  els.openWebBtn.title = webUrl
    ? `在浏览器打开 Ptnook 网页房间：${webUrl}`
    : '当前没有可打开的网页房间：请先连接聊天室'
  els.sendBtn.disabled = !conn.connected
  if (conn.connected) {
    els.connectionHint.hidden = true
    els.connectionHint.textContent = ''
  } else {
    const detail = !pollDown && state.error ? ` · ${state.error}` : ''
    els.connectionHint.textContent = `${conn.label}${detail}`
    els.connectionHint.hidden = false
  }
}

function messagesKey(messages) {
  if (!messages.length) return '0'
  return `${messages.length}|${messages[0].seq}|${messages[messages.length - 1].seq}`
}

function renderMessages(messages, ownNick) {
  const frag = document.createDocumentFragment()
  for (const message of messages) {
    const li = document.createElement('li')
    if (message.kind === 'system') {
      li.className = 'msg sys'
      li.textContent = String(message.text ?? '')
    } else {
      const own = Boolean(ownNick) && message.nick === ownNick
      li.className = own ? 'msg own' : 'msg'
      const meta = document.createElement('div')
      meta.className = 'msg-meta'
      const nick = document.createElement('span')
      nick.className = 'nick'
      nick.textContent = String(message.nick || '访客')
      const time = document.createElement('span')
      time.className = 'time'
      time.textContent = formatTime(message.ts)
      meta.append(nick, time)
      const body = document.createElement('div')
      body.className = 'msg-body'
      body.innerHTML = renderMd(typeof message.text === 'string' ? message.text : '')
      li.append(meta, body)
    }
    frag.appendChild(li)
  }
  els.messages.replaceChildren(frag)
}

function updateViews() {
  if (!state) return
  if (!state.configured) {
    settingsOpen = false
    if (currentView !== 'setup') {
      showView('setup')
      fillForm('setup', { server: state.server || DEFAULT_SERVER, room: '', nick: '' })
      setFormError('setup', '')
    }
    return
  }
  if (settingsOpen) {
    if (currentView !== 'settings') {
      showView('settings')
      fillForm('settings', { server: state.server, room: state.room, nick: state.nick })
      setFormError('settings', '')
    }
    return
  }
  if (currentView !== 'chat') showView('chat')
  renderHeaderAndComposer()
}

function applyState(next) {
  if (!next || typeof next !== 'object') return
  state = next
  const messages = Array.isArray(next.messages) ? next.messages : []
  const wasNearBottom = nearBottom()
  const key = messagesKey(messages)
  if (key !== lastRenderedKey) {
    const prevLastSeq =
      previousMessages.length > 0 ? previousMessages[previousMessages.length - 1].seq : null
    const firstRender = lastRenderedKey === ''
    renderMessages(messages, next.nick)
    lastRenderedKey = key
    previousMessages = messages
    if (firstRender || wasNearBottom) {
      scrollToBottom()
    } else {
      const newLastSeq = messages.length > 0 ? messages[messages.length - 1].seq : null
      if (newLastSeq !== null && (prevLastSeq === null || newLastSeq > prevLastSeq)) {
        pendingNewMessages = true
        els.newMessagesBtn.hidden = false
      }
    }
  }
  updateViews()
}

function resetChatUi() {
  previousMessages = []
  lastRenderedKey = ''
  hideNewMessagesButton()
  els.messages.replaceChildren()
  setComposerError('')
  els.composerInput.value = ''
  els.composerInput.style.height = ''
  els.connectionHint.hidden = true
}

function autoGrowComposer() {
  const input = els.composerInput
  input.style.height = 'auto'
  input.style.height = `${Math.min(input.scrollHeight, 96)}px`
}

function sleep(ms) {
  const { promise, resolve } = Promise.withResolvers()
  setTimeout(resolve, ms)
  return promise
}

function stopPolling() {
  pollGeneration++
  if (currentPollAbort) {
    currentPollAbort.abort()
    currentPollAbort = null
  }
}

function restartPolling() {
  if (disposed) return
  if (currentPollAbort) {
    currentPollAbort.abort()
    currentPollAbort = null
  }
  backoffIndex = 0
  const generation = ++pollGeneration
  void pollLoop(generation)
}

async function pollLoop(generation) {
  while (!disposed && generation === pollGeneration) {
    if (document.hidden) return
    const controller = new AbortController()
    currentPollAbort = controller
    try {
      const next = await orca.plugin.request(
        'chat.poll',
        { waitMs: POLL_WAIT_MS },
        { timeoutMs: POLL_TIMEOUT_MS, signal: controller.signal }
      )
      if (disposed || generation !== pollGeneration) return
      pollDown = false
      backoffIndex = 0
      applyState(next)
    } catch (error) {
      if (disposed || generation !== pollGeneration) return
      pollDown = true
      if (state) updateViews()
      else {
        showView('setup')
        setFormError('setup', `插件未响应：${errorMessage(error)}`)
      }
      const delay = BACKOFF_MS[Math.min(backoffIndex, BACKOFF_MS.length - 1)]
      backoffIndex++
      await sleep(delay)
    } finally {
      if (currentPollAbort === controller) currentPollAbort = null
    }
  }
}

async function sendMessage() {
  if (sending) return
  const text = els.composerInput.value.trim()
  if (!text) return
  sending = true
  setComposerError('')
  try {
    const result = await orca.plugin.request('chat.send', { text }, { timeoutMs: 10000 })
    if (result && result.ok) {
      els.composerInput.value = ''
      els.composerInput.style.height = ''
    } else {
      setComposerError((result && result.error) || '发送失败')
    }
  } catch (error) {
    setComposerError(`发送失败：${errorMessage(error)}`)
  } finally {
    sending = false
  }
}

async function submitConfigure(source) {
  const isSetup = source === 'setup'
  const button = isSetup ? els.setupSubmit : els.settingsSave
  const payload = isSetup
    ? { server: els.setupServer.value, room: els.setupRoom.value, nick: els.setupNick.value }
    : { server: els.cfgServer.value, room: els.cfgRoom.value, nick: els.cfgNick.value }
  const errorEl = isSetup ? 'setup' : 'settings'
  setFormError(errorEl, '')
  button.disabled = true
  try {
    const next = await orca.plugin.request('chat.configure', payload, { timeoutMs: 15000 })
    if (next && next.error) {
      applyState(next)
      setFormError(errorEl, next.error)
      return
    }
    settingsOpen = false
    resetChatUi()
    applyState(next)
    restartPolling()
  } catch (error) {
    setFormError(errorEl, `操作失败：${errorMessage(error)}`)
  } finally {
    button.disabled = false
  }
}

function currentWebUrl() {
  if (!state || !state.configured) return null
  return buildWebUrl(state.server, state.room, state.nick)
}

// Orca opens the default browser through shell.openExternal; it needs the click that called it
// (no await before the call) and asks once per new host whether to allow it.
async function openExternal(url) {
  try {
    if (orca.shell && typeof orca.shell.openExternal === 'function') {
      return await orca.shell.openExternal(url)
    }
    if (orca.host && typeof orca.host.call === 'function') {
      return await orca.host.call('shell.openExternal', { url })
    }
  } catch (error) {
    return { opened: false, error }
  }
  return null
}

async function openWebRoom() {
  const url = currentWebUrl()
  if (!url) {
    setComposerError('当前没有可打开的网页房间：请先连接聊天室')
    return
  }
  setComposerError('')
  els.openWebBtn.disabled = true
  try {
    const result = await openExternal(url)
    if (result === null) {
      setComposerError('无法打开浏览器：当前环境不支持打开外部链接')
    } else if (result && result.opened === false) {
      if (result.reason === 'cancelled') return
      setComposerError(
        result.error
          ? `无法打开浏览器：${errorMessage(result.error)}`
          : '无法打开浏览器：请保持 Orca 窗口可见并允许打开该网址后重试'
      )
    }
  } finally {
    if (state) renderHeaderAndComposer()
  }
}

// ---- Event wiring ----

els.setupForm.addEventListener('submit', (event) => {
  event.preventDefault()
  if (els.setupSubmit.disabled) return
  void submitConfigure('setup')
})

els.settingsForm.addEventListener('submit', (event) => {
  event.preventDefault()
  if (els.settingsSave.disabled) return
  void submitConfigure('settings')
})

els.settingsDisconnect.addEventListener('click', async () => {
  if (els.settingsDisconnect.disabled) return
  setFormError('settings', '')
  els.settingsDisconnect.disabled = true
  try {
    const next = await orca.plugin.request(
      'chat.configure',
      { server: (state && state.server) || DEFAULT_SERVER, room: '', nick: '' },
      { timeoutMs: 15000 }
    )
    settingsOpen = false
    resetChatUi()
    applyState(next)
    restartPolling()
  } catch (error) {
    setFormError('settings', `操作失败：${errorMessage(error)}`)
  } finally {
    els.settingsDisconnect.disabled = false
  }
})

els.settingsCancel.addEventListener('click', () => {
  settingsOpen = false
  setFormError('settings', '')
  updateViews()
})

els.openWebBtn.addEventListener('click', () => {
  void openWebRoom()
})

els.settingsBtn.addEventListener('click', () => {
  if (!state) return
  settingsOpen = true
  showView('settings')
  fillForm('settings', {
    server: state.server || DEFAULT_SERVER,
    room: state.room,
    nick: state.nick
  })
  setFormError('settings', state.error || '')
})

els.composerForm.addEventListener('submit', (event) => {
  event.preventDefault()
  void sendMessage()
})

els.composerInput.addEventListener('keydown', (event) => {
  if (
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.isComposing &&
    event.keyCode !== 229
  ) {
    event.preventDefault()
    void sendMessage()
  }
})

els.composerInput.addEventListener('input', autoGrowComposer)

els.messageScroll.addEventListener(
  'scroll',
  () => {
    if (pendingNewMessages && nearBottom()) hideNewMessagesButton()
  },
  { passive: true }
)

els.newMessagesBtn.addEventListener('click', () => {
  scrollToBottom()
})

els.messages.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target.closest('a[href]') : null
  if (!target) return
  event.preventDefault()
  const href = target.getAttribute('href') || ''
  if (!/^https?:\/\//i.test(href)) return
  void openExternal(href)
})

document.addEventListener('visibilitychange', () => {
  if (disposed) return
  if (document.hidden) {
    stopPolling()
  } else {
    void resumeFromSnapshot()
  }
})

window.addEventListener('pagehide', () => {
  disposed = true
  stopPolling()
})

async function resumeFromSnapshot() {
  try {
    const next = await orca.plugin.request('chat.snapshot', {}, { timeoutMs: 10000 })
    if (disposed) return
    pollDown = false
    applyState(next)
  } catch {
    // The poll loop reports the disconnected state and backs off.
  }
  restartPolling()
}

async function init() {
  showView('loading')
  try {
    const snapshot = await orca.plugin.request('chat.snapshot', {}, { timeoutMs: 10000 })
    if (disposed) return
    pollDown = false
    applyState(snapshot)
  } catch (error) {
    if (disposed) return
    pollDown = true
    showView('setup')
    setFormError('setup', `插件未响应：${errorMessage(error)}`)
  }
  if (!disposed) restartPolling()
}

void init()
