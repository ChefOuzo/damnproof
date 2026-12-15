import { describe, expect, it } from "vitest";
import { Metrics, SlidingWindowRateLimiter, redactForLog } from "../src/index.js";

describe("operations safeguards", () => {
  it("redacts credential-shaped fields and bounds strings", () => {
    expect(redactForLog({ authorization: "Bearer secret", message: "x".repeat(600) })).toEqual({ authorization: "[REDACTED]", message: `${"x".repeat(500)}…[TRUNCATED]` });
  });
  it("limits a noisy key without unbounded buckets", () => {
    const limiter = new SlidingWindowRateLimiter({ maxRequests: 2, windowMs: 1000, maxKeys: 2 });
    expect(limiter.allow("a", 0).allowed).toBe(true);
    expect(limiter.allow("a", 1).allowed).toBe(true);
    expect(limiter.allow("a", 2).allowed).toBe(false);
    expect(limiter.allow("a", 1001).allowed).toBe(true);
  });
  it("evicts only the oldest active key when the key cap is reached", () => {
    const limiter = new SlidingWindowRateLimiter({ maxRequests: 1, windowMs: 1000, maxKeys: 2 });
    expect(limiter.allow("old", 0).allowed).toBe(true);
    expect(limiter.allow("newer", 10).allowed).toBe(true);
    expect(limiter.allow("third", 20).allowed).toBe(true);
    expect(limiter.allow("newer", 21).allowed).toBe(false);
  });
  it("records bounded metric counters", () => {
    const metrics = new Metrics();
    metrics.increment("jobs.completed");
    metrics.increment("jobs.completed", 2);
    expect(metrics.snapshot()).toEqual({ "jobs.completed": 3 });
  });
});
