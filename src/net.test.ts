import { assert, test } from 'orca/testing'
import { buildWsUrl, normalizeConfig, normalizeServer, sanitizeNick, sanitizeRoom } from './net'

test('normalizes http/https/ws/wss and bare host:port', () => {
  assert.deepEqual(normalizeServer('http://101.200.130.139:8089/'), {
    ok: true,
    server: 'http://101.200.130.139:8089'
  })
  assert.deepEqual(normalizeServer('  101.200.130.139:8089 '), {
    ok: true,
    server: 'http://101.200.130.139:8089'
  })
  assert.deepEqual(normalizeServer('https://chat.example.com/'), {
    ok: true,
    server: 'https://chat.example.com'
  })
  assert.deepEqual(normalizeServer('ws://chat.example.com:8089/'), {
    ok: true,
    server: 'http://chat.example.com:8089'
  })
  assert.deepEqual(normalizeServer('wss://chat.example.com/'), {
    ok: true,
    server: 'https://chat.example.com'
  })
  assert.deepEqual(normalizeServer('http://host:8089/base/'), {
    ok: true,
    server: 'http://host:8089/base'
  })
})

test('rejects empty, malformed, non-http schemes and credentials', () => {
  for (const bad of ['', '   ', 'ftp://host', 'http://', 'not a url', 'http://user:pass@host']) {
    const result = normalizeServer(bad)
    assert.equal(result.ok, false, `expected ${JSON.stringify(bad)} to fail`)
    if (!result.ok) assert.ok(result.error.length > 0)
  }
})

test('builds the room WebSocket URL with encoded room and nick', () => {
  assert.equal(
    buildWsUrl('http://101.200.130.139:8089', '房间 1', '测试'),
    'ws://101.200.130.139:8089/room/%E6%88%BF%E9%97%B4%201?nick=%E6%B5%8B%E8%AF%95'
  )
  assert.equal(
    buildWsUrl('https://example.com', 'room', 'nick'),
    'wss://example.com/room/room?nick=nick'
  )
  assert.equal(
    buildWsUrl('http://host:8089/base', 'r', 'n'),
    'ws://host:8089/base/room/r?nick=n'
  )
})

test('sanitizes room and nick values', () => {
  assert.equal(sanitizeRoom('  ab  '), 'ab')
  assert.equal(sanitizeRoom('x'.repeat(40)).length, 32)
  assert.equal(sanitizeNick('  '), '访客')
  assert.equal(sanitizeNick('x'.repeat(40)).length, 32)
  assert.deepEqual(normalizeConfig({ server: '101.200.130.139:8089', room: ' r ', nick: '' }), {
    ok: true,
    config: { server: 'http://101.200.130.139:8089', room: 'r', nick: '访客' }
  })
  assert.equal(normalizeConfig({ server: 'http://host', room: '  ', nick: 'n' }).ok, false)
})
