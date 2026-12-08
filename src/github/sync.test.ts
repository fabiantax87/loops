import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlDriver } from "../db/driver";
import { clients, githubPulls, loadSnapshot, meta, projectRepos, projects } from "../db/repo";
import { ManualClock } from "../lib/clock";
import { addDays, today } from "../lib/time";
import { createTestDb } from "../test/sqlite";
import { Disconnected, META_LAST_SYNC, META_LOGIN, isConnected } from "./auth";
import { syncPulls } from "./sync";

const { fetchMock, invoke } = vi.hoisted(() => ({
  fetchMock: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
  invoke: vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: fetchMock }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const KEY = "github_token";
const LOGIN = "fabian";
const REPO = "acme/ember-portal";

type Raw = Record<string, unknown>;
type Role = "author" | "assignee" | "review-requested";

let db: SqlDriver;
let clock: ManualClock;
let keychain: Map<string, string>;
/**
 * What GitHub holds: search results per role, and the detail of single pull
 * requests by number. A number in place of either is a status to refuse with.
 */
let github: {
  search: Partial<Record<Role, Raw[] | number>>;
  incomplete: boolean;
  detail: Record<number, Raw | number | Error>;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function item(number: number, extra: Raw = {}): Raw {
  return {
    number,
    title: `Change ${number}`,
    html_url: `https://github.com/${REPO}/pull/${number}`,
    repository_url: `https://api.github.com/repos/${REPO}`,
    created_at: new Date(clock.now().getTime() - 2 * 86_400_000).toISOString(),
    updated_at: clock.now().toISOString(),
    user: { login: "sanne-dv" },
    ...extra,
  };
}

function detailRequests(): string[] {
  return fetchMock.mock.calls.map(([url]) => new URL(url).pathname).filter((p) => p.includes("/pulls/"));
}

async function cachedKeys(): Promise<string[]> {
  return (await githubPulls.list(db)).map((p) => p.key);
}

async function todos() {
  const snapshot = await loadSnapshot(db);
  return snapshot.items.filter((i) => i.pullKey !== null).map((i) => [i.pullKey, i.status, i.outcome]);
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

  keychain = new Map([[KEY, "ghp_abc"]]);
  invoke.mockImplementation(async (command, args) => {
    const key = args?.key as string;
    if (command === "secret_get") return keychain.get(key) ?? null;
    if (command === "secret_set") return void keychain.set(key, args?.value as string);
    if (command === "secret_delete") return void keychain.delete(key);
    throw new Error(`unexpected command ${command}`);
  });

  github = { search: {}, incomplete: false, detail: {} };
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(input);
    if (url.pathname === "/search/issues") {
      const role = / (author|assignee|review-requested):/.exec(url.searchParams.get("q") ?? "")?.[1] as Role;
      const answer = github.search[role] ?? [];
      if (typeof answer === "number") return json({}, answer);
      return json({ incomplete_results: github.incomplete, items: answer });
    }
    const match = /^\/repos\/acme\/ember-portal\/pulls\/(\d+)$/.exec(url.pathname);
    if (match) {
      const answer = github.detail[Number(match[1])];
      if (answer instanceof Error) throw answer;
      if (typeof answer === "number") return json({}, answer);
      if (answer) return json(answer);
    }
    throw new Error(`unexpected request ${input}`);
  });

  db = await createTestDb();
  clock = new ManualClock(new Date(2026, 8, 14, 9));
  await meta.set(db, META_LOGIN, LOGIN);
  const clientId = await clients.create(db, clock, "Eastmoor");
  const projectId = await projects.create(db, clock, clientId, "Eastmoor Ember");
  await projectRepos.setFor(db, projectId, [REPO]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a pull request sync", () => {
  it("caches what GitHub says is yours, with its roles, and notes when", async () => {
    github.search = {
      author: [item(500, { user: { login: LOGIN }, draft: true })],
      "review-requested": [item(482)],
    };
    await syncPulls(db, clock);

    const pulls = await githubPulls.list(db);
    expect(pulls.map((p) => [p.key, p.authored, p.assigned, p.reviewRequested, p.draft]).sort()).toEqual([
      [`${REPO}#482`, false, false, true, false],
      [`${REPO}#500`, true, false, false, true],
    ]);
    expect(await meta.get(db, META_LAST_SYNC)).toBe(clock.now().toISOString());
  });

  it("makes each one a todo due a week after it opened", async () => {
    github.search = { "review-requested": [item(482)] };
    await syncPulls(db, clock);

    const snapshot = await loadSnapshot(db);
    expect(snapshot.items.map((i) => [i.pullKey, i.kind, i.deadline])).toEqual([
      [`${REPO}#482`, "todo", addDays(today(clock), 5)],
    ]);
  });

  it("searches as the stored login with the stored token", async () => {
    await syncPulls(db, clock);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(new URL(url).searchParams.get("q")).toMatch(/:fabian$/);
      expect(init?.headers).toMatchObject({ Authorization: "Bearer ghp_abc" });
    }
  });

  it("does not look up pull requests that are still in the open set", async () => {
    github.search = { "review-requested": [item(482)] };
    await syncPulls(db, clock);
    await syncPulls(db, clock);
    expect(detailRequests()).toEqual([]);
  });

  it("only reads: every request is a GET without a body", async () => {
    github.search = { "review-requested": [item(482)] };
    await syncPulls(db, clock);
    github.search = {};
    github.detail[482] = { state: "closed", merged: true };
    await syncPulls(db, clock);

    expect(detailRequests()).toHaveLength(1);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.method ?? "GET").toBe("GET");
      expect(init?.body).toBeUndefined();
    }
  });
});

describe("a pull request that dropped out of the search", () => {
  beforeEach(async () => {
    github.search = { "review-requested": [item(482), item(483)] };
    await syncPulls(db, clock);
    clock.advance({ minutes: 5 });
    fetchMock.mockClear();
    github.search = { "review-requested": [item(483)] };
  });

  it("is looked up once, and only it", async () => {
    github.detail[482] = { state: "closed", merged: true };
    await syncPulls(db, clock);
    expect(detailRequests()).toEqual(["/repos/acme/ember-portal/pulls/482"]);
  });

  it("leaves the cache and closes its todo as done when it merged", async () => {
    github.detail[482] = { state: "closed", merged: true };
    await syncPulls(db, clock);

    expect(await cachedKeys()).toEqual([`${REPO}#483`]);
    expect(await todos()).toEqual([
      [`${REPO}#482`, "closed", "done"],
      [`${REPO}#483`, "open", null],
    ]);
  });

  it("has its todo dropped when it was closed unmerged", async () => {
    github.detail[482] = { state: "closed", merged: false };
    await syncPulls(db, clock);
    expect((await todos())[0]).toEqual([`${REPO}#482`, "closed", "dropped"]);
  });

  it("has its todo done when the review was given and nothing is asked of you any more", async () => {
    github.detail[482] = { state: "open", user: { login: "sanne-dv" }, requested_reviewers: [] };
    await syncPulls(db, clock);

    expect(await cachedKeys()).toEqual([`${REPO}#483`]);
    expect((await todos())[0]).toEqual([`${REPO}#482`, "closed", "done"]);
  });

  it("has its todo done when the repository is no longer yours to see", async () => {
    github.detail[482] = 404;
    await syncPulls(db, clock);
    expect((await todos())[0]).toEqual([`${REPO}#482`, "closed", "done"]);
  });

  it("stays, todo and all, when GitHub says it is still open and still yours", async () => {
    github.detail[482] = { state: "open", user: { login: "sanne-dv" }, requested_reviewers: [{ login: "Fabian" }] };
    await syncPulls(db, clock);

    expect(await cachedKeys()).toEqual([`${REPO}#482`, `${REPO}#483`]);
    expect(await todos()).toEqual([
      [`${REPO}#482`, "open", null],
      [`${REPO}#483`, "open", null],
    ]);
    expect(await meta.get(db, META_LAST_SYNC)).toBe(clock.now().toISOString());
  });
});

describe("a pull request sync that fails", () => {
  let before: string;

  beforeEach(async () => {
    github.search = { "review-requested": [item(482), item(483)] };
    await syncPulls(db, clock);
    before = clock.now().toISOString();
    clock.advance({ minutes: 5 });
    fetchMock.mockClear();
  });

  async function nothingChanged() {
    expect(await cachedKeys()).toEqual([`${REPO}#482`, `${REPO}#483`]);
    expect(await todos()).toEqual([
      [`${REPO}#482`, "open", null],
      [`${REPO}#483`, "open", null],
    ]);
    expect(await meta.get(db, META_LAST_SYNC)).toBe(before);
  }

  it("writes nothing when a lookup fails halfway, not even what it had already learned", async () => {
    github.search = { author: [item(600, { user: { login: LOGIN } })] };
    github.detail[482] = { state: "closed", merged: true };
    github.detail[483] = 500;

    await expect(syncPulls(db, clock)).rejects.toThrow("GitHub said 500");
    expect(detailRequests()).toHaveLength(2);
    await nothingChanged();
    expect(keychain.get(KEY)).toBe("ghp_abc");
  });

  it("writes nothing when the network drops during a lookup", async () => {
    github.search = {};
    github.detail[482] = new Error("offline");

    await expect(syncPulls(db, clock)).rejects.toThrow("offline");
    await nothingChanged();
  });

  it("closes nothing when the search comes back incomplete", async () => {
    github.search = { "review-requested": [item(483)] };
    github.incomplete = true;

    await expect(syncPulls(db, clock)).rejects.toThrow("GitHub's search came back incomplete");
    expect(detailRequests()).toEqual([]);
    await nothingChanged();
  });

  it("closes nothing on a rate limit, and keeps the token", async () => {
    github.search = { author: 403 };

    const failure = await syncPulls(db, clock).catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(Disconnected);
    expect((failure as Error).message).toBe("GitHub said 403");
    expect(keychain.get(KEY)).toBe("ghp_abc");
    await nothingChanged();
  });

  it("forgets a token the search rejects, and leaves the cache and the todos as they were", async () => {
    github.search = { author: 401 };

    const failure = await syncPulls(db, clock).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Disconnected);
    expect((failure as Error).message).toBe("GitHub rejected the token");
    expect(keychain.has(KEY)).toBe(false);
    expect(await isConnected()).toBe(false);
    await nothingChanged();
  });

  it("forgets a token rejected during a lookup, too", async () => {
    github.search = {};
    github.detail[482] = 401;

    await expect(syncPulls(db, clock)).rejects.toBeInstanceOf(Disconnected);
    expect(keychain.has(KEY)).toBe(false);
    await nothingChanged();
  });

  it("asks nothing of GitHub without a token or a login", async () => {
    keychain.clear();
    await expect(syncPulls(db, clock)).rejects.toBeInstanceOf(Disconnected);

    keychain.set(KEY, "ghp_abc");
    await meta.set(db, META_LOGIN, "");
    await expect(syncPulls(db, clock)).rejects.toBeInstanceOf(Disconnected);

    expect(fetchMock).not.toHaveBeenCalled();
    await nothingChanged();
  });
});
