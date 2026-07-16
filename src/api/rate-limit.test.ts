import { describe, expect, it } from "vitest";
import { FailureRateLimiter } from "./rate-limit.js";

describe("FailureRateLimiter", () => {
  it("should not limit before the threshold is reached", () => {
    const limiter = new FailureRateLimiter({ maxFailures: 3, windowMs: 1000 });
    limiter.recordFailure("k", 0);
    limiter.recordFailure("k", 0);
    expect(limiter.isLimited("k", 0)).toBe(false);
  });

  it("should limit once the threshold is reached", () => {
    const limiter = new FailureRateLimiter({ maxFailures: 3, windowMs: 1000 });
    limiter.recordFailure("k", 0);
    limiter.recordFailure("k", 0);
    limiter.recordFailure("k", 0);
    expect(limiter.isLimited("k", 0)).toBe(true);
  });

  it("should track keys independently", () => {
    const limiter = new FailureRateLimiter({ maxFailures: 1, windowMs: 1000 });
    limiter.recordFailure("a", 0);
    expect(limiter.isLimited("a", 0)).toBe(true);
    expect(limiter.isLimited("b", 0)).toBe(false);
  });

  it("should expire the counter after the window elapses", () => {
    const limiter = new FailureRateLimiter({ maxFailures: 1, windowMs: 1000 });
    limiter.recordFailure("k", 0);
    expect(limiter.isLimited("k", 500)).toBe(true);
    expect(limiter.isLimited("k", 1000)).toBe(false);
  });

  it("should clear a counter on reset (successful login)", () => {
    const limiter = new FailureRateLimiter({ maxFailures: 1, windowMs: 1000 });
    limiter.recordFailure("k", 0);
    limiter.reset("k");
    expect(limiter.isLimited("k", 0)).toBe(false);
  });
});
