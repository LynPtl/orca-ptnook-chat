import { assert, test } from 'orca/testing'
import { PollHub } from './poll'

test('resolves immediately when the state changed since the caller last observed it', async () => {
  const hub = new PollHub()
  hub.record('panel-a')
  hub.bump()
  assert.deepEqual(await hub.wait('panel-a', 1000), { changed: true })
})

test('holds until bump and wakes every waiting panel', async () => {
  const hub = new PollHub()
  hub.record('a')
  hub.record('b')
  const a = hub.wait('a', 1000)
  const b = hub.wait('b', 1000)
  let settled = false
  void a.then(() => {
    settled = true
  })
  await Promise.resolve()
  assert.equal(settled, false)
  hub.bump()
  assert.deepEqual(await a, { changed: true })
  assert.deepEqual(await b, { changed: true })
})

test('times out as unchanged and honors abort', async () => {
  const hub = new PollHub()
  hub.record('a')
  assert.deepEqual(await hub.wait('a', 10), { changed: false })

  const controller = new AbortController()
  const pending = hub.wait('a', 5000, controller.signal)
  controller.abort()
  assert.deepEqual(await pending, { changed: false })

  const aborted = new AbortController()
  aborted.abort()
  assert.deepEqual(await hub.wait('a', 5000, aborted.signal), { changed: false })
})

test('tracks observed versions per panel and cancelAll resolves waiters', async () => {
  const hub = new PollHub()
  const base = hub.current
  hub.record('a', base)
  hub.record('b', base)
  hub.bump()
  hub.record('b')
  assert.deepEqual(await hub.wait('a', 0), { changed: true })
  assert.deepEqual(await hub.wait('b', 0), { changed: false })

  const pending = hub.wait('b', 5000)
  hub.cancelAll()
  assert.deepEqual(await pending, { changed: false })
})
