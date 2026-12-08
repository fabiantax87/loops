import { afterEach, describe, expect, it, vi } from "vitest";
import { ManualClock, fixedClock, systemClock } from "./clock";

afterEach(() => {
  vi.useRealTimers();
});

describe("the system clock", () => {
  it("reads the machine's time, afresh on every call", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-28T09:00:00.000Z"));
    expect(systemClock.now().toISOString()).toBe("2026-08-28T09:00:00.000Z");

    vi.setSystemTime(new Date("2027-01-01T00:00:00.000Z"));
    expect(systemClock.now().toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("a manual clock", () => {
  it("starts from a Date or from an ISO string, at the same instant", () => {
    const fromDate = new ManualClock(new Date("2026-08-28T09:00:00.000Z"));
    const fromString = new ManualClock("2026-08-28T09:00:00.000Z");
    expect(fromDate.now().getTime()).toBe(fromString.now().getTime());
  });

  it("is not moved by changing the Date it was started from", () => {
    const start = new Date("2026-08-28T09:00:00.000Z");
    const clock = new ManualClock(start);
    start.setFullYear(2030);
    expect(clock.now().toISOString()).toBe("2026-08-28T09:00:00.000Z");
  });

  it("is set to a new instant, by Date or by string", () => {
    const clock = new ManualClock("2026-08-28T09:00:00.000Z");

    clock.set("2026-12-31T23:59:59.999Z");
    expect(clock.now().toISOString()).toBe("2026-12-31T23:59:59.999Z");

    const next = new Date("2025-01-01T00:00:00.000Z");
    clock.set(next);
    next.setFullYear(2030);
    expect(clock.now().toISOString()).toBe("2025-01-01T00:00:00.000Z");
  });

  it("advances by minutes and milliseconds, and adds every unit given", () => {
    const clock = new ManualClock("2026-08-28T09:00:00.000Z");
    clock.advance({ minutes: 90 });
    expect(clock.now().toISOString()).toBe("2026-08-28T10:30:00.000Z");
    clock.advance({ ms: 1 });
    expect(clock.now().toISOString()).toBe("2026-08-28T10:30:00.001Z");
    clock.advance({ days: 1, hours: 1, minutes: 1, ms: 1 });
    expect(clock.now().toISOString()).toBe("2026-08-29T11:31:00.002Z");
  });

  it("goes backwards when asked to", () => {
    const clock = new ManualClock("2026-01-01T00:30:00.000Z");
    clock.advance({ hours: -1 });
    expect(clock.now().toISOString()).toBe("2025-12-31T23:30:00.000Z");
  });

  it("stays put when advanced by nothing", () => {
    const clock = new ManualClock("2026-08-28T09:00:00.000Z");
    clock.advance({});
    expect(clock.now().toISOString()).toBe("2026-08-28T09:00:00.000Z");
  });

  it("hands back the new time from an advance, as a copy", () => {
    const clock = new ManualClock("2026-08-28T09:00:00.000Z");
    const moved = clock.advance({ days: 4 });
    expect(moved.toISOString()).toBe("2026-09-01T09:00:00.000Z");
    moved.setFullYear(2030);
    expect(clock.now().toISOString()).toBe("2026-09-01T09:00:00.000Z");
  });

  it("crosses a year end and a leap day in whole 24-hour days", () => {
    const clock = new ManualClock("2027-12-31T12:00:00.000Z");
    clock.advance({ days: 1 });
    expect(clock.now().toISOString()).toBe("2028-01-01T12:00:00.000Z");
    clock.advance({ days: 59 });
    expect(clock.now().toISOString()).toBe("2028-02-29T12:00:00.000Z");
  });
});

describe("a fixed clock", () => {
  it("is frozen at the instant given, by Date or by string", () => {
    const clock = fixedClock("2026-08-28T09:00:00.000Z");
    expect(clock.now().toISOString()).toBe("2026-08-28T09:00:00.000Z");
    expect(fixedClock(new Date("2026-08-28T09:00:00.000Z")).now().getTime()).toBe(
      clock.now().getTime(),
    );
  });

  it("cannot be shifted through the Date it was made from or the ones it hands out", () => {
    const at = new Date("2026-08-28T09:00:00.000Z");
    const clock = fixedClock(at);
    at.setFullYear(2030);
    clock.now().setFullYear(2031);
    expect(clock.now().toISOString()).toBe("2026-08-28T09:00:00.000Z");
  });

  it("does not follow the machine's time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00.000Z"));
    const clock = fixedClock("2026-08-28T09:00:00.000Z");
    vi.setSystemTime(new Date("2031-01-01T00:00:00.000Z"));
    expect(clock.now().toISOString()).toBe("2026-08-28T09:00:00.000Z");
  });
});
