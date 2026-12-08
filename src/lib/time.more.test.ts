import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ManualClock, fixedClock } from "./clock";
import {
  addDays,
  addMonths,
  dayEnd,
  dayStart,
  daysAgo,
  daysBetween,
  instantToDay,
  localTime,
  minutesOfDay,
  monthGrid,
  nowInstant,
  startOfMonth,
  startOfWeek,
  toDay,
  toInstant,
  today,
  weekdays,
} from "./time";

/** A calendar worked out in UTC, where no day is ever short or long. */
function reference(first: string, count: number): string[] {
  const [y, m, d] = first.split("-").map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10),
  );
}

function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

describe("instants", () => {
  it("are UTC ISO strings, whatever zone the Date was made in", () => {
    expect(toInstant(new Date(Date.UTC(2026, 11, 31, 23, 59, 59, 999)))).toBe("2026-12-31T23:59:59.999Z");
    expect(nowInstant(fixedClock("2026-08-28T09:00:00.000Z"))).toBe("2026-08-28T09:00:00.000Z");
  });

  it("sort as text in the order they happened", () => {
    const clock = new ManualClock(new Date(2026, 11, 31, 22, 0));
    const stamps = [nowInstant(clock)];
    for (let i = 0; i < 6; i += 1) {
      clock.advance({ minutes: 45 });
      stamps.push(nowInstant(clock));
    }
    expect([...stamps].sort()).toEqual(stamps);
  });
});

describe("days at the edges of months and years", () => {
  it("pads months and days to two digits", () => {
    expect(toDay(new Date(2026, 0, 1, 0, 0))).toBe("2026-01-01");
    expect(toDay(new Date(2026, 8, 9, 12, 0))).toBe("2026-09-09");
    expect(toDay(new Date(2026, 11, 31, 23, 59, 59, 999))).toBe("2026-12-31");
  });

  it("puts the last minute of the year and the first of the next on different days", () => {
    expect(today(fixedClock(new Date(2026, 11, 31, 23, 59)))).toBe("2026-12-31");
    expect(today(fixedClock(new Date(2027, 0, 1, 0, 0)))).toBe("2027-01-01");
  });

  it("lands an instant on its local day at both ends of the day", () => {
    expect(instantToDay(new Date(2026, 11, 31, 0, 0).toISOString())).toBe("2026-12-31");
    expect(instantToDay(new Date(2026, 11, 31, 23, 59).toISOString())).toBe("2026-12-31");
    expect(instantToDay(new Date(2027, 0, 1, 0, 1).toISOString())).toBe("2027-01-01");
  });

  it("adds days across a month end", () => {
    expect(addDays("2026-09-30", 1)).toBe("2026-10-01");
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-10-01", -1)).toBe("2026-09-30");
    expect(addDays("2026-01-28", 7)).toBe("2026-02-04");
  });

  it("adds days across a year end, both ways", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2026-12-25", 14)).toBe("2027-01-08");
    expect(addDays("2026-01-01", 365)).toBe("2027-01-01");
  });

  it("knows which Februaries have a 29th", () => {
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2100-02-28", 1)).toBe("2100-03-01");
    expect(addDays("2000-02-28", 1)).toBe("2000-02-29");
  });

  it("stays put when adding no days", () => {
    expect(addDays("2026-12-31", 0)).toBe("2026-12-31");
  });

  it("counts days across month ends, year ends and leap days", () => {
    expect(daysBetween("2026-09-14", "2026-09-14")).toBe(0);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2027-01-01", "2026-12-31")).toBe(-1);
    expect(daysBetween("2026-01-01", "2027-01-01")).toBe(365);
    expect(daysBetween("2028-01-01", "2029-01-01")).toBe(366);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
  });

  it("bounds the last day of a month and of a year by the next one's first midnight", () => {
    expect(dayEnd("2026-09-30")).toEqual(new Date(2026, 9, 1));
    expect(dayEnd("2026-12-31")).toEqual(new Date(2027, 0, 1));
    expect(dayEnd("2028-02-28")).toEqual(new Date(2028, 1, 29));
    expect(dayEnd("2028-02-29")).toEqual(new Date(2028, 2, 1));
    expect(dayStart("2027-01-01")).toEqual(new Date(2027, 0, 1));
  });

  it("counts how long ago by calendar days, not by hours", () => {
    const clock = fixedClock(new Date(2027, 0, 1, 0, 5));
    expect(daysAgo(new Date(2026, 11, 31, 23, 55).toISOString(), clock)).toBe(1);
    expect(daysAgo(new Date(2027, 0, 1, 0, 1).toISOString(), clock)).toBe(0);
    expect(daysAgo(new Date(2027, 0, 1, 23, 59).toISOString(), clock)).toBe(0);
    expect(daysAgo(new Date(2027, 0, 3, 9, 0).toISOString(), clock)).toBe(-2);
    expect(daysAgo(new Date(2026, 0, 1, 12, 0).toISOString(), clock)).toBe(365);
  });

  it("reads the local time at both ends of the day", () => {
    expect(localTime(fixedClock(new Date(2026, 7, 28, 0, 0)))).toBe("00:00");
    expect(localTime(fixedClock(new Date(2026, 7, 28, 23, 59, 59)))).toBe("23:59");
    expect(localTime(fixedClock(new Date(2026, 7, 28, 7, 7)))).toBe("07:07");
  });

  it("compares local times as text the way the clock orders them", () => {
    const times = ["00:00", "00:59", "09:05", "09:30", "10:00", "23:59"];
    expect([...times].sort()).toEqual(times);
    expect(times.map(minutesOfDay)).toEqual([0, 59, 545, 570, 600, 1439]);
  });
});

describe("weeks", () => {
  it("starts every day of a week on the same Monday", () => {
    for (const day of reference("2026-12-28", 7)) expect(startOfWeek(day)).toBe("2026-12-28");
    expect(startOfWeek("2027-01-04")).toBe("2027-01-04");
  });

  it("finds a Monday across a month end and a leap day", () => {
    expect(startOfWeek("2026-10-01")).toBe("2026-09-28");
    expect(startOfWeek("2028-03-01")).toBe("2028-02-28");
    expect(startOfWeek("2028-03-05")).toBe("2028-02-28");
  });

  it("gives a weekend day the work week it closes", () => {
    const week = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"];
    expect(weekdays("2027-01-02")).toEqual(week);
    expect(weekdays("2027-01-03")).toEqual(week);
    expect(weekdays("2026-12-28")).toEqual(week);
  });
});

describe("months", () => {
  it("starts on the first, whichever day is asked", () => {
    expect(startOfMonth("2026-12-31")).toBe("2026-12-01");
    expect(startOfMonth("2026-02-01")).toBe("2026-02-01");
  });

  it("clamps the end of a long month to the end of a shorter one", () => {
    expect(addMonths("2026-03-31", 1)).toBe("2026-04-30");
    expect(addMonths("2026-10-31", 1)).toBe("2026-11-30");
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2028-03-30", -1)).toBe("2028-02-29");
    expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonths("2028-02-29", -12)).toBe("2027-02-28");
  });

  it("does not clamp when the day exists", () => {
    expect(addMonths("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonths("2026-02-28", 1)).toBe("2026-03-28");
    expect(addMonths("2026-09-14", 0)).toBe("2026-09-14");
  });

  it("carries over year ends, forwards and back, by more than a year too", () => {
    expect(addMonths("2026-12-31", 1)).toBe("2027-01-31");
    expect(addMonths("2026-12-31", 2)).toBe("2027-02-28");
    expect(addMonths("2027-01-31", -1)).toBe("2026-12-31");
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2026-06-15", 12)).toBe("2027-06-15");
    expect(addMonths("2026-06-15", 25)).toBe("2028-07-15");
    expect(addMonths("2026-06-15", -18)).toBe("2024-12-15");
  });

  it("lays out a month that fits exactly four weeks", () => {
    // February 2027 runs Monday the 1st to Sunday the 28th.
    const weeks = monthGrid("2027-02-14");
    expect(weeks).toHaveLength(4);
    expect(weeks[0][0]).toBe("2027-02-01");
    expect(weeks[3][6]).toBe("2027-02-28");
  });

  it("lays out a month that needs six weeks", () => {
    // August 2026 starts on a Saturday and has 31 days.
    const weeks = monthGrid("2026-08-01");
    expect(weeks).toHaveLength(6);
    expect(weeks[0][0]).toBe("2026-07-27");
    expect(weeks[0][5]).toBe("2026-08-01");
    expect(weeks[5][0]).toBe("2026-08-31");
    expect(weeks[5][6]).toBe("2026-09-06");
  });

  it("lays out December and January across the year end", () => {
    const december = monthGrid("2026-12-31");
    expect(december[0][0]).toBe("2026-11-30");
    expect(december.at(-1)).toEqual(reference("2026-12-28", 7));

    const january = monthGrid("2027-01-01");
    expect(january[0]).toEqual(reference("2026-12-28", 7));
    expect(january.at(-1)![6]).toBe("2027-01-31");
  });

  it("gives the same grid for every day of the month", () => {
    const grid = monthGrid("2028-02-01");
    expect(monthGrid("2028-02-15")).toEqual(grid);
    expect(monthGrid("2028-02-29")).toEqual(grid);
    expect(grid.flat()).toContain("2028-02-29");
  });
});

/*
 * The checks above run in whatever zone the machine is in. These run the same
 * arithmetic in zones picked for their awkwardness: clocks that change at
 * midnight (Havana, Cairo), by half an hour (Lord Howe), in the southern
 * spring (Auckland), not at all (Kolkata, UTC), and at the far ends of the
 * date line (Kiritimati, Pago Pago).
 */
const ZONES = [
  "UTC",
  "Europe/Amsterdam",
  "America/New_York",
  "America/Havana",
  "Africa/Cairo",
  "Australia/Lord_Howe",
  "Pacific/Auckland",
  "Asia/Kolkata",
  "Pacific/Kiritimati",
  "Pacific/Pago_Pago",
];

describe.each(ZONES)("day arithmetic in %s", (zone) => {
  const FIRST = "2025-12-25";
  const days = reference(FIRST, 810); // to mid-March 2028, past a leap day
  let zoneBefore: string | undefined;

  beforeAll(() => {
    zoneBefore = process.env.TZ;
    process.env.TZ = zone;
  });

  afterAll(() => {
    if (zoneBefore === undefined) delete process.env.TZ;
    else process.env.TZ = zoneBefore;
  });

  beforeEach((context) => {
    // A runtime that will not switch zones has nothing to say here.
    const active = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    const wanted = new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
    if (active !== wanted) context.skip();
  });

  it("steps forward one calendar day at a time, never skipping or repeating", () => {
    const walked = [FIRST];
    for (let i = 1; i < days.length; i += 1) walked.push(addDays(walked[i - 1], 1));
    expect(walked).toEqual(days);
  });

  it("steps backward one calendar day at a time", () => {
    const walked = [days.at(-1)!];
    for (let i = 1; i < days.length; i += 1) walked.push(addDays(walked[i - 1], -1));
    expect(walked.reverse()).toEqual(days);
  });

  it("jumps any number of days in one go and counts the same number back", () => {
    const wrong: string[] = [];
    days.forEach((day, i) => {
      if (addDays(FIRST, i) !== day) wrong.push(`addDays +${i}`);
      if (addDays(day, -i) !== FIRST) wrong.push(`addDays -${i} from ${day}`);
      if (daysBetween(FIRST, day) !== i) wrong.push(`daysBetween to ${day}`);
      if (daysBetween(day, FIRST) !== 0 - i) wrong.push(`daysBetween from ${day}`);
    });
    expect(wrong).toEqual([]);
  });

  it("counts a week as seven days wherever it falls", () => {
    const wrong = days.filter((day) => daysBetween(day, addDays(day, 7)) !== 7);
    expect(wrong).toEqual([]);
  });

  it("bounds every day by its own start and the next day's start", () => {
    const wrong: string[] = [];
    days.slice(0, -1).forEach((day, i) => {
      const start = dayStart(day);
      const end = dayEnd(day);
      if (toDay(start) !== day) wrong.push(`start of ${day}`);
      if (end.getTime() !== dayStart(days[i + 1]).getTime()) wrong.push(`end of ${day}`);
      if (toDay(end) !== days[i + 1]) wrong.push(`end of ${day} is not the next day`);
      if (toDay(new Date(end.getTime() - 1)) !== day) wrong.push(`last moment of ${day}`);
      if (toDay(new Date(start.getTime() - 1)) === day) wrong.push(`moment before ${day}`);
      if (end.getTime() <= start.getTime()) wrong.push(`${day} has no length`);
    });
    expect(wrong).toEqual([]);
  });

  it("reads the day off a clock at breakfast, at noon and at the last minute", () => {
    const wrong: string[] = [];
    for (const day of days) {
      const [y, m, d] = day.split("-").map(Number);
      for (const [hour, minute] of [[8, 0], [12, 0], [23, 59]]) {
        const clock = fixedClock(new Date(y, m - 1, d, hour, minute));
        if (today(clock) !== day) wrong.push(`${day} ${hour}:${minute}`);
        if (instantToDay(nowInstant(clock)) !== day) wrong.push(`instant ${day} ${hour}:${minute}`);
        if (daysAgo(nowInstant(clock), clock) !== 0) wrong.push(`daysAgo ${day} ${hour}:${minute}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("finds the Monday on or before every day", () => {
    const wrong = days.filter((day) => {
      const monday = startOfWeek(day);
      const back = daysBetween(monday, day);
      return weekdayOf(monday) !== 1 || back < 0 || back > 6;
    });
    expect(wrong).toEqual([]);
  });

  it("hands out Monday to Friday of every day's week", () => {
    const wrong = days.filter((day) => {
      const week = weekdays(day);
      return (
        week.length !== 5 ||
        week.some((d, i) => weekdayOf(d) !== i + 1) ||
        week[0] !== startOfWeek(day)
      );
    });
    expect(wrong).toEqual([]);
  });

  it("lays out every month as whole Monday-first weeks that cover it exactly", () => {
    const wrong: string[] = [];
    for (let month = startOfMonth("2026-01-15"); month < "2028-03-01"; month = addMonths(month, 1)) {
      const weeks = monthGrid(month);
      const flat = weeks.flat();
      const last = addDays(addMonths(month, 1), -1);
      const ok =
        weeks.every((w) => w.length === 7) &&
        weekdayOf(flat[0]) === 1 &&
        flat.join() === reference(flat[0], flat.length).join() &&
        weeks[0].includes(month) &&
        weeks.at(-1)!.includes(last) &&
        weeks.length >= 4 &&
        weeks.length <= 6;
      if (!ok) wrong.push(month);
    }
    expect(wrong).toEqual([]);
  });

  it("moves a month at a time through every month end", () => {
    const wrong: string[] = [];
    for (let month = "2026-01-01"; month < "2028-03-01"; month = addMonths(month, 1)) {
      const next = addMonths(month, 1);
      if (next.slice(8) !== "01" || next <= month) wrong.push(month);
      if (addMonths(next, -1) !== month) wrong.push(`back from ${next}`);
      const lastDay = addDays(next, -1);
      if (startOfMonth(lastDay) !== month) wrong.push(`last day of ${month}`);
      if (startOfMonth(addMonths(lastDay, 1)) !== next) wrong.push(`${lastDay} plus a month`);
    }
    expect(wrong).toEqual([]);
  });
});
