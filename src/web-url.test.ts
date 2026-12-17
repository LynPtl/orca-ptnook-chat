import { assert, test } from 'orca/testing'
import { buildWebUrl, webBaseFromServer } from './web-url.js'

test('derives the web base from http, https, ws and wss servers', () => {
  assert.equal(webBaseFromServer('http://101.200.130.139:8089'), 'http://101.200.130.139:8089')
  assert.equal(webBaseFromServer('http://101.200.130.139:8089/'), 'http://101.200.130.139:8089')
  assert.equal(webBaseFromServer('ws://chat.example.com:8089/'), 'http://chat.example.com:8089')
  assert.equal(webBaseFromServer('wss://chat.example.com/'), 'https://chat.example.com')
  assert.equal(webBaseFromServer('https://chat.example.com/'), 'https://chat.example.com')
  assert.equal(webBaseFromServer('  101.200.130.139:8089 '), 'http://101.200.130.139:8089')
})

test('keeps the reverse-proxy base path like the worker server normalization', () => {
  assert.equal(webBaseFromServer('http://host:8089/base/'), 'http://host:8089/base')
  assert.equal(webBaseFromServer('wss://host/base/'), 'https://host/base')
  assert.equal(buildWebUrl('http://host:8089/base', 'r', 'n'), 'http://host:8089/base/?room=r&nick=n')
})

test('builds the web room URL with encoded room and nick', () => {
  assert.equal(
    buildWebUrl('http://101.200.130.139:8089', '房间 1', '测试'),
    'http://101.200.130.139:8089/?room=%E6%88%BF%E9%97%B4%201&nick=%E6%B5%8B%E8%AF%95'
  )
  assert.equal(
    buildWebUrl('wss://chat.example.com', 'a&b=c', '#me'),
    'https://chat.example.com/?room=a%26b%3Dc&nick=%23me'
  )
  assert.equal(buildWebUrl('ws://host:8089', 'room', ''), 'http://host:8089/?room=room')
  assert.equal(buildWebUrl('http://host:8089', 'room', '   '), 'http://host:8089/?room=room')
})

test('returns null for missing or invalid server and room', () => {
  for (const bad of ['', '   ', null, undefined, 'ftp://host', 'http://', 'http://u:p@host']) {
    assert.equal(buildWebUrl(bad, 'room', 'nick'), null, `server ${JSON.stringify(bad)}`)
  }
  for (const bad of ['', '   ', null, undefined]) {
    assert.equal(buildWebUrl('http://host:8089', bad, 'nick'), null, `room ${JSON.stringify(bad)}`)
  }
})
