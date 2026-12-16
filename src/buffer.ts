// In-memory chat message buffer: seq numbers stay monotonic across replace/clear.

import type { ChatMessage, ChatMessageKind } from './protocol'

export type IncomingMessage = {
  nick?: unknown
  text?: unknown
  ts?: unknown
}

export const BUFFER_CAP = 100

function normalizeIncoming(raw: unknown, now: number): { nick?: string; text: string; ts: number } | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as IncomingMessage
  const text = typeof item.text === 'string' ? item.text : ''
  if (!text) return null
  const ts = typeof item.ts === 'number' && Number.isFinite(item.ts) ? item.ts : now
  const nick = typeof item.nick === 'string' && item.nick ? item.nick : '访客'
  return { nick, text, ts }
}

export class MessageBuffer {
  private items: ChatMessage[] = []
  private nextSeq = 1

  constructor(private readonly cap: number = BUFFER_CAP) {}

  get length(): number {
    return this.items.length
  }

  /** A shallow copy safe to serialize. */
  snapshot(): ChatMessage[] {
    return this.items.slice()
  }

  /** Replaces everything with the server's history frame, keeping seq monotonic. */
  replace(rawItems: unknown, now: number = Date.now()): void {
    const list = Array.isArray(rawItems) ? rawItems : []
    const normalized: { nick: string; text: string; ts: number }[] = []
    for (const raw of list) {
      const item = normalizeIncoming(raw, now)
      if (item) normalized.push({ nick: item.nick ?? '访客', text: item.text, ts: item.ts })
    }
    const kept = normalized.slice(-this.cap)
    this.items = kept.map((item) => ({
      seq: this.nextSeq++,
      kind: 'chat' as const,
      nick: item.nick,
      text: item.text,
      ts: item.ts
    }))
  }

  append(kind: ChatMessageKind, text: string, opts: { nick?: string; ts?: number; now?: number } = {}): ChatMessage {
    const ts = typeof opts.ts === 'number' && Number.isFinite(opts.ts) ? opts.ts : (opts.now ?? Date.now())
    const message: ChatMessage = {
      seq: this.nextSeq++,
      kind,
      text,
      ts
    }
    if (kind === 'chat') message.nick = opts.nick && opts.nick.length > 0 ? opts.nick : '访客'
    this.items.push(message)
    if (this.items.length > this.cap) this.items.splice(0, this.items.length - this.cap)
    return message
  }

  clear(): void {
    this.items = []
  }
}
