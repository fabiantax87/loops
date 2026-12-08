import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlDriver } from "../db/driver";
import { googleCalendars, googleEvents, meta } from "../db/repo";
import type { Meeting } from "../domain/calendar";
import { ManualClock } from "../lib/clock";
import { addDays, dayStart, toInstant, today } from "../lib/time";
import { createTestDb } from "../test/sqlite";

const { fetchMock, invoke, oauthStart, oauthOnUrl, oauthCancel, openUrl } = vi.hoisted(() => ({
  fetchMock: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
  invoke: vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>(),
  oauthStart: vi.fn<(config?: unknown) => Promise<number>>(),
  oauthOnUrl: vi.fn<(callback: (url: string) => void) => Promise<() => void>>(),
  oauthCancel: vi.fn<(port: number) => Promise<void>>(),
  openUrl: vi.fn<(url: string) => Promise<void>>(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: fetchMock }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@fabianlars/tauri-plugin-oauth", () => ({
  start: oauthStart,
  onUrl: oauthOnUrl,
  cancel: oauthCancel,
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));

const KEY = "google_refresh_token";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const PORT = 51234;

let db: SqlDriver;
let clock: ManualClock;
let keychain: Map<string, string>;
// The module keeps the access token in memory, so every test gets a fresh copy.
let auth: typeof import("./auth");

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function window(extra: Record<string, unknown> = {}) {
  vi.stubGlobal("window", {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    ...extra,
  });
}

/** The packaged app, or a dev build asked to reach the real services. */
function liveConnections() {
  window({ __TAURI_INTERNALS__: {} });
  vi.stubEnv("VITE_LIVE_CONNECTIONS", "1");
}

async function configureClient() {
  await meta.set(db, auth.META_CLIENT_ID, "client-id.apps.googleusercontent.com");
  await meta.set(db, auth.META_CLIENT_SECRET, "client-secret");
}

function tokenRequests() {
  return fetchMock.mock.calls
    .filter(([url]) => url === TOKEN_URL)
    .map(([, init]) => ({
      method: init?.method,
      headers: init?.headers,
      body: Object.fromEntries(init?.body as URLSearchParams),
    }));
}

beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  invoke.mockReset();
  oauthStart.mockReset();
  oauthOnUrl.mockReset();
  oauthCancel.mockReset();
  openUrl.mockReset();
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
  auth = await import("./auth");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("whether Google is connected", () => {
  it("is when the keychain holds a refresh token", async () => {
    liveConnections();
    keychain.set(KEY, "1//refresh");
    expect(await auth.isConnected()).toBe(true);
    expect(invoke).toHaveBeenCalledWith("secret_get", { key: KEY });
  });

  it("is not when the keychain holds none", async () => {
    liveConnections();
    expect(await auth.isConnected()).toBe(false);
  });

  it("is not when the keychain cannot be read", async () => {
    liveConnections();
    invoke.mockRejectedValue(new Error("keychain locked"));
    expect(await auth.isConnected()).toBe(false);
  });

  it("is never in a dev build, which does not open the keychain to find out", async () => {
    window({ __TAURI_INTERNALS__: {} });
    keychain.set(KEY, "1//refresh");
    expect(await auth.isConnected()).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("is never in a browser tab", async () => {
    window();
    vi.stubEnv("VITE_LIVE_CONNECTIONS", "1");
    keychain.set(KEY, "1//refresh");
    expect(await auth.isConnected()).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("an access token", () => {
  beforeEach(async () => {
    await configureClient();
    keychain.set(KEY, "1//refresh");
  });

  it("is bought with the refresh token and the pasted client", async () => {
    fetchMock.mockResolvedValueOnce(json({ access_token: "ya29.first", expires_in: 3600 }));

    expect(await auth.getAccessToken(db, clock)).toBe("ya29.first");
    expect(tokenRequests()).toEqual([
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: {
          client_id: "client-id.apps.googleusercontent.com",
          client_secret: "client-secret",
          refresh_token: "1//refresh",
          grant_type: "refresh_token",
        },
      },
    ]);
  });

  it("is reused until a minute before it expires, then refreshed", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ access_token: "ya29.first", expires_in: 3600 }))
      .mockResolvedValueOnce(json({ access_token: "ya29.second", expires_in: 3600 }));

    await auth.getAccessToken(db, clock);
    clock.advance({ minutes: 58, ms: 59_999 });
    expect(await auth.getAccessToken(db, clock)).toBe("ya29.first");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    clock.advance({ ms: 1 });
    expect(await auth.getAccessToken(db, clock)).toBe("ya29.second");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("cannot be had without a refresh token, and nothing is asked of Google", async () => {
    keychain.clear();
    await expect(auth.getAccessToken(db, clock)).rejects.toBeInstanceOf(auth.Disconnected);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cannot be had once the client id or secret is gone", async () => {
    await meta.set(db, auth.META_CLIENT_SECRET, "");
    await expect(auth.getAccessToken(db, clock)).rejects.toBeInstanceOf(auth.Disconnected);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ends the connection when Google says the grant is revoked or expired", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400),
    );

    await expect(auth.getAccessToken(db, clock)).rejects.toBeInstanceOf(auth.Disconnected);
    expect(keychain.has(KEY)).toBe(false);
  });

  it("still reports the revoked grant when the keychain entry cannot be removed", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "invalid_grant" }, 400));
    invoke.mockImplementation(async (command) => {
      if (command === "secret_get") return "1//refresh";
      throw new Error("keychain locked");
    });
    await expect(auth.getAccessToken(db, clock)).rejects.toBeInstanceOf(auth.Disconnected);
  });

  it("treats a refusal whose body cannot be read as an ordinary failure", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      text: () => Promise.reject(new Error("connection reset")),
    } as unknown as Response);

    const failure = await auth.getAccessToken(db, clock).catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(auth.Disconnected);
    expect((failure as Error).message).toBe("token refresh failed (502)");
    expect(keychain.get(KEY)).toBe("1//refresh");
  });

  it("keeps the connection through any other refusal", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "internal_failure" }, 500));

    const failure = await auth.getAccessToken(db, clock).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(auth.Disconnected);
    expect((failure as Error).message).toBe("token refresh failed (500)");
    expect(keychain.get(KEY)).toBe("1//refresh");
  });

  it("keeps the connection when the network is down", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));

    const failure = await auth.getAccessToken(db, clock).catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(auth.Disconnected);
    expect((failure as Error).message).toBe("offline");
    expect(keychain.get(KEY)).toBe("1//refresh");
  });

  it("is asked for again after a refresh that failed", async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({ access_token: "ya29.first", expires_in: 3600 }));

    await expect(auth.getAccessToken(db, clock)).rejects.toThrow("token refresh failed (503)");
    expect(await auth.getAccessToken(db, clock)).toBe("ya29.first");
  });
});

describe("signing in", () => {
  /** Plays Google: the browser opens, and the redirect knocks on the loopback port. */
  function googleRedirects(params: (consent: URL) => Record<string, string>) {
    let knock: (url: string) => void = () => undefined;
    oauthOnUrl.mockImplementation(async (callback) => {
      knock = callback;
      return () => undefined;
    });
    openUrl.mockImplementation(async (url) => {
      const query = new URLSearchParams(params(new URL(url)));
      knock(`http://127.0.0.1:${PORT}/?${query}`);
    });
  }

  function consent(): URL {
    return new URL(openUrl.mock.calls[0][0]);
  }

  beforeEach(async () => {
    liveConnections();
    await configureClient();
    oauthStart.mockResolvedValue(PORT);
    oauthCancel.mockResolvedValue(undefined);
  });

  it("opens the consent screen for read-only calendar access, offline, back to the loopback port", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")!, code: "4/auth-code" }));
    fetchMock.mockResolvedValueOnce(
      json({ access_token: "ya29.first", expires_in: 3600, refresh_token: "1//fresh" }),
    );
    await auth.connect(db, clock);

    const url = consent();
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "client-id.apps.googleusercontent.com",
      redirect_uri: `http://127.0.0.1:${PORT}`,
      response_type: "code",
      scope: "https://www.googleapis.com/auth/calendar.readonly",
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent",
    });
    expect(url.searchParams.get("state")).toBeTruthy();
  });

  it("trades the code for tokens, proving with the verifier that the request was its own", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")!, code: "4/auth-code" }));
    fetchMock.mockResolvedValueOnce(
      json({ access_token: "ya29.first", expires_in: 3600, refresh_token: "1//fresh" }),
    );
    await auth.connect(db, clock);

    const [exchange] = tokenRequests();
    expect(exchange.method).toBe("POST");
    expect(exchange.body).toMatchObject({
      client_id: "client-id.apps.googleusercontent.com",
      client_secret: "client-secret",
      code: "4/auth-code",
      grant_type: "authorization_code",
      redirect_uri: `http://127.0.0.1:${PORT}`,
    });
    const challenge = createHash("sha256").update(exchange.body.code_verifier).digest("base64url");
    expect(consent().searchParams.get("code_challenge")).toBe(challenge);
  });

  it("keeps the refresh token in the keychain and the access token in hand", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")!, code: "4/auth-code" }));
    fetchMock.mockResolvedValueOnce(
      json({ access_token: "ya29.first", expires_in: 3600, refresh_token: "1//fresh" }),
    );
    await auth.connect(db, clock);

    expect(keychain.get(KEY)).toBe("1//fresh");
    expect(await auth.isConnected()).toBe(true);
    expect(await auth.getAccessToken(db, clock)).toBe("ya29.first");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(oauthCancel).toHaveBeenCalledWith(PORT);
  });

  it("uses a new state and a new verifier for every attempt", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")!, code: "4/auth-code" }));
    fetchMock.mockImplementation(async () =>
      json({ access_token: "ya29.first", expires_in: 3600, refresh_token: "1//fresh" }),
    );
    await auth.connect(db, clock);
    await auth.connect(db, clock);

    const [first, second] = openUrl.mock.calls.map(([url]) => new URL(url).searchParams);
    expect(first.get("state")).not.toBe(second.get("state"));
    expect(first.get("code_challenge")).not.toBe(second.get("code_challenge"));
  });

  it("does not start without a client id and secret on file", async () => {
    await meta.set(db, auth.META_CLIENT_ID, "");
    await expect(auth.connect(db, clock)).rejects.toThrow("no Google client configured");
    expect(oauthStart).not.toHaveBeenCalled();
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("refuses a redirect that carries somebody else's state", async () => {
    googleRedirects(() => ({ state: "forged", code: "4/auth-code" }));

    await expect(auth.connect(db, clock)).rejects.toThrow("state mismatch");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(keychain.has(KEY)).toBe(false);
    expect(oauthCancel).toHaveBeenCalledWith(PORT);
  });

  it("reports what Google said when consent was refused", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")!, error: "access_denied" }));

    await expect(auth.connect(db, clock)).rejects.toThrow("Google said: access_denied");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(oauthCancel).toHaveBeenCalledWith(PORT);
  });

  it("refuses a redirect without a code", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")! }));
    await expect(auth.connect(db, clock)).rejects.toThrow("no authorization code in the redirect");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps nothing when the exchange is refused", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")!, code: "4/auth-code" }));
    fetchMock.mockResolvedValueOnce(json({ error: "invalid_client" }, 401));

    await expect(auth.connect(db, clock)).rejects.toThrow("token exchange failed (401)");
    expect(keychain.has(KEY)).toBe(false);
    expect(oauthCancel).toHaveBeenCalledWith(PORT);
  });

  it("keeps nothing when Google sends an access token but no refresh token", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")!, code: "4/auth-code" }));
    fetchMock.mockResolvedValueOnce(json({ access_token: "ya29.first", expires_in: 3600 }));

    await expect(auth.connect(db, clock)).rejects.toThrow("Google sent no refresh token");
    expect(keychain.has(KEY)).toBe(false);
    await expect(auth.getAccessToken(db, clock)).rejects.toBeInstanceOf(auth.Disconnected);
  });

  it("gives up after five minutes without a redirect and closes the listener", async () => {
    vi.useFakeTimers();
    oauthOnUrl.mockResolvedValue(() => undefined);
    const opened = new Promise<void>((resolve) => {
      openUrl.mockImplementation(async () => resolve());
    });

    const attempt = auth.connect(db, clock);
    const outcome = expect(attempt).rejects.toThrow("sign-in timed out");
    await opened;
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 - 1);
    expect(oauthCancel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await outcome;

    expect(oauthCancel).toHaveBeenCalledWith(PORT);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still succeeds when the listener will not close", async () => {
    googleRedirects((url) => ({ state: url.searchParams.get("state")!, code: "4/auth-code" }));
    fetchMock.mockResolvedValueOnce(
      json({ access_token: "ya29.first", expires_in: 3600, refresh_token: "1//fresh" }),
    );
    oauthCancel.mockRejectedValue(new Error("already closed"));

    await expect(auth.connect(db, clock)).resolves.toBeUndefined();
    expect(keychain.get(KEY)).toBe("1//fresh");
  });
});

describe("disconnecting", () => {
  const timeMin = () => toInstant(dayStart(addDays(today(clock), -56)));
  const timeMax = () => toInstant(dayStart(addDays(today(clock), 56)));

  function meeting(): Meeting {
    return {
      id: "evt-1",
      calendarId: "me@example.com",
      title: "Ember weekly",
      allDay: false,
      start: new Date(2026, 8, 15, 10).toISOString(),
      end: new Date(2026, 8, 15, 11).toISOString(),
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

  beforeEach(async () => {
    await configureClient();
    keychain.set(KEY, "1//refresh/with+odd&chars");
    await googleCalendars.upsert(db, "me@example.com", "Work");
    await googleEvents.replaceWindow(db, clock, "me@example.com", timeMin(), timeMax(), [meeting()]);
    await meta.set(db, auth.META_EMAIL, "me@example.com");
    await meta.set(db, auth.META_LAST_SYNC, clock.now().toISOString());
    fetchMock.mockImplementation(async () => json({}));
  });

  it("revokes the grant at Google", async () => {
    await auth.disconnect(db);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    const revoke = new URL(url);
    expect(revoke.origin + revoke.pathname).toBe("https://oauth2.googleapis.com/revoke");
    expect(revoke.searchParams.get("token")).toBe("1//refresh/with+odd&chars");
    expect(init?.method).toBe("POST");
  });

  it("takes the keychain entry, the cached events and calendars, and the account with it", async () => {
    await auth.disconnect(db);

    expect(keychain.has(KEY)).toBe(false);
    expect(await googleCalendars.list(db)).toEqual([]);
    expect(await db.select("SELECT id FROM google_events")).toEqual([]);
    expect(await meta.get(db, auth.META_EMAIL)).toBe("");
    expect(await meta.get(db, auth.META_LAST_SYNC)).toBe("");
  });

  it("keeps the pasted client, so connecting again needs no pasting", async () => {
    await auth.disconnect(db);
    expect(await meta.get(db, auth.META_CLIENT_ID)).toBe("client-id.apps.googleusercontent.com");
    expect(await meta.get(db, auth.META_CLIENT_SECRET)).toBe("client-secret");
  });

  it("forgets the access token it was holding", async () => {
    fetchMock.mockResolvedValueOnce(json({ access_token: "ya29.first", expires_in: 3600 }));
    await auth.getAccessToken(db, clock);

    await auth.disconnect(db);
    await expect(auth.getAccessToken(db, clock)).rejects.toBeInstanceOf(auth.Disconnected);
  });

  it("lets go locally even when Google cannot be reached to revoke", async () => {
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new Error("offline"));

    await auth.disconnect(db);
    expect(keychain.has(KEY)).toBe(false);
    expect(await db.select("SELECT id FROM google_events")).toEqual([]);
  });

  it("asks nothing of Google when there was no grant to revoke", async () => {
    keychain.clear();
    await auth.disconnect(db);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await googleCalendars.list(db)).toEqual([]);
  });

  it("clears the cache even when the keychain cannot be opened", async () => {
    invoke.mockRejectedValue(new Error("keychain locked"));
    await auth.disconnect(db);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await db.select("SELECT id FROM google_events")).toEqual([]);
    expect(await meta.get(db, auth.META_EMAIL)).toBe("");
  });
});
