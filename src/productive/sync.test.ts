import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlDriver } from "../db/driver";
import { meta, productiveBookings } from "../db/repo";
import { ManualClock } from "../lib/clock";
import { type Day, addDays, today } from "../lib/time";
import { createTestDb } from "../test/sqlite";
import {
  Disconnected,
  META_LAST_SYNC,
  META_ORG_ID,
  META_PERSON_ID,
  isConnected,
} from "./auth";
import { syncWindow } from "./sync";

const { fetchMock, invoke } = vi.hoisted(() => ({
  fetchMock: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
  invoke: vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: fetchMock }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const KEY = "productive_token";
const ORG = "4711";
const PERSON = "900";

type Raw = Record<string, unknown>;

let db: SqlDriver;
let clock: ManualClock;
let keychain: Map<string, string>;
let from: Day;
let to: Day;
/** What Productive holds: bookings, or a status to refuse with, or a dead line. */
let productive: { bookings: Raw[] | number | Error };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function day(offset: number): Day {
  return addDays(today(clock), offset);
}

function booking(id: string, startOffset: number, endOffset: number, minutes = 240): Raw {
  return {
    id,
    type: "bookings",
    attributes: { started_on: day(startOffset), ended_on: day(endOffset), time: minutes },
    relationships: { service: { data: { id: "50", type: "services" } } },
  };
}

async function cached() {
  return (await productiveBookings.listBetween(db, day(-400), day(400))).map((b) => b.id);
}

beforeEach(async () => {
  fetchMock.mockReset();
  invoke.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("a test reached for the real network"))),
  );
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
  vi.stubEnv("VITE_LIVE_CONNECTIONS", "1");

  keychain = new Map([[KEY, "pat-123"]]);
  invoke.mockImplementation(async (command, args) => {
    const key = args?.key as string;
    if (command === "secret_get") return keychain.get(key) ?? null;
    if (command === "secret_set") return void keychain.set(key, args?.value as string);
    if (command === "secret_delete") return void keychain.delete(key);
    throw new Error(`unexpected command ${command}`);
  });

  productive = { bookings: [] };
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/bookings")) {
      if (productive.bookings instanceof Error) throw productive.bookings;
      if (typeof productive.bookings === "number") return json({}, productive.bookings);
      return json({
        data: productive.bookings,
        included: [
          {
            id: "50",
            type: "services",
            attributes: { name: "Frontend" },
            relationships: { deal: { data: { id: "77", type: "deals" } } },
          },
        ],
      });
    }
    if (url.pathname.endsWith("/deals/77")) {
      return json({
        data: {
          id: "77",
          type: "deals",
          attributes: { name: "Ember 2026" },
          relationships: {
            project: { data: { id: "p1", type: "projects" } },
            company: { data: { id: "c1", type: "companies" } },
          },
        },
        included: [
          { id: "p1", type: "projects", attributes: { name: "Eastmoor Ember" } },
          { id: "c1", type: "companies", attributes: { name: "Eastmoor" } },
        ],
      });
    }
    throw new Error(`unexpected request ${input}`);
  });

  db = await createTestDb();
  clock = new ManualClock(new Date(2026, 8, 14, 9));
  from = day(-56);
  to = day(56);
  await meta.set(db, META_ORG_ID, ORG);
  await meta.set(db, META_PERSON_ID, PERSON);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a bookings sync", () => {
  it("caches the window's bookings and notes when", async () => {
    productive.bookings = [booking("b1", 1, 3), booking("b2", 7, 7, 480)];
    await syncWindow(db, clock, from, to);

    expect(await productiveBookings.listBetween(db, from, to)).toEqual([
      {
        id: "b1",
        project: "Eastmoor Ember",
        client: "Eastmoor",
        budget: "Ember 2026",
        startDay: day(1),
        endDay: day(3),
        minutesPerDay: 240,
        note: null,
        url: `https://app.productive.io/${ORG}/bookings/b1`,
        draft: false,
      },
      {
        id: "b2",
        project: "Eastmoor Ember",
        client: "Eastmoor",
        budget: "Ember 2026",
        startDay: day(7),
        endDay: day(7),
        minutesPerDay: 480,
        note: null,
        url: `https://app.productive.io/${ORG}/bookings/b2`,
        draft: false,
      },
    ]);
    expect(await meta.get(db, META_LAST_SYNC)).toBe(clock.now().toISOString());
  });

  it("asks with the stored credentials for exactly the window", async () => {
    await syncWindow(db, clock, from, to);

    const [input, init] = fetchMock.mock.calls[0];
    const url = new URL(input);
    expect(url.searchParams.get("filter[person_id]")).toBe(PERSON);
    expect(url.searchParams.get("filter[after]")).toBe(from);
    expect(url.searchParams.get("filter[before]")).toBe(to);
    expect(init?.headers).toMatchObject({ "X-Auth-Token": "pat-123", "X-Organization-Id": ORG });
  });

  it("only reads: every request is a GET without a body", async () => {
    productive.bookings = [booking("b1", 1, 3)];
    await syncWindow(db, clock, from, to);

    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.method ?? "GET").toBe("GET");
      expect(init?.body).toBeUndefined();
    }
  });

  it("drops a booking Productive no longer returns and follows one that moved", async () => {
    productive.bookings = [booking("gone", 1, 3), booking("moved", 5, 6)];
    await syncWindow(db, clock, from, to);

    clock.advance({ minutes: 5 });
    productive.bookings = [booking("moved", 10, 12, 120)];
    await syncWindow(db, clock, from, to);

    expect(await productiveBookings.listBetween(db, from, to)).toMatchObject([
      { id: "moved", startDay: day(10), endDay: day(12), minutesPerDay: 120 },
    ]);
    expect(await meta.get(db, META_LAST_SYNC)).toBe(clock.now().toISOString());
  });

  it("empties the window when nothing is booked any more", async () => {
    productive.bookings = [booking("b1", 1, 3)];
    await syncWindow(db, clock, from, to);
    productive.bookings = [];
    await syncWindow(db, clock, from, to);
    expect(await cached()).toEqual([]);
  });

  it("leaves bookings outside the window alone", async () => {
    productive.bookings = [booking("far-past", -90, -80)];
    await syncWindow(db, clock, day(-200), day(-70));
    productive.bookings = [booking("far-future", 100, 104)];
    await syncWindow(db, clock, day(70), day(200));

    productive.bookings = [booking("inside", 0, 0)];
    await syncWindow(db, clock, from, to);
    expect(await cached()).toEqual(["far-past", "inside", "far-future"]);
  });

  it("replaces a booking that only touches the window's first or last day", async () => {
    productive.bookings = [booking("ends-on-first-day", -60, -56), booking("starts-on-last-day", 56, 60)];
    await syncWindow(db, clock, day(-200), day(200));

    productive.bookings = [];
    await syncWindow(db, clock, from, to);
    expect(await cached()).toEqual([]);
  });
});

describe("a bookings sync that cannot go ahead", () => {
  let before: string;

  beforeEach(async () => {
    productive.bookings = [booking("b1", 1, 3)];
    await syncWindow(db, clock, from, to);
    before = clock.now().toISOString();
    clock.advance({ minutes: 5 });
    fetchMock.mockClear();
  });

  it("asks nothing of Productive without a token", async () => {
    keychain.clear();
    await expect(syncWindow(db, clock, from, to)).rejects.toBeInstanceOf(Disconnected);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks nothing of Productive when it does not know who to ask for", async () => {
    await meta.set(db, META_PERSON_ID, "");
    await expect(syncWindow(db, clock, from, to)).rejects.toBeInstanceOf(Disconnected);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forgets a token Productive rejects, so the connection reads as gone", async () => {
    for (const status of [401, 403]) {
      keychain.set(KEY, "pat-123");
      productive.bookings = status;

      const failure = await syncWindow(db, clock, from, to).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(Disconnected);
      expect((failure as Error).message).toBe("Productive rejected the token");
      expect(keychain.has(KEY)).toBe(false);
      expect(await isConnected()).toBe(false);
    }
    expect(await meta.get(db, META_LAST_SYNC)).toBe(before);
  });

  it("keeps the token and the cache through a server error, without claiming to be in sync", async () => {
    productive.bookings = 500;

    const failure = await syncWindow(db, clock, from, to).catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(Disconnected);
    expect((failure as Error).message).toBe("Productive said 500");
    expect(keychain.get(KEY)).toBe("pat-123");
    expect(await cached()).toEqual(["b1"]);
    expect(await meta.get(db, META_LAST_SYNC)).toBe(before);
  });

  it("keeps the token and the cache when the network drops", async () => {
    productive.bookings = new Error("offline");

    await expect(syncWindow(db, clock, from, to)).rejects.toThrow("offline");
    expect(keychain.get(KEY)).toBe("pat-123");
    expect(await cached()).toEqual(["b1"]);
    expect(await meta.get(db, META_LAST_SYNC)).toBe(before);
  });
});
