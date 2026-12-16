// Pure URL and config helpers for the Ptnook chat worker.

export const DEFAULT_SERVER = 'http://101.200.130.139:8089'
export const ROOM_MAX = 32
export const NICK_MAX = 32

export type ServerResult = { ok: true; server: string } | { ok: false; error: string }

/**
 * Normalizes a server address to a bare http(s) origin (plus optional base path).
 * Accepts http://, https://, ws://, wss:// and bare host[:port] (defaults to http://).
 */
export function normalizeServer(raw: unknown): ServerResult {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) return { ok: false, error: '请输入服务器地址' }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return { ok: false, error: '服务器地址格式不正确' }
  }

  const protocol = url.protocol.toLowerCase()
  if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'ws:' && protocol !== 'wss:') {
    return { ok: false, error: '仅支持 http、https、ws、wss 地址' }
  }
  if (!url.hostname) return { ok: false, error: '服务器地址缺少主机名' }
  if (url.username || url.password) return { ok: false, error: '服务器地址不能包含用户名或密码' }

  const canonicalProtocol = protocol === 'https:' || protocol === 'wss:' ? 'https:' : 'http:'
  const basePath = url.pathname.replace(/\/+$/, '')
  return { ok: true, server: `${canonicalProtocol}//${url.host}${basePath}` }
}

export function sanitizeRoom(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  return s.slice(0, ROOM_MAX)
}

export function sanitizeNick(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  return (s || '访客').slice(0, NICK_MAX)
}

/** Builds the Ptnook WebSocket URL for a room + nick. */
export function buildWsUrl(server: string, room: string, nick: string): string {
  const normalized = normalizeServer(server)
  if (!normalized.ok) throw new Error(normalized.error)
  const url = new URL(normalized.server)
  const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const basePath = url.pathname.replace(/\/+$/, '')
  const path = `${basePath}/room/${encodeURIComponent(room)}`
  return `${wsProtocol}//${url.host}${path}?nick=${encodeURIComponent(nick)}`
}

export type NormalizedConfig =
  | { ok: true; config: { server: string; room: string; nick: string } }
  | { ok: false; error: string }

export function normalizeConfig(input: {
  server?: unknown
  room?: unknown
  nick?: unknown
}): NormalizedConfig {
  const server = normalizeServer(input?.server)
  if (!server.ok) return { ok: false, error: server.error }
  const room = sanitizeRoom(input?.room)
  if (!room) return { ok: false, error: '请输入房间名' }
  const nick = sanitizeNick(input?.nick)
  return { ok: true, config: { server: server.server, room, nick } }
}
