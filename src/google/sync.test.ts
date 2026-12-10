import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlDriver } from "../db/driver";
import { googleCalendars, googleEvents, meta } from "../db/repo";
import type { Meeting } from "../domain/calendar";
import { ManualClock } from "../lib/clock";
import { type Day, type Instant, addDays, dayStart, toInstant, today } from "../lib/time";
import { createTestDb } from "../test/sqlite";

const { fetchMock, invoke } = vi.hoisted(() => ({
  fetchMock: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
  invoke: vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: fetchMock }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const KEY = "google_refresh_token";
const ME = "me@example.com";
const TEAM = "team@group.calendar.google.com";

type Raw = Record<string, unknown>;

let db: SqlDriver;
let clock: ManualClock;
let keychain: Map<string, string>;
let timeMin: Instant;
let timeMax: Instant;
// auth.ts keeps the access token in memory, so every test gets fresh modules.
let auth: typeof import("./auth");
let syncWindow: typeof import("./sync").syncWindow;

/** What Google holds; the fake API answers from it. */
let google: {
  calendars: Raw[];
  events: Record<string, Raw[] | number>;
  token: Response | (() => Response);
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function day(offset: number): Day {
  return addDays(today(clock), offset);
}

/** A local hour on a day near the clock, the way Google would send it. */
function at(offset: number, hour: number): string {
  const d = dayStart(day(offset));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).toISOString();
}

function timed(id: string, offset: number, hour: number, extra: Raw = {}): Raw {
  return {
    id,
    summary: id,
    start: { dateTime: at(offset, hour) },
    end: { dateTime: at(offset, hour + 1) },
    ...extra,
  };
}

function eventRequests(): URL[] {
  return fetchMock.mock.calls.map(([url]) => new URL(url)).filter((u) => u.pathname.endsWith("/events"));
}

async function cached(): Promise<Meeting[]> {
  return googleEvents.listBetween(db, timeMin, timeMax);
}

beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  invoke.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("a test reached for the real network"))),
  );

  keychain = new Map([[KEY, "1//refresh"]]);
  invoke.mockImplementation(async (command, args) => {
    const key = args?.key as string;
    if (command === "secret_get") return keychain.get(key) ?? null;
    if (command === "secret_set") return void keychain.set(key, args?.value as string);
    if (command === "secret_delete") return void keychain.delete(key);
    throw new Error(`unexpected command ${command}`);
  });

  google = {
    calendars: [
      { id: ME, summary: ME, primary: true },
      { id: TEAM, summary: "Team" },
    ],
    events: { [ME]: [], [TEAM]: [] },
    token: () => json({ access_token: "ya29.access", expires_in: 3600 }),
  };
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(input);
    if (url.hostname === "oauth2.googleapis.com") {
      return typeof google.token === "function" ? google.token() : google.token;
    }
    if (url.pathname.endsWith("/users/me/calendarList")) return json({ items: google.calendars });
    const match = /\/calendars\/(.+)\/events$/.exec(url.pathname);
    if (match) {
      const answer = google.events[decodeURIComponent(match[1])];
      if (typeof answer === "number") return json({}, answer);
      return answer ? json({ items: answer }) : json({}, 404);
    }
    throw new Error(`unexpected request ${input}`);
  });

  db = await createTestDb();
  clock = new ManualClock(new Date(2026, 8, 14, 9));
  timeMin = toInstant(dayStart(day(-56)));
  timeMax = toInstant(dayStart(day(56)));
  auth = await import("./auth");
  ({ syncWindow } = await import("./sync"));
  await meta.set(db, auth.META_CLIENT_ID, "client-id");
  await meta.set(db, auth.META_CLIENT_SECRET, "client-secret");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a calendar sync", () => {
  it("caches every calendar and its events, and notes when", async () => {
    google.events[ME] = [timed("standup", 1, 9)];
    google.events[TEAM] = [timed("retro", 2, 14)];
    await syncWindow(db, clock, timeMin, timeMax);

    expect(await googleCalendars.list(db)).toEqual([
      { id: ME, summary: ME, enabled: true },
      { id: TEAM, summary: "Team", enabled: true },
    ]);
    expect((await cached()).map((m) => [m.calendarId, m.id, m.start, m.end])).toEqual([
      [ME, "standup", at(1, 9), at(1, 10)],
      [TEAM, "retro", at(2, 14), at(2, 15)],
    ]);
    expect(await meta.get(db, auth.META_LAST_SYNC)).toBe(clock.now().toISOString());
  });

  it("learns the account's address from the primary calendar", async () => {
    await syncWindow(db, clock, timeMin, timeMax);
    expect(await meta.get(db, auth.META_EMAIL)).toBe(ME);
  });

  it("asks each calendar for exactly the window, with the access token", async () => {
    await syncWindow(db, clock, timeMin, timeMax);

    const requests = eventRequests();
    expect(requests.map((u) => decodeURIComponent(u.pathname.split("/")[4])).sort()).toEqual([ME, TEAM]);
    for (const url of requests) {
      expect(url.searchParams.get("timeMin")).toBe(timeMin);
      expect(url.searchParams.get("timeMax")).toBe(timeMax);
    }
    for (const [url, init] of fetchMock.mock.calls) {
      if (new URL(url).hostname !== "www.googleapis.com") continue;
      expect(init?.headers).toEqual({ Authorization: "Bearer ya29.access" });
    }
  });

  it("only reads: the token refresh is the one request that is not a GET", async () => {
    google.events[ME] = [timed("standup", 1, 9)];
    await syncWindow(db, clock, timeMin, timeMax);

    const writes = fetchMock.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET");
    expect(writes.map(([url]) => url)).toEqual(["https://oauth2.googleapis.com/token"]);
    for (const [url, init] of fetchMock.mock.calls) {
      if (new URL(url).hostname === "www.googleapis.com") expect(init?.body).toBeUndefined();
    }
  });

  it("keeps an all-day event on its days and a timed one on its instants", async () => {
    google.events[ME] = [
      { id: "offsite", summary: "Offsite", start: { date: day(3) }, end: { date: day(5) } },
      timed("standup", 3, 9),
    ];
    await syncWindow(db, clock, timeMin, timeMax);

    const byId = new Map((await cached()).map((m) => [m.id, m]));
    expect(byId.get("offsite")).toMatchObject({
      allDay: true,
      startDay: day(3),
      endDay: day(5),
      start: null,
      end: null,
    });
    expect(byId.get("standup")).toMatchObject({
      allDay: false,
      start: at(3, 9),
      end: at(3, 10),
      startDay: null,
      endDay: null,
    });
  });

  it("keeps who was invited and where to join", async () => {
    google.events[ME] = [
      timed("review", 1, 13, {
        hangoutLink: "https://meet.google.com/abc-defg-hij",
        attendees: [
          { email: ME, self: true, responseStatus: "accepted" },
          { email: "sanne@eastmoor.example", displayName: "Sanne de Vries", responseStatus: "tentative" },
        ],
      }),
    ];
    await syncWindow(db, clock, timeMin, timeMax);

    const [review] = await cached();
    expect(review.meetUrl).toBe("https://meet.google.com/abc-defg-hij");
    expect(review.attendees).toEqual([
      { name: null, email: ME, self: true, response: "accepted" },
      { name: "Sanne de Vries", email: "sanne@eastmoor.example", self: false, response: "tentative" },
    ]);
  });
});

describe("the next sync", () => {
  beforeEach(async () => {
    google.events[ME] = [
      timed("standup", 1, 9),
      timed("lunch", 2, 12),
      { id: "offsite", summary: "Offsite", start: { date: day(3) }, end: { date: day(4) } },
    ];
    await syncWindow(db, clock, timeMin, timeMax);
    clock.advance({ minutes: 5 });
  });

  it("drops what Google no longer returns", async () => {
    google.events[ME] = [timed("standup", 1, 9)];
    await syncWindow(db, clock, timeMin, timeMax);
    expect((await cached()).map((m) => m.id)).toEqual(["standup"]);
  });

  it("drops an event Google now reports as cancelled", async () => {
    google.events[ME] = [timed("standup", 1, 9), timed("lunch", 2, 12, { status: "cancelled" })];
    await syncWindow(db, clock, timeMin, timeMax);
    expect((await cached()).map((m) => m.id)).toEqual(["standup"]);
  });

  it("moves and renames an event in place rather than doubling it", async () => {
    google.events[ME] = [timed("standup", 4, 11, { summary: "Standup (moved)" })];
    await syncWindow(db, clock, timeMin, timeMax);

    expect((await cached()).map((m) => [m.id, m.title, m.start])).toEqual([
      ["standup", "Standup (moved)", at(4, 11)],
    ]);
  });

  it("follows a calendar's new name", async () => {
    google.calendars[1] = { id: TEAM, summary: "Team", summaryOverride: "Eastmoor team" };
    await syncWindow(db, clock, timeMin, timeMax);
    expect((await googleCalendars.list(db)).map((c) => c.summary)).toEqual(["Eastmoor team", ME]);
  });

  it("moves the last-sync mark forward", async () => {
    await syncWindow(db, clock, timeMin, timeMax);
    expect(await meta.get(db, auth.META_LAST_SYNC)).toBe(clock.now().toISOString());
  });

  it("leaves events outside the window it was asked about alone", async () => {
    const farMin = toInstant(dayStart(day(100)));
    const farMax = toInstant(dayStart(day(212)));
    google.events[ME] = [timed("conference", 150, 9)];
    await syncWindow(db, clock, farMin, farMax);

    google.events[ME] = [];
    await syncWindow(db, clock, timeMin, timeMax);

    expect(await cached()).toEqual([]);
    expect((await googleEvents.listBetween(db, farMin, farMax)).map((m) => m.id)).toEqual(["conference"]);
  });

  it("skips a calendar you switched off, and keeps it switched off", async () => {
    await googleCalendars.setEnabled(db, ME, false);
    fetchMock.mockClear();
    google.events[ME] = [];
    await syncWindow(db, clock, timeMin, timeMax);

    expect(eventRequests().map((u) => decodeURIComponent(u.pathname.split("/")[4]))).toEqual([TEAM]);
    expect((await googleCalendars.list(db)).find((c) => c.id === ME)?.enabled).toBe(false);
    expect(await cached()).toEqual([]);

    // Its events were only hidden, not thrown away with the switch.
    await googleCalendars.setEnabled(db, ME, true);
    expect((await cached()).map((m) => m.id)).toEqual(["standup", "lunch", "offsite"]);
  });

  it("reuses the access token while it is still good", async () => {
    await syncWindow(db, clock, timeMin, timeMax);
    const refreshes = fetchMock.mock.calls.filter(([url]) => url === "https://oauth2.googleapis.com/token");
    expect(refreshes).toHaveLength(1);
  });

  it("carries on when a calendar has since been removed from the account", async () => {
    google.calendars = [{ id: ME, summary: ME, primary: true }];
    delete google.events[TEAM];
    google.events[ME] = [timed("standup", 1, 9)];

    await syncWindow(db, clock, timeMin, timeMax);
    expect((await cached()).map((m) => m.id)).toEqual(["standup"]);
  });
});

describe("a calendar that has left the account", () => {
  const eventRows = async () =>
    (await db.select<{ id: string; calendar_id: string }>(
      "SELECT id, calendar_id FROM google_events ORDER BY id",
    )).map((r) => [r.id, r.calendar_id]);

  beforeEach(async () => {
    google.events[ME] = [timed("standup", 1, 9)];
    google.events[TEAM] = [timed("retro", 2, 14)];
    await syncWindow(db, clock, timeMin, timeMax);
    expect(await eventRows()).toEqual([
      ["retro", TEAM],
      ["standup", ME],
    ]);
    clock.advance({ minutes: 5 });
  });

  it("is forgotten with its events, and the others are refreshed", async () => {
    google.calendars = [{ id: ME, summary: ME, primary: true }];
    delete google.events[TEAM];
    google.events[ME] = [timed("standup", 1, 9), timed("review", 3, 11)];
    fetchMock.mockClear();

    await syncWindow(db, clock, timeMin, timeMax);

    expect((await googleCalendars.list(db)).map((c) => c.id)).toEqual([ME]);
    expect(await eventRows()).toEqual([
      ["review", ME],
      ["standup", ME],
    ]);
    // Its events are not asked for any more, so there is no 404 to trip over.
    expect(eventRequests().map((u) => decodeURIComponent(u.pathname))).toEqual([
      `/calendar/v3/calendars/${ME}/events`,
    ]);
    expect(await meta.get(db, auth.META_LAST_SYNC)).toBe(clock.now().toISOString());
  });

  it("goes even when it was switched off here, and the next sync is clean too", async () => {
    await googleCalendars.setEnabled(db, TEAM, false);
    google.calendars = [{ id: ME, summary: ME, primary: true }];
    delete google.events[TEAM];

    await syncWindow(db, clock, timeMin, timeMax);
    await syncWindow(db, clock, timeMin, timeMax);

    expect((await googleCalendars.list(db)).map((c) => c.id)).toEqual([ME]);
    expect(await eventRows()).toEqual([["standup", ME]]);
  });

  it("keeps a calendar that is still listed, with the choice made about it", async () => {
    await googleCalendars.setEnabled(db, TEAM, false);

    await syncWindow(db, clock, timeMin, timeMax);

    expect(await googleCalendars.list(db)).toEqual([
      { id: ME, summary: ME, enabled: true },
      { id: TEAM, summary: "Team", enabled: false },
    ]);
    expect(await eventRows()).toEqual([
      ["retro", TEAM],
      ["standup", ME],
    ]);
  });

  it("removes nothing when the listing fails", async () => {
    google.calendars = [{ id: ME, summary: ME, primary: true }];
    fetchMock.mockImplementationOnce(async () => json({}, 503));

    await expect(syncWindow(db, clock, timeMin, timeMax)).rejects.toThrow("Google Calendar said 503");

    expect((await googleCalendars.list(db)).map((c) => c.id).sort()).toEqual([ME, TEAM].sort());
    expect(await eventRows()).toEqual([
      ["retro", TEAM],
      ["standup", ME],
    ]);
  });

  it("removes nothing when the listing comes back empty", async () => {
    google.calendars = [];

    await syncWindow(db, clock, timeMin, timeMax);

    expect((await googleCalendars.list(db)).map((c) => c.id).sort()).toEqual([ME, TEAM].sort());
    expect(await eventRows()).toEqual([
      ["retro", TEAM],
      ["standup", ME],
    ]);
  });
});

describe("a calendar sync that fails", () => {
  let before: string;

  beforeEach(async () => {
    google.events[ME] = [timed("standup", 1, 9)];
    google.events[TEAM] = [timed("retro", 2, 14)];
    await syncWindow(db, clock, timeMin, timeMax);
    before = clock.now().toISOString();
    clock.advance({ minutes: 5 });
  });

  it("keeps the cache and the last-sync mark when Google refuses the calendar list", async () => {
    google.calendars = [];
    fetchMock.mockImplementationOnce(async () => json({}, 503));

    await expect(syncWindow(db, clock, timeMin, timeMax)).rejects.toThrow("Google Calendar said 503");
    expect((await cached()).map((m) => m.id)).toEqual(["standup", "retro"]);
    expect(await meta.get(db, auth.META_LAST_SYNC)).toBe(before);
  });

  it("keeps a calendar's events when its listing fails, and does not claim to be in sync", async () => {
    google.events[ME] = 500;
    google.events[TEAM] = 500;

    await expect(syncWindow(db, clock, timeMin, timeMax)).rejects.toThrow("Google Calendar said 500");
    expect((await cached()).map((m) => m.id)).toEqual(["standup", "retro"]);
    expect(await meta.get(db, auth.META_LAST_SYNC)).toBe(before);
  });

  it("keeps the cache when the network drops", async () => {
    clock.advance({ hours: 2 });
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new Error("offline"));

    await expect(syncWindow(db, clock, timeMin, timeMax)).rejects.toThrow("offline");
    expect((await cached()).map((m) => m.id)).toEqual(["standup", "retro"]);
    expect(keychain.get(KEY)).toBe("1//refresh");
    expect(await meta.get(db, auth.META_LAST_SYNC)).toBe(before);
  });

  it("says the connection is gone when the grant was revoked, and keeps what was cached", async () => {
    clock.advance({ hours: 2 });
    google.token = () => json({ error: "invalid_grant" }, 400);
    fetchMock.mockClear();

    await expect(syncWindow(db, clock, timeMin, timeMax)).rejects.toBeInstanceOf(auth.Disconnected);
    expect(keychain.has(KEY)).toBe(false);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["https://oauth2.googleapis.com/token"]);
    expect((await cached()).map((m) => m.id)).toEqual(["standup", "retro"]);
    expect(await meta.get(db, auth.META_LAST_SYNC)).toBe(before);
  });

  it("asks nothing of the calendar API without a refresh token", async () => {
    clock.advance({ hours: 2 });
    keychain.clear();
    fetchMock.mockClear();

    await expect(syncWindow(db, clock, timeMin, timeMax)).rejects.toBeInstanceOf(auth.Disconnected);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
