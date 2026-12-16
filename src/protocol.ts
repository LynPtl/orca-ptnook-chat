// Panel <-> worker contract, declared once. src/worker.ts reads the declarations from 'orca';
// src/panel.js talks to the worker through orca.plugin.request with the same names/shapes.
export {}

export type ChatMessageKind = 'chat' | 'system'

export type ChatMessage = {
  seq: number
  kind: ChatMessageKind
  nick?: string
  text: string
  ts: number
}

export type ChatStatus = 'idle' | 'connecting' | 'open' | 'closed'

export type ChatConfig = {
  server: string
  room: string
  nick: string
}

export type ChatState = {
  configured: boolean
  server: string
  room: string
  nick: string
  connected: boolean
  online: number
  status: ChatStatus
  error: string
  messages: ChatMessage[]
}

export type ChatSendResult = { ok: boolean; error?: string }

declare module 'orca' {
  interface PluginRequests {
    /** Current chat state and buffered messages (up to 100). */
    'chat.snapshot': { input: Record<string, never>; output: ChatState }
    /** Long poll: resolves at once when state changed since this panel last saw it, else after waitMs. */
    'chat.poll': { input: { waitMs?: number }; output: ChatState }
    /** Saves config and (re)connects; an empty room disconnects and clears config. */
    'chat.configure': { input: ChatConfig; output: ChatState }
    /** Sends a chat message; errors are returned in the result instead of thrown. */
    'chat.send': { input: { text: string }; output: ChatSendResult }
  }
}
