import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../lib/clock";
import { addDays, dayStart, toInstant, today } from "../lib/time";
import { listCalendars, listEvents } from "./api";

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: fetchMock }));

const TOKEN = "ya29.access";
const clock = new ManualClock(new Date(2026, 8, 14, 9));
const timeMin = toInstant(dayStart(addDays(today(clock), -56)));
const timeMax = toInstant(dayStart(addDays(today(clock), 56)));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function requested(index = 0): URL {
  return new URL(fetchMock.mock.calls[index][0]);
}

/** One page of events holding just this one, read back through `listEvents`. */
async function mapped(raw: Record<string, unknown>) {
  fetchMock.mockResolvedValueOnce(json({ items: [raw] }));
  return listEvents(TOKEN, "primary", timeMin, timeMax);
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("a test reached for the real network"))),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("listing calendars", () => {
  it("asks for every calendar the account can read, with the bearer token", async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [] }));
    await listCalendars(TOKEN);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = requested();
    expect(url.origin + url.pathname).toBe(
      "https://www.googleapis.com/calendar/v3/users/me/calendarList",
    );
    expect(url.searchParams.get("minAccessRole")).toBe("reader");
    expect(url.searchParams.has("pageToken")).toBe(false);
    expect(fetchMock.mock.calls[0][1]).toEqual({ headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it("names a calendar by your override, then its summary, then its id", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        items: [
          { id: "me@example.com", summary: "me@example.com", summaryOverride: "Work", primary: true },
          { id: "team@group.calendar.google.com", summary: "Team" },
          { id: "bare@group.calendar.google.com" },
        ],
      }),
    );

    expect(await listCalendars(TOKEN)).toEqual([
      { id: "me@example.com", summary: "Work", primary: true },
      { id: "team@group.calendar.google.com", summary: "Team", primary: false },
      { id: "bare@group.calendar.google.com", summary: "bare@group.calendar.google.com", primary: false },
    ]);
  });

  it("leaves out a calendar Google marks as deleted", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ items: [{ id: "gone", summary: "Gone", deleted: true }, { id: "kept", summary: "Kept" }] }),
    );
    expect((await listCalendars(TOKEN)).map((c) => c.id)).toEqual(["kept"]);
  });

  it("follows the page token until Google stops handing one out", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ items: [{ id: "a" }], nextPageToken: "page-2" }))
      .mockResolvedValueOnce(json({ items: [{ id: "b" }], nextPageToken: "page-3" }))
      .mockResolvedValueOnce(json({ items: [{ id: "c" }] }));

    expect((await listCalendars(TOKEN)).map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(requested(1).searchParams.get("pageToken")).toBe("page-2");
    expect(requested(2).searchParams.get("pageToken")).toBe("page-3");
    expect(requested(2).searchParams.get("minAccessRole")).toBe("reader");
  });

  it("reads an answer without items as no calendars", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    expect(await listCalendars(TOKEN)).toEqual([]);
  });

  it("fails with the status when Google refuses", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 403 } }, 403));
    await expect(listCalendars(TOKEN)).rejects.toThrow("Google Calendar said 403");
  });

  it("fails when the network does", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(listCalendars(TOKEN)).rejects.toThrow("offline");
  });

  it("fails on a body that is not JSON rather than inventing calendars", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>captive portal</html>", { status: 200 }));
    await expect(listCalendars(TOKEN)).rejects.toThrow();
  });
});

describe("listing events", () => {
  it("asks for the window with recurrences expanded, in start order", async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [] }));
    await listEvents(TOKEN, "me@example.com", timeMin, timeMax);

    const url = requested();
    expect(url.origin).toBe("https://www.googleapis.com");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      singleEvents: "true",
      orderBy: "startTime",
      timeMin,
      timeMax,
      maxResults: "250",
    });
    expect(fetchMock.mock.calls[0][1]).toEqual({ headers: { Authorization: `Bearer ${TOKEN}` } });
  });

  it("escapes a calendar id so its # and @ stay inside the path", async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [] }));
    const id = "nl.dutch#holiday@group.v.calendar.google.com";
    await listEvents(TOKEN, id, timeMin, timeMax);

    const url = requested();
    expect(url.hash).toBe("");
    expect(url.pathname).toBe(`/calendar/v3/calendars/${encodeURIComponent(id)}/events`);
  });

  it("turns a timed event into UTC instants, whatever offset Google sent", async () => {
    const [meeting] = await mapped({
      id: "evt-1",
      summary: "Ember weekly",
      start: { dateTime: "2026-09-15T10:00:00+02:00", timeZone: "Europe/Amsterdam" },
      end: { dateTime: "2026-09-15T10:45:00+02:00", timeZone: "Europe/Amsterdam" },
    });

    expect(meeting).toEqual({
      id: "evt-1",
      calendarId: "primary",
      title: "Ember weekly",
      allDay: false,
      start: "2026-09-15T08:00:00.000Z",
      end: "2026-09-15T08:45:00.000Z",
      startDay: null,
      endDay: null,
      location: null,
      description: null,
      attendees: [],
      meetUrl: null,
      htmlLink: null,
      status: "confirmed",
    });
  });

  it("lands a timed event on the right instant when it crosses midnight in UTC", async () => {
    const [meeting] = await mapped({
      id: "late",
      start: { dateTime: "2026-09-15T23:30:00-07:00" },
      end: { dateTime: "2026-09-16T00:30:00-07:00" },
    });
    expect(meeting.start).toBe("2026-09-16T06:30:00.000Z");
    expect(meeting.end).toBe("2026-09-16T07:30:00.000Z");
  });

  it("keeps an all-day event as plain days, end exclusive as Google gives it", async () => {
    const [meeting] = await mapped({
      id: "evt-2",
      summary: "Offsite",
      start: { date: "2026-09-15" },
      end: { date: "2026-09-17" },
    });

    expect(meeting).toMatchObject({
      allDay: true,
      start: null,
      end: null,
      startDay: "2026-09-15",
      endDay: "2026-09-17",
    });
  });

  it("carries the location, description, link and status across", async () => {
    const [meeting] = await mapped({
      id: "evt-3",
      status: "tentative",
      summary: "Review",
      location: "Room 4",
      description: "Bring the numbers",
      htmlLink: "https://www.google.com/calendar/event?eid=abc",
      start: { dateTime: "2026-09-15T08:00:00Z" },
      end: { dateTime: "2026-09-15T09:00:00Z" },
    });

    expect(meeting).toMatchObject({
      status: "tentative",
      location: "Room 4",
      description: "Bring the numbers",
      htmlLink: "https://www.google.com/calendar/event?eid=abc",
    });
  });

  it("calls an event without a title, or with a blank one, untitled", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        items: [
          { id: "a", start: { date: "2026-09-15" }, end: { date: "2026-09-16" } },
          { id: "b", summary: "   ", start: { date: "2026-09-15" }, end: { date: "2026-09-16" } },
          { id: "c", summary: "  Standup ", start: { date: "2026-09-15" }, end: { date: "2026-09-16" } },
        ],
      }),
    );
    const meetings = await listEvents(TOKEN, "primary", timeMin, timeMax);
    expect(meetings.map((m) => m.title)).toEqual(["(untitled)", "(untitled)", "Standup"]);
  });

  it("lists the people invited, leaving out rooms and anyone without an address", async () => {
    const [meeting] = await mapped({
      id: "evt-4",
      start: { dateTime: "2026-09-15T08:00:00Z" },
      end: { dateTime: "2026-09-15T09:00:00Z" },
      attendees: [
        { email: "me@example.com", self: true, responseStatus: "accepted" },
        { email: "sanne@eastmoor.example", displayName: "Sanne de Vries", responseStatus: "needsAction" },
        { email: "room-4@resource.calendar.google.com", displayName: "Room 4", resource: true },
        { displayName: "No Address" },
        { email: "quiet@eastmoor.example" },
      ],
    });

    expect(meeting.attendees).toEqual([
      { name: null, email: "me@example.com", self: true, response: "accepted" },
      { name: "Sanne de Vries", email: "sanne@eastmoor.example", self: false, response: "needsAction" },
      { name: null, email: "quiet@eastmoor.example", self: false, response: null },
    ]);
  });

  it("prefers the Meet link, then a video entry point, then nothing", async () => {
    const base = { start: { date: "2026-09-15" }, end: { date: "2026-09-16" } };
    fetchMock.mockResolvedValueOnce(
      json({
        items: [
          {
            ...base,
            id: "meet",
            hangoutLink: "https://meet.google.com/abc-defg-hij",
            conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://other.example/v" }] },
          },
          {
            ...base,
            id: "zoom",
            conferenceData: {
              entryPoints: [
                { entryPointType: "phone", uri: "tel:+31-20-000-0000" },
                { entryPointType: "video", uri: "https://zoom.example/j/1" },
              ],
            },
          },
          { ...base, id: "phone", conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:+1" }] } },
          { ...base, id: "none" },
        ],
      }),
    );

    const meetings = await listEvents(TOKEN, "primary", timeMin, timeMax);
    expect(meetings.map((m) => [m.id, m.meetUrl])).toEqual([
      ["meet", "https://meet.google.com/abc-defg-hij"],
      ["zoom", "https://zoom.example/j/1"],
      ["phone", null],
      ["none", null],
    ]);
  });

  it("drops cancelled events and events with no start at all", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        items: [
          { id: "cancelled", status: "cancelled", start: { date: "2026-09-15" }, end: { date: "2026-09-16" } },
          { id: "startless", summary: "Broken" },
          { id: "empty-start", start: {}, end: {} },
          { id: "kept", start: { date: "2026-09-15" }, end: { date: "2026-09-16" } },
        ],
      }),
    );
    const meetings = await listEvents(TOKEN, "primary", timeMin, timeMax);
    expect(meetings.map((m) => m.id)).toEqual(["kept"]);
  });

  it("ends a timed event when it starts if Google sends no end, and leaves an all-day one open", async () => {
    const [timed] = await mapped({ id: "t", start: { dateTime: "2026-09-15T10:00:00+02:00" } });
    expect(timed).toMatchObject({
      allDay: false,
      start: "2026-09-15T08:00:00.000Z",
      end: "2026-09-15T08:00:00.000Z",
    });

    const [allDay] = await mapped({ id: "d", start: { date: "2026-09-15" } });
    expect(allDay).toMatchObject({ startDay: "2026-09-15", endDay: null });
  });

  it("follows the page token, asking for the same window each time", async () => {
    const event = (id: string) => ({ id, start: { date: "2026-09-15" }, end: { date: "2026-09-16" } });
    fetchMock
      .mockResolvedValueOnce(json({ items: [event("a")], nextPageToken: "next" }))
      .mockResolvedValueOnce(json({ items: [event("b")] }));

    const meetings = await listEvents(TOKEN, "primary", timeMin, timeMax);
    expect(meetings.map((m) => m.id)).toEqual(["a", "b"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requested(0).searchParams.has("pageToken")).toBe(false);
    expect(Object.fromEntries(requested(1).searchParams)).toEqual({
      singleEvents: "true",
      orderBy: "startTime",
      timeMin,
      timeMax,
      maxResults: "250",
      pageToken: "next",
    });
  });

  it("reads an answer without items as no events", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    expect(await listEvents(TOKEN, "primary", timeMin, timeMax)).toEqual([]);
  });

  it("fails with the status when the access token is no longer accepted", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { code: 401 } }, 401));
    await expect(listEvents(TOKEN, "primary", timeMin, timeMax)).rejects.toThrow(
      "Google Calendar said 401",
    );
  });

  it("gives up on the whole listing when a later page fails", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ items: [{ id: "a", start: { date: "2026-09-15" } }], nextPageToken: "next" }),
      )
      .mockResolvedValueOnce(json({}, 500));
    await expect(listEvents(TOKEN, "primary", timeMin, timeMax)).rejects.toThrow(
      "Google Calendar said 500",
    );
  });
});
