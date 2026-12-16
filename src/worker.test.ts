import { assert, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { DEFAULT_SERVER } from './net'

test('starts unconfigured, refuses sends and reports configure errors without throwing', async () => {
  const worker = await mountWorker(main)
  const snapshot = await worker.request('chat.snapshot', {})
  assert.equal(snapshot.configured, false)
  assert.equal(snapshot.server, DEFAULT_SERVER)
  assert.equal(snapshot.room, '')
  assert.equal(snapshot.nick, '')
  assert.equal(snapshot.connected, false)
  assert.equal(snapshot.status, 'idle')
  assert.equal(snapshot.error, '')
  assert.deepEqual(snapshot.messages, [])

  const send = await worker.request('chat.send', { text: 'hello' })
  assert.equal(send.ok, false)
  assert.ok(send.error)

  const empty = await worker.request('chat.send', { text: '   ' })
  assert.equal(empty.ok, false)

  const bad = await worker.request('chat.configure', {
    server: 'ftp://example.com',
    room: 'test',
    nick: ''
  })
  assert.equal(bad.configured, false)
  assert.ok(bad.error.length > 0)

  const cleared = await worker.request('chat.configure', {
    server: DEFAULT_SERVER,
    room: '',
    nick: ''
  })
  assert.equal(cleared.configured, false)
  assert.equal(cleared.status, 'idle')
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
