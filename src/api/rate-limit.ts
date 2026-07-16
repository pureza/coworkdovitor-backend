export interface RateLimiterOptions {
  maxFailures: number;
  windowMs: number;
}

interface Counter {
  count: number;
  resetAt: number;
}

/**
 * A tiny in-memory sliding failure counter. `now` is passed in (not read from the clock) so it is
 * deterministically unit-testable. Not shared across instances — fine on a single node; move to a
 * Postgres/Redis-backed counter if the service scales out.
 */
export class FailureRateLimiter {
  private readonly counters = new Map<string, Counter>();

  constructor(private readonly opts: RateLimiterOptions) {}

  isLimited(key: string, now: number): boolean {
    const counter = this.counters.get(key);
    if (!counter || now >= counter.resetAt) return false;
    return counter.count >= this.opts.maxFailures;
  }

  recordFailure(key: string, now: number): void {
    const counter = this.counters.get(key);
    if (!counter || now >= counter.resetAt) {
      this.counters.set(key, { count: 1, resetAt: now + this.opts.windowMs });
      return;
    }
    counter.count += 1;
  }

  reset(key: string): void {
    this.counters.delete(key);
  }
}
