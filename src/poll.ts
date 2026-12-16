// Long-poll waiter bookkeeping: per-panel observed version + broadcast on any state change.

type Waiter = {
  resolve: (changed: boolean) => void
  timer: ReturnType<typeof setTimeout> | undefined
  signal?: AbortSignal
  onAbort?: () => void
}

export class PollHub {
  private version = 0
  private observed = new Map<string, number>()
  private waiters = new Set<Waiter>()

  /** Monotonic state version; increments on every change. */
  get current(): number {
    return this.version
  }

  /** Marks the state as changed and wakes every waiting poll. */
  bump(): void {
    this.version++
    const waiters = [...this.waiters]
    for (const waiter of waiters) waiter.resolve(true)
  }

  /** Records that `clientId` has observed the state as of its version at record time. */
  record(clientId: string, version: number = this.version): void {
    this.observed.set(clientId, version)
  }

  observedVersion(clientId: string): number | undefined {
    return this.observed.get(clientId)
  }

  /**
   * Resolves `{ changed: true }` immediately if the state differs from what `clientId` last
   * observed, otherwise waits for the next bump or `timeoutMs` (or abort), resolving
   * `{ changed: false }` on timeout/abort.
   */
  wait(
    clientId: string,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<{ changed: boolean }> {
    if (!this.observed.has(clientId)) this.observed.set(clientId, this.version)
    if (this.observed.get(clientId) !== this.version) {
      return Promise.resolve({ changed: true })
    }
    if (timeoutMs <= 0 || signal?.aborted) {
      return Promise.resolve({ changed: false })
    }
    const { promise, resolve } = Promise.withResolvers<{ changed: boolean }>()
    const waiter: Waiter = {
      resolve: (changed: boolean) => {
        if (!this.waiters.delete(waiter)) return
        clearTimeout(waiter.timer)
        waiter.timer = undefined
        if (waiter.signal && waiter.onAbort) {
          waiter.signal.removeEventListener('abort', waiter.onAbort)
        }
        resolve({ changed })
      },
      timer: undefined,
      signal
    }
    if (signal) {
      waiter.onAbort = () => waiter.resolve(false)
      signal.addEventListener('abort', waiter.onAbort, { once: true })
    }
    waiter.timer = setTimeout(() => waiter.resolve(false), timeoutMs)
    this.waiters.add(waiter)
    return promise
  }

  /** Resolves every pending waiter as unchanged (worker shutdown). */
  cancelAll(): void {
    for (const waiter of [...this.waiters]) waiter.resolve(false)
  }
}
