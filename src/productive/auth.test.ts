import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlDriver } from "../db/driver";
import { meta, productiveBookings } from "../db/repo";
import type { Booking } from "../domain/calendar";
import { ManualClock } from "../lib/clock";
import { addDays, today } from "../lib/time";
import { createTestDb } from "../test/sqlite";
import { Unauthorized } from "./api";
import {
  Disconnected,
  META_LAST_SYNC,
  META_ORG_ID,
  META_ORG_NAME,
  META_PERSON_ID,
  connect,
  credentials,
  disconnect,
  forgetToken,
  isConnected,
} from "./auth";

const { fetchMock, invoke } = vi.hoisted(() => ({
  fetchMock: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
  invoke: vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: fetchMock }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const KEY = "productive_token";
const ORG = "4711";

let db: SqlDriver;
let clock: ManualClock;
let keychain: Map<string, string>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** A Productive that knows the token as person 900 of Eastmoor Studio. */
function productiveKnowsTheToken(orgName: string | null = "Eastmoor Studio") {
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/organization_memberships")) {
      return json({
        data: [
          {
            id: "1",
            type: "organization_memberships",
            relationships: {
              organization: { data: { id: ORG, type: "organizations" } },
              person: { data: { id: "900", type: "people" } },
            },
          },
        ],
        included: orgName ? [{ id: ORG, type: "organizations", attributes: { name: orgName } }] : [],
      });
    }
    return json({}, 404);
  });
}

function liveConnections() {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
  vi.stubEnv("VITE_LIVE_CONNECTIONS", "1");
}

beforeEach(async () => {
  fetchMock.mockReset();
  invoke.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("a test reached for the real network"))),
  );

  keychain = new Map();
  invoke.mockImplementation(async (command, args) => {
    const key = args?.key as string;
    if (command === "secret_get") return keychain.get(key) ?? null;
    if (command === "secret_set") return void keychain.set(key, args?.value as string);
    if (command === "secret_delete") return void keychain.delete(key);
    throw new Error(`unexpected command ${command}`);
  });

  db = await createTestDb();
  clock = new ManualClock(new Date(2026, 8, 14, 9));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("whether Productive is connected", () => {
  it("is when the keychain holds a token", async () => {
    liveConnections();
    keychain.set(KEY, "pat-123");
    expect(await isConnected()).toBe(true);
    expect(invoke).toHaveBeenCalledWith("secret_get", { key: KEY });
  });

  it("is not when the keychain holds none, or cannot be read", async () => {
    liveConnections();
    expect(await isConnected()).toBe(false);

    invoke.mockRejectedValue(new Error("keychain locked"));
    expect(await isConnected()).toBe(false);
  });

  it("is never in a dev build or a browser tab, and the keychain stays shut", async () => {
    keychain.set(KEY, "pat-123");

    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    expect(await isConnected()).toBe(false);

    vi.stubGlobal("window", {});
    vi.stubEnv("VITE_LIVE_CONNECTIONS", "1");
    expect(await isConnected()).toBe(false);

    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("connecting", () => {
  it("keeps the token in the keychain and the facts in the database", async () => {
    productiveKnowsTheToken();
    await connect(db, "pat-123", ORG, null);

    expect(keychain.get(KEY)).toBe("pat-123");
    expect(await meta.get(db, META_ORG_ID)).toBe(ORG);
    expect(await meta.get(db, META_PERSON_ID)).toBe("900");
    expect(await meta.get(db, META_ORG_NAME)).toBe("Eastmoor Studio");
    expect(await db.select("SELECT key FROM app_meta WHERE value = ?", ["pat-123"])).toEqual([]);
  });

  it("trims what was pasted before using or keeping it", async () => {
    productiveKnowsTheToken();
    await connect(db, "  pat-123\n", ` ${ORG} `, null);

    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      "X-Auth-Token": "pat-123",
      "X-Organization-Id": ORG,
    });
    expect(keychain.get(KEY)).toBe("pat-123");
    expect(await meta.get(db, META_ORG_ID)).toBe(ORG);
  });

  it("uses the email, trimmed, when memberships do not say who you are", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/organization_memberships")) return json({ data: [] });
      if (url.pathname.endsWith("/people")) return json({ data: [{ id: "900", type: "people" }] });
      return json({}, 404);
    });
    await connect(db, "pat-123", ORG, "  me@example.com ");

    const people = fetchMock.mock.calls.map(([url]) => new URL(url)).find((u) => u.pathname.endsWith("/people"));
    expect(people?.searchParams.get("filter[email]")).toBe("me@example.com");
    expect(await meta.get(db, META_PERSON_ID)).toBe("900");
  });

  it("treats a blank email as none given", async () => {
    fetchMock.mockImplementation(async () => json({ data: [] }));
    await expect(connect(db, "pat-123", ORG, "   ")).rejects.toThrow("add your Productive email");
    expect(fetchMock.mock.calls.some(([url]) => url.includes("/people"))).toBe(false);
  });

  it("stores an empty name when the organization's cannot be learned", async () => {
    productiveKnowsTheToken(null);
    await connect(db, "pat-123", ORG, null);
    expect(await meta.get(db, META_ORG_NAME)).toBe("");
  });

  it("keeps nothing when Productive rejects the token", async () => {
    fetchMock.mockImplementation(async () => json({}, 401));

    await expect(connect(db, "pat-wrong", ORG, null)).rejects.toBeInstanceOf(Unauthorized);
    expect(keychain.size).toBe(0);
    expect(await meta.get(db, META_ORG_ID)).toBeNull();
    expect(await meta.get(db, META_PERSON_ID)).toBeNull();
  });

  it("keeps nothing when the token works but nobody can be found behind it", async () => {
    fetchMock.mockImplementation(async () => json({ data: [] }));

    await expect(connect(db, "pat-123", ORG, "typo@example.com")).rejects.toThrow("check the email");
    expect(keychain.size).toBe(0);
    expect(await meta.get(db, META_PERSON_ID)).toBeNull();
  });
});

describe("credentials", () => {
  beforeEach(async () => {
    productiveKnowsTheToken();
    await connect(db, "pat-123", ORG, null);
  });

  it("are the token, the organization and the person", async () => {
    expect(await credentials(db)).toEqual({ token: "pat-123", orgId: ORG, personId: "900" });
  });

  it("are missing once the token is gone from the keychain", async () => {
    keychain.clear();
    await expect(credentials(db)).rejects.toBeInstanceOf(Disconnected);
  });

  it("are missing without an organization or a person", async () => {
    await meta.set(db, META_PERSON_ID, "");
    await expect(credentials(db)).rejects.toBeInstanceOf(Disconnected);

    await meta.set(db, META_PERSON_ID, "900");
    await meta.set(db, META_ORG_ID, "");
    await expect(credentials(db)).rejects.toBeInstanceOf(Disconnected);
  });
});

describe("letting go", () => {
  function booking(): Booking {
    return {
      id: "b1",
      project: "Eastmoor Ember",
      client: "Eastmoor",
      budget: "Ember 2026",
      startDay: addDays(today(clock), 1),
      endDay: addDays(today(clock), 3),
      minutesPerDay: 240,
      note: null,
      url: null,
      draft: false,
    };
  }

  beforeEach(async () => {
    productiveKnowsTheToken();
    await connect(db, "pat-123", ORG, null);
    await productiveBookings.replaceWindow(db, clock, addDays(today(clock), -56), addDays(today(clock), 56), [
      booking(),
    ]);
    await meta.set(db, META_LAST_SYNC, clock.now().toISOString());
    fetchMock.mockClear();
  });

  it("forgets a rejected token, and only the token", async () => {
    keychain.set("google_refresh_token", "1//refresh");
    await forgetToken();

    expect(keychain.has(KEY)).toBe(false);
    expect(keychain.get("google_refresh_token")).toBe("1//refresh");
    expect(await db.select("SELECT id FROM productive_bookings")).toHaveLength(1);
  });

  it("does not fail when the keychain will not let the token be removed", async () => {
    invoke.mockRejectedValue(new Error("keychain locked"));
    await expect(forgetToken()).resolves.toBeUndefined();
  });

  it("disconnects by dropping the token, the bookings, the identity and the sync mark", async () => {
    await disconnect(db);

    expect(keychain.has(KEY)).toBe(false);
    expect(await db.select("SELECT id FROM productive_bookings")).toEqual([]);
    expect(await meta.get(db, META_PERSON_ID)).toBe("");
    expect(await meta.get(db, META_ORG_NAME)).toBe("");
    expect(await meta.get(db, META_LAST_SYNC)).toBe("");
    await expect(credentials(db)).rejects.toBeInstanceOf(Disconnected);
  });

  it("tells Productive nothing about it", async () => {
    await disconnect(db);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("clears the bookings even when the keychain cannot be opened", async () => {
    invoke.mockRejectedValue(new Error("keychain locked"));
    await disconnect(db);
    expect(await db.select("SELECT id FROM productive_bookings")).toEqual([]);
  });
});
