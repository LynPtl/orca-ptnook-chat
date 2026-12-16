import { assert, test } from 'orca/testing'
import { MessageBuffer } from './buffer'

test('appends messages with a monotonic seq and caps at 100', () => {
  const buffer = new MessageBuffer()
  for (let i = 1; i <= 105; i++) {
    buffer.append('chat', `m${i}`, { nick: 'a', ts: i })
  }
  const items = buffer.snapshot()
  assert.equal(items.length, 100)
  assert.equal(items[0].seq, 6)
  assert.equal(items[0].text, 'm6')
  assert.equal(items[99].seq, 105)
  assert.equal(items[99].kind, 'chat')
  assert.equal(items[99].nick, 'a')
  assert.equal(items[99].ts, 105)
})

test('history replaces the buffer and seq stays monotonic', () => {
  const buffer = new MessageBuffer()
  buffer.append('chat', 'before', { nick: 'a', ts: 1 })
  buffer.append('system', 'joined', { ts: 2 })
  assert.deepEqual(
    buffer.snapshot().map((m) => m.seq),
    [1, 2]
  )

  buffer.replace(
    [
      { nick: 'b', text: 'old1', ts: 10 },
      { nick: 'b', text: 'old2', ts: 11 },
      { nick: '', text: 'old3', ts: 12 }
    ],
    999
  )
  const items = buffer.snapshot()
  assert.deepEqual(
    items.map((m) => m.text),
    ['old1', 'old2', 'old3']
  )
  assert.deepEqual(
    items.map((m) => m.seq),
    [3, 4, 5]
  )
  assert.equal(items[2].nick, '访客')
  assert.equal(items[0].kind, 'chat')

  buffer.append('chat', 'after', { nick: 'b', ts: 20 })
  assert.equal(buffer.snapshot()[3].seq, 6)
})

test('history keeps the most recent 100 items and skips invalid entries', () => {
  const buffer = new MessageBuffer(100)
  const items: unknown[] = []
  for (let i = 0; i < 120; i++) items.push({ nick: 'n', text: `h${i}`, ts: i })
  items.splice(10, 0, { nick: 'n', text: '' }, null)
  buffer.replace(items)
  const out = buffer.snapshot()
  assert.equal(out.length, 100)
  assert.equal(out[0].text, 'h20')
  assert.equal(out[99].text, 'h119')
  assert.equal(out[99].seq, 100)
})

test('clear empties the buffer without rewinding seq', () => {
  const buffer = new MessageBuffer()
  buffer.append('chat', 'one', { nick: 'a', ts: 1 })
  buffer.clear()
  assert.equal(buffer.length, 0)
  assert.deepEqual(buffer.snapshot(), [])
  const next = buffer.append('system', 'two', { ts: 2 })
  assert.equal(next.seq, 2)
})

test('system messages carry no nick', () => {
  const buffer = new MessageBuffer()
  const msg = buffer.append('system', 'x joined', { ts: 5 })
  assert.equal(msg.kind, 'system')
  assert.equal('nick' in msg, false)
  assert.equal(msg.ts, 5)
})
