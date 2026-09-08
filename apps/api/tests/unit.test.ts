import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hashPassword, verifyPassword } from "../src/auth/password.js";
import { canTransition, InvalidTransitionError, assertTransition } from "../src/domain/buildStatus.js";
import { LoginThrottle } from "../src/auth/loginThrottle.js";
import { buildDurationMs, formatDuration, startOfToday } from "../src/domain/duration.js";

describe("build duration", () => {
  const startedAt = new Date("2026-09-07T08:00:00Z");

  it("measures from startedAt to now while a build is open", () => {
    const now = new Date("2026-09-07T10:30:00Z");
    assert.equal(buildDurationMs({ startedAt, completedAt: null }, now), 2.5 * 3600_000);
  });

  it("stops at completedAt once the build is finished", () => {
    const completedAt = new Date("2026-09-07T09:00:00Z");
    const now = new Date("2026-09-07T18:00:00Z");
    assert.equal(buildDurationMs({ startedAt, completedAt }, now), 3600_000);
  });

  // V1 behaviour, deliberately chosen to match the paper hand sheet. If this test
  // is failing because duration now excludes paused time, that is the planned
  // switch to net active time — update PROJECT_BRIEF.md §4a along with it.
  it("counts paused stretches as running time", () => {
    const now = new Date("2026-09-07T12:00:00Z");
    assert.equal(buildDurationMs({ startedAt, completedAt: null }, now), 4 * 3600_000);
  });

  it("never reports a negative duration when clocks disagree", () => {
    const now = new Date("2026-09-07T07:00:00Z");
    assert.equal(buildDurationMs({ startedAt, completedAt: null }, now), 0);
  });

  it("formats durations as hours and padded minutes", () => {
    assert.equal(formatDuration(0), "0h 00m");
    assert.equal(formatDuration(5 * 60_000), "0h 05m");
    assert.equal(formatDuration(3 * 3600_000 + 7 * 60_000), "3h 07m");
  });

  // Asserted as absolute instants, not via getHours(): the previous version of
  // this test read the host clock and so passed on a developer machine in IST
  // while saying nothing about a container running on UTC.
  it("startOfToday returns midnight in the factory timezone, not the host's", () => {
    const start = startOfToday(new Date("2026-09-07T15:42:11.000Z"));
    assert.equal(start.toISOString(), "2026-09-06T18:30:00.000Z"); // 00:00 IST on the 7th
  });

  it("keeps the small hours on the correct working day", () => {
    // 01:30 IST on the 7th — already past midnight UTC, still the 7th locally.
    const lateNight = startOfToday(new Date("2026-09-06T20:00:00.000Z"));
    // 07:30 IST on the same day, comfortably inside the shift.
    const morning = startOfToday(new Date("2026-09-07T02:00:00.000Z"));
    assert.equal(lateNight.toISOString(), morning.toISOString());
    assert.equal(morning.toISOString(), "2026-09-06T18:30:00.000Z");
  });

  it("takes the boundary from configuration rather than the environment", () => {
    const utc = startOfToday(new Date("2026-09-07T15:42:11.000Z"), "UTC");
    assert.equal(utc.toISOString(), "2026-09-07T00:00:00.000Z");
  });
});

describe("build status transitions", () => {
  it("allows pausing and completing a running build", () => {
    assert.ok(canTransition("IN_PROGRESS", "PAUSED"));
    assert.ok(canTransition("IN_PROGRESS", "COMPLETED"));
  });

  it("allows resuming or completing a shelved build", () => {
    assert.ok(canTransition("PAUSED", "IN_PROGRESS"));
    assert.ok(canTransition("PAUSED", "COMPLETED"));
  });

  it("treats COMPLETED as terminal", () => {
    assert.equal(canTransition("COMPLETED", "IN_PROGRESS"), false);
    assert.equal(canTransition("COMPLETED", "PAUSED"), false);
    assert.equal(canTransition("COMPLETED", "COMPLETED"), false);
  });

  it("rejects no-op transitions", () => {
    assert.equal(canTransition("IN_PROGRESS", "IN_PROGRESS"), false);
    assert.equal(canTransition("PAUSED", "PAUSED"), false);
  });

  it("explains why a completed build cannot change", () => {
    assert.throws(() => assertTransition("COMPLETED", "PAUSED"), (error: unknown) => {
      assert.ok(error instanceof InvalidTransitionError);
      assert.match(error.message, /already completed/i);
      return true;
    });
  });
});

describe("password hashing", () => {
  it("verifies a correct password", async () => {
    const stored = await hashPassword("correct horse battery staple");
    assert.ok(await verifyPassword("correct horse battery staple", stored));
  });

  it("rejects an incorrect password", async () => {
    const stored = await hashPassword("correct horse battery staple");
    assert.equal(await verifyPassword("wrong password", stored), false);
  });

  it("salts each hash so identical passwords differ at rest", async () => {
    const [a, b] = await Promise.all([hashPassword("same"), hashPassword("same")]);
    assert.notEqual(a, b);
    assert.ok(await verifyPassword("same", a));
    assert.ok(await verifyPassword("same", b));
  });

  it("returns false rather than throwing on a malformed stored hash", async () => {
    assert.equal(await verifyPassword("anything", "not-a-valid-hash"), false);
    assert.equal(await verifyPassword("anything", ""), false);
    assert.equal(await verifyPassword("anything", "bcrypt$aa$bb"), false);
  });
});

describe("login throttle", () => {
  it("blocks only after the allowance is spent, and reports the wait", () => {
    const throttle = new LoginThrottle({ max: 3, windowMs: 60_000 });
    const key = LoginThrottle.key("10.0.0.5", "operator");

    for (let attempt = 0; attempt < 3; attempt += 1) {
      assert.equal(throttle.retryAfterMs(key), 0);
      throttle.recordFailure(key);
    }

    const wait = throttle.retryAfterMs(key);
    assert.ok(wait > 0 && wait <= 60_000, `expected a wait under a minute, got ${wait}`);
  });

  it("treats the same account from a different address separately", () => {
    const throttle = new LoginThrottle({ max: 2, windowMs: 60_000 });
    const attacker = LoginThrottle.key("203.0.113.9", "owner");
    const terminal = LoginThrottle.key("10.0.0.5", "owner");

    throttle.recordFailure(attacker);
    throttle.recordFailure(attacker);

    assert.ok(throttle.retryAfterMs(attacker) > 0);
    assert.equal(throttle.retryAfterMs(terminal), 0, "the floor terminal must be unaffected");
  });

  it("normalises the username so casing cannot buy extra attempts", () => {
    assert.equal(LoginThrottle.key("10.0.0.5", "Owner"), LoginThrottle.key("10.0.0.5", "owner"));
  });

  it("lets the window lapse", () => {
    const throttle = new LoginThrottle({ max: 1, windowMs: 1_000 });
    const key = LoginThrottle.key("10.0.0.5", "operator");
    const start = Date.now();

    throttle.recordFailure(key, start);
    assert.ok(throttle.retryAfterMs(key, start) > 0);
    assert.equal(throttle.retryAfterMs(key, start + 1_001), 0);
  });
});
