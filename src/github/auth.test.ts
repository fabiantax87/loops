import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlDriver } from "../db/driver";
import { clients, githubPulls, loadSnapshot, meta, projectRepos, projects } from "../db/repo";
import type { Pull } from "../domain/types";
import { ManualClock } from "../lib/clock";
import { createTestDb } from "../test/sqlite";
import { Unauthorized } from "./api";
import {
  Disconnected,
  META_LAST_SYNC,
  META_LOGIN,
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

const KEY = "github_token";
const REPO = "acme/ember-portal";

let db: SqlDriver;
let clock: ManualClock;
let keychain: Map<string, string>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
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

describe("whether GitHub is connected", () => {
  it("is when the keychain holds a token", async () => {
    liveConnections();
    keychain.set(KEY, "ghp_abc");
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
    keychain.set(KEY, "ghp_abc");

    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
    expect(await isConnected()).toBe(false);

    vi.stubGlobal("window", {});
    vi.stubEnv("VITE_LIVE_CONNECTIONS", "1");
    expect(await isConnected()).toBe(false);

    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("connecting", () => {
  it("proves the token, then keeps it in the keychain and the login in the database", async () => {
    fetchMock.mockResolvedValueOnce(json({ login: "fabian" }));
    await connect(db, "  ghp_abc\n");

    expect(fetchMock.mock.calls[0][0]).toBe("https://api.github.com/user");
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer ghp_abc" });
    expect(keychain.get(KEY)).toBe("ghp_abc");
    expect(await meta.get(db, META_LOGIN)).toBe("fabian");
    expect(await db.select("SELECT key FROM app_meta WHERE value LIKE '%ghp_abc%'")).toEqual([]);
  });

  it("keeps nothing when GitHub rejects the token", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "Bad credentials" }, 401));

    await expect(connect(db, "ghp_wrong")).rejects.toBeInstanceOf(Unauthorized);
    expect(keychain.size).toBe(0);
    expect(await meta.get(db, META_LOGIN)).toBeNull();
  });

  it("keeps nothing when GitHub cannot be reached", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));

    await expect(connect(db, "ghp_abc")).rejects.toThrow("offline");
    expect(keychain.size).toBe(0);
    expect(await meta.get(db, META_LOGIN)).toBeNull();
  });

  it("leaves the previous connection in place when a replacement token is rejected", async () => {
    fetchMock.mockResolvedValueOnce(json({ login: "fabian" }));
    await connect(db, "ghp_abc");
    fetchMock.mockResolvedValueOnce(json({ message: "Bad credentials" }, 401));
    await expect(connect(db, "ghp_wrong")).rejects.toBeInstanceOf(Unauthorized);

    expect(await credentials(db)).toEqual({ token: "ghp_abc", login: "fabian" });
  });
});

describe("credentials", () => {
  it("are the token and the login", async () => {
    keychain.set(KEY, "ghp_abc");
    await meta.set(db, META_LOGIN, "fabian");
    expect(await credentials(db)).toEqual({ token: "ghp_abc", login: "fabian" });
  });

  it("are missing without a token in the keychain", async () => {
    await meta.set(db, META_LOGIN, "fabian");
    await expect(credentials(db)).rejects.toBeInstanceOf(Disconnected);
  });

  it("are missing without a login on file", async () => {
    keychain.set(KEY, "ghp_abc");
    await expect(credentials(db)).rejects.toBeInstanceOf(Disconnected);

    await meta.set(db, META_LOGIN, "");
    await expect(credentials(db)).rejects.toBeInstanceOf(Disconnected);
  });
});

describe("letting go", () => {
  let projectId: number;

  function pull(): Pull {
    return {
      key: `${REPO}#482`,
      repo: REPO,
      number: 482,
      title: "Fix date picker overflow",
      url: `https://github.com/${REPO}/pull/482`,
      author: "sanne-dv",
      authored: false,
      assigned: false,
      reviewRequested: true,
      draft: false,
      openedAt: new Date(2026, 8, 10, 9).toISOString(),
      updatedAt: new Date(2026, 8, 10, 9).toISOString(),
    };
  }

  beforeEach(async () => {
    keychain.set(KEY, "ghp_abc");
    await meta.set(db, META_LOGIN, "fabian");
    await meta.set(db, META_LAST_SYNC, clock.now().toISOString());
    const clientId = await clients.create(db, clock, "Eastmoor");
    projectId = await projects.create(db, clock, clientId, "Eastmoor Ember");
    await projectRepos.setFor(db, projectId, [REPO]);
    await githubPulls.replaceAll(db, clock, [pull()], new Map());
  });

  it("forgets a rejected token, and only the token", async () => {
    keychain.set("productive_token", "pat-123");
    await forgetToken();

    expect(keychain.has(KEY)).toBe(false);
    expect(keychain.get("productive_token")).toBe("pat-123");
    expect(await meta.get(db, META_LOGIN)).toBe("fabian");
    expect(await githubPulls.list(db)).toHaveLength(1);
  });

  it("does not fail when the keychain will not let the token be removed", async () => {
    invoke.mockRejectedValue(new Error("keychain locked"));
    await expect(forgetToken()).resolves.toBeUndefined();
  });

  it("disconnects by dropping the token, the cached pull requests, the login and the sync mark", async () => {
    await disconnect(db);

    expect(keychain.has(KEY)).toBe(false);
    expect(await githubPulls.list(db)).toEqual([]);
    expect(await meta.get(db, META_LOGIN)).toBe("");
    expect(await meta.get(db, META_LAST_SYNC)).toBe("");
    await expect(credentials(db)).rejects.toBeInstanceOf(Disconnected);
  });

  it("leaves the todos the pull requests made, open, and each project's repositories", async () => {
    await disconnect(db);

    const snapshot = await loadSnapshot(db);
    expect(snapshot.items.map((i) => [i.pullKey, i.status])).toEqual([[`${REPO}#482`, "open"]]);
    expect(snapshot.repos).toEqual([{ repo: REPO, projectId }]);
  });

  it("tells GitHub nothing about it", async () => {
    await disconnect(db);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("clears the cache even when the keychain cannot be opened", async () => {
    invoke.mockRejectedValue(new Error("keychain locked"));
    await disconnect(db);
    expect(await githubPulls.list(db)).toEqual([]);
  });
});
