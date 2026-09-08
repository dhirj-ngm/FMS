/**
 * Throttles repeated *failed* sign-ins.
 *
 * Deliberately not @fastify/rate-limit: that counts every request to the route,
 * so a legitimate user signing in normally spends the same budget as someone
 * guessing. Here a correct password clears the counter, because it proves the
 * attempts were the real user all along.
 *
 * Keyed on address *and* username so one account being attacked cannot lock the
 * floor out of the others — on site every terminal shares a LAN, and over the
 * VPN they may share a single address.
 *
 * In-memory on purpose: one server, one process, and a restart clearing the
 * counters is an acceptable trade for having no Redis on a factory floor.
 */

export interface LoginThrottleOptions {
  /** Failures allowed inside the window before the address/account pair is blocked. */
  max?: number;
  windowMs?: number;
  /** Guards against a spray of invented usernames growing the map without bound. */
  maxKeys?: number;
}

interface Attempt {
  failures: number;
  /** Absolute time the current window closes. */
  expiresAt: number;
}

export class LoginThrottle {
  private readonly max: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly attempts = new Map<string, Attempt>();

  constructor(options: LoginThrottleOptions = {}) {
    // Generous on purpose: an operator fumbling a password at the start of a
    // shift must not be shut out of recording work. This exists to stop
    // unattended guessing, not to punish typing.
    this.max = options.max ?? 10;
    this.windowMs = options.windowMs ?? 15 * 60_000;
    this.maxKeys = options.maxKeys ?? 10_000;
  }

  static key(ip: string, username: string): string {
    return `${ip} ${username.toLowerCase()}`;
  }

  /** Milliseconds the caller must wait, or 0 if the attempt may proceed. */
  retryAfterMs(key: string, now = Date.now()): number {
    const attempt = this.attempts.get(key);
    if (!attempt) return 0;
    if (attempt.expiresAt <= now) {
      this.attempts.delete(key);
      return 0;
    }
    if (attempt.failures < this.max) return 0;
    return attempt.expiresAt - now;
  }

  recordFailure(key: string, now = Date.now()): void {
    const attempt = this.attempts.get(key);
    if (!attempt || attempt.expiresAt <= now) {
      this.prune(now);
      this.attempts.set(key, { failures: 1, expiresAt: now + this.windowMs });
      return;
    }
    attempt.failures += 1;
  }

  /** A correct password ends the window: these were the real user, not a guesser. */
  recordSuccess(key: string): void {
    this.attempts.delete(key);
  }

  private prune(now: number): void {
    for (const [key, attempt] of this.attempts) {
      if (attempt.expiresAt <= now) this.attempts.delete(key);
    }
    if (this.attempts.size < this.maxKeys) return;
    // Still full after pruning: drop the oldest insertions. Map preserves
    // insertion order, so this evicts the least recently started windows.
    const excess = this.attempts.size - this.maxKeys + 1;
    let dropped = 0;
    for (const key of this.attempts.keys()) {
      this.attempts.delete(key);
      if (++dropped >= excess) break;
    }
  }
}
