import { describe, expect, it } from "vitest";
import { fixedClock } from "../lib/clock";
import { type Booking, buildCalendar, type Meeting } from "./calendar";
import {
  BOOKINGS_STALE,
  bookingLabel,
  bookingsOn,
  dayCapacity,
  hoursLabel,
  totalLabel,
} from "./capacity";
import type { Snapshot } from "./snapshot";
import type { Item } from "./types";

/* Monday 14 September 2026, mid-morning. */
const clock = fixedClock(new Date(2026, 8, 14, 10, 30));

let nextId = 1;

function mkItem(overrides: Partial<Item>): Item {
  const id = nextId++;
  return {
    id,
    clientId: 1,
    projectId: null,
    contactId: null,
    kind: "todo",
    title: `Item ${id}`,
    notes: null,
    deadline: null,
    deadlineTime: null,
    durationMinutes: null,
    ideaSince: null,
    startedOn: null,
    sentOn: null,
    checkinOn: null,
    checkinTime: null,
    lastChasedOn: null,
    chaseCount: 0,
    status: "open",
    outcome: null,
    createdAt: new Date(2026, 8, 1, 9).toISOString(),
    updatedAt: new Date(2026, 8, 1, 9).toISOString(),
    closedAt: null,
    pullKey: null,
    ...overrides,
  };
}

function mkSnapshot(items: Item[]): Snapshot {
  return {
    clients: [
      { id: 1, name: "Eastmoor", notes: null, leading: false, archivedAt: null, createdAt: "" },
    ],
    projects: [{ id: 1, clientId: 1, name: "Ember", status: "active", createdAt: "" }],
    contacts: [],
    items,
    repos: [],
    pulls: [],
    ideasOfDay: null,
  };
}

function meeting(day: string, from: number, to: number, title = "Meeting"): Meeting {
  const [y, m, d] = day.split("-").map(Number);
  return {
    id: `m${nextId++}`,
    calendarId: "primary",
    title,
    allDay: false,
    start: new Date(y, m - 1, d, Math.floor(from), (from % 1) * 60).toISOString(),
    end: new Date(y, m - 1, d, Math.floor(to), (to % 1) * 60).toISOString(),
    startDay: null,
    endDay: null,
    location: null,
    description: null,
    attendees: [],
    meetUrl: null,
    htmlLink: null,
    status: "confirmed",
  };
}

function booking(overrides: Partial<Booking>): Booking {
  return {
    id: `b${nextId++}`,
    project: "Corporate",
    client: "Eastmoor",
    budget: null,
    startDay: "2026-09-14",
    endDay: "2026-09-14",
    minutesPerDay: 360,
    note: null,
    url: null,
    draft: false,
    ...overrides,
  };
}

/* The reference day: a 6h booking, three meetings (1h45), one timed hour. */
const snapshot = mkSnapshot([
  mkItem({ deadline: "2026-09-14", title: "Ship the redirect map" }),
  mkItem({ deadline: "2026-09-14", title: "Review the PR" }),
  mkItem({
    deadline: "2026-09-14",
    deadlineTime: "15:00",
    durationMinutes: 60,
    title: "Draft steering follow-up",
  }),
]);
const meetings = [
  meeting("2026-09-14", 10, 10.25, "Standup"),
  meeting("2026-09-14", 11, 12, "Steering"),
  meeting("2026-09-14", 14, 14.5, "Check-in"),
];

describe("bookingsOn", () => {
  it("expands a multi-day booking over working days only", () => {
    const b = booking({ startDay: "2026-09-14", endDay: "2026-09-21" });
    expect(bookingsOn([b], "2026-09-16")).toHaveLength(1);
    expect(bookingsOn([b], "2026-09-19")).toHaveLength(0); // Saturday
    expect(bookingsOn([b], "2026-09-21")).toHaveLength(1);
    expect(bookingsOn([b], "2026-09-22")).toHaveLength(0);
  });
});

describe("dayCapacity", () => {
  it("adds booking, timed meetings and timed tasks; untimed tasks don't count", () => {
    const model = buildCalendar(
      snapshot,
      { meetings, bookings: [booking({})], bookingsSynced: true },
      clock,
      "day",
      "2026-09-14",
    );
    if (model.view !== "day") throw new Error("expected day");
    expect(model.capacity).toMatchObject({
      bookedMinutes: 360,
      meetingMinutes: 105,
      taskMinutes: 60,
      totalMinutes: 525,
      overMinutes: 45,
    });
    expect(totalLabel(model.capacity)).toBe("8h45 · 45 min over");
  });

  it("reads the split day and the exact fit", () => {
    const bookings = [
      booking({ minutesPerDay: 240 }),
      booking({ project: "Frontend", client: "Kestrel", minutesPerDay: 120 }),
    ];
    const twoHours = [meeting("2026-09-14", 10, 11), meeting("2026-09-14", 13, 14)];
    const model = buildCalendar(
      mkSnapshot([]),
      { meetings: twoHours, bookings, bookingsSynced: true },
      clock,
      "day",
      "2026-09-14",
    );
    if (model.view !== "day") throw new Error("expected day");
    expect(model.capacity.overMinutes).toBe(0);
    expect(totalLabel(model.capacity)).toBe("8h of 8");
  });

  it("keeps the strip for a meeting-only day and hides it for a quiet one", () => {
    const busy = dayCapacity(
      buildDay(mkSnapshot([]), meetings, "2026-09-14"),
      [],
      { bookingsSynced: true },
    );
    expect(busy.totalMinutes).toBe(105);
    const quiet = dayCapacity(buildDay(mkSnapshot([]), [], "2026-09-14"), [], {
      bookingsSynced: true,
    });
    expect(quiet.totalMinutes).toBe(0);
  });

  it("leaves bookings out and says so while Productive is disconnected", () => {
    const model = buildCalendar(
      snapshot,
      { meetings, bookings: [booking({})], bookingsSynced: false },
      clock,
      "day",
      "2026-09-14",
    );
    if (model.view !== "day") throw new Error("expected day");
    expect(model.capacity.bookedMinutes).toBe(0);
    expect(model.capacity.bookingsUnavailable).toBe(true);
  });

  it("keeps the last bookings and says so when a sync failed", () => {
    const last = [booking({})];
    const model = buildCalendar(
      snapshot,
      { meetings, bookings: last, bookingsSynced: true, bookingsStale: true },
      clock,
      "day",
      "2026-09-14",
    );
    if (model.view !== "day") throw new Error("expected day");
    const fresh = buildCalendar(
      snapshot,
      { meetings, bookings: last, bookingsSynced: true },
      clock,
      "day",
      "2026-09-14",
    );
    if (fresh.view !== "day") throw new Error("expected day");
    // The same bookings and the same total as a day that synced; only the flag differs.
    expect(model.capacity.bookings).toEqual(fresh.capacity.bookings);
    expect(model.capacity.bookings).toHaveLength(1);
    expect(model.capacity.totalMinutes).toBe(fresh.capacity.totalMinutes);
    expect(model.capacity.bookingsUnavailable).toBe(false);
    expect(model.capacity.bookingsStale).toBe(true);
    expect(BOOKINGS_STALE).toBe("Productive could not be reached to update");
  });

  it("is not stale once a sync has succeeded, or when nothing was said", () => {
    for (const bookingsStale of [false, undefined]) {
      const capacity = dayCapacity(buildDay(snapshot, meetings, "2026-09-14"), [booking({})], {
        bookingsSynced: true,
        bookingsStale,
      });
      expect(capacity.bookingsStale).toBe(false);
      expect(capacity.bookings).toHaveLength(1);
    }
  });

  it("still hides bookings while disconnected, and calls nothing stale", () => {
    const capacity = dayCapacity(buildDay(snapshot, meetings, "2026-09-14"), [booking({})], {
      bookingsSynced: false,
      bookingsStale: true,
    });
    expect(capacity.bookings).toEqual([]);
    expect(capacity.bookedMinutes).toBe(0);
    expect(capacity.bookingsUnavailable).toBe(true);
    expect(capacity.bookingsStale).toBe(false);
  });

  it("says it once for the week, and on each of its days", () => {
    const week = (bookingsStale: boolean, bookingsSynced = true) => {
      const model = buildCalendar(
        snapshot,
        { meetings, bookings: [booking({})], bookingsSynced, bookingsStale },
        clock,
        "week",
        "2026-09-14",
      );
      if (model.view !== "week") throw new Error("expected week");
      return model;
    };
    expect(week(true).bookingsStale).toBe(true);
    expect(week(true).days.every((d) => d.capacity.bookingsStale)).toBe(true);
    expect(week(false).bookingsStale).toBe(false);
    expect(week(true, false).bookingsStale).toBe(false);
  });

  it("marks the week's over-capacity day and the month cell", () => {
    const bookings = [
      booking({ startDay: "2026-09-14", endDay: "2026-09-15", minutesPerDay: 360 }),
      booking({
        project: "Frontend",
        client: "Kestrel",
        startDay: "2026-09-16",
        endDay: "2026-09-16",
        minutesPerDay: 360,
      }),
    ];
    const week = buildCalendar(
      mkSnapshot([]),
      {
        meetings: [meeting("2026-09-16", 9, 11), meeting("2026-09-16", 14, 15)],
        bookings,
        bookingsSynced: true,
      },
      clock,
      "week",
      "2026-09-14",
    );
    if (week.view !== "week") throw new Error("expected week");
    expect(week.days.map((d) => d.capacity.overMinutes)).toEqual([0, 0, 60, 0, 0]);

    const month = buildCalendar(
      mkSnapshot([]),
      { meetings: [meeting("2026-09-16", 9, 12)], bookings, bookingsSynced: true },
      clock,
      "month",
      "2026-09-14",
    );
    if (month.view !== "month") throw new Error("expected month");
    const wed = month.weeks.flat().find((c) => c.day === "2026-09-16")!;
    expect(wed.projects).toEqual(["Frontend"]);
    expect(wed.overMinutes).toBe(60);
  });
});

function buildDay(snapshot: Snapshot, meetings: Meeting[], day: string) {
  const model = buildCalendar(
    snapshot,
    { meetings, bookings: [], bookingsSynced: true },
    clock,
    "day",
    day,
  );
  if (model.view !== "day") throw new Error("expected day");
  return model.entries;
}

describe("words", () => {
  it("labels lengths the mono way", () => {
    expect(hoursLabel(360)).toBe("6h");
    expect(hoursLabel(105)).toBe("1h45");
    expect(hoursLabel(45)).toBe("45 min");
  });
});

describe("bookingLabel", () => {
  it("names the company, then the budget", () => {
    expect(bookingLabel(booking({ client: "Bexley", project: "Bexley website", budget: "Frontend" })))
      .toBe("Bexley · Frontend");
  });
  it("falls back to the project when the budget is unknown", () => {
    expect(bookingLabel(booking({ client: "Eastmoor", project: "Corporate" })))
      .toBe("Eastmoor · Corporate");
  });
  it("does not repeat a company that is its own budget", () => {
    expect(bookingLabel(booking({ client: "Kestrel", project: "Kestrel", budget: "Kestrel" })))
      .toBe("Kestrel");
  });
});
