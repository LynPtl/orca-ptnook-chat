// Pure helper for the Ptnook web room URL.
// Keeps the same server normalization as src/net.ts (ws/wss -> http/https, bare host -> http://,
// trailing slashes trimmed, reverse-proxy base path preserved), then adds the web room query.

/**
 * Converts a saved server address to the Ptnook web base (http(s), no trailing slash).
 * @param {unknown} raw
 * @returns {string | null}
 */
export function webBaseFromServer(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  let url
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  const protocol = url.protocol.toLowerCase()
  if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'ws:' && protocol !== 'wss:') {
    return null
  }
  if (!url.hostname || url.username || url.password) return null
  const webProtocol = protocol === 'https:' || protocol === 'wss:' ? 'https:' : 'http:'
  const basePath = url.pathname.replace(/\/+$/, '')
  return `${webProtocol}//${url.host}${basePath}`
}

/**
 * Builds `<web_base>/?room=<encoded>&nick=<encoded>`; nick is omitted when empty.
 * Returns null when the server or room is missing/invalid.
 * @param {unknown} server
 * @param {unknown} room
 * @param {unknown} nick
 * @returns {string | null}
 */
export function buildWebUrl(server, room, nick) {
  const base = webBaseFromServer(server)
  const roomName = typeof room === 'string' ? room.trim() : ''
  if (!base || !roomName) return null
  const query = [`room=${encodeURIComponent(roomName)}`]
  const nickName = typeof nick === 'string' ? nick.trim() : ''
  if (nickName) query.push(`nick=${encodeURIComponent(nickName)}`)
  return `${base}/?${query.join('&')}`
}
