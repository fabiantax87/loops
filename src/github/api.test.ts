import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Pull } from "../domain/types";
import { ManualClock } from "../lib/clock";
import { Unauthorized, identify, listOpenPulls, pullFate } from "./api";

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: fetchMock }));

const TOKEN = "ghp_abc";
const LOGIN = "fabian";
const HEADERS = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

const clock = new ManualClock(new Date(2026, 8, 14, 9));
const opened = new Date(clock.now().getTime() - 4 * 86_400_000);
const updated = new Date(clock.now().getTime() - 3_600_000);

type Raw = Record<string, unknown>;
type Role = "author" | "assignee" | "review-requested";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function item(repo: string, number: number, extra: Raw = {}): Raw {
  return {
    number,
    title: `Change ${number}`,
    html_url: `https://github.com/${repo}/pull/${number}`,
    repository_url: `https://api.github.com/repos/${repo}`,
    // GitHub sends whole seconds, no milliseconds.
    created_at: opened.toISOString().replace(".000Z", "Z"),
    updated_at: updated.toISOString().replace(".000Z", "Z"),
    user: { login: "sanne-dv" },
    ...extra,
  };
}

function roleOf(url: URL): Role {
  const q = url.searchParams.get("q") ?? "";
  const match = / (author|assignee|review-requested):/.exec(q);
  if (!match) throw new Error(`no role in query: ${q}`);
  return match[1] as Role;
}

/** Answers the three searches from a table of results per role. */
function searchReturns(results: Partial<Record<Role, Raw[]>>) {
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(input);
    if (url.pathname !== "/search/issues") throw new Error(`unexpected request ${input}`);
    const all = results[roleOf(url)] ?? [];
    const size = Number(url.searchParams.get("per_page"));
    const page = Number(url.searchParams.get("page"));
    return json({ incomplete_results: false, items: all.slice((page - 1) * size, page * size) });
  });
}

function cachedPull(): Pull {
  return {
    key: "acme/ember-portal#482",
    repo: "acme/ember-portal",
    number: 482,
    title: "Fix date picker overflow",
    url: "https://github.com/acme/ember-portal/pull/482",
    author: "sanne-dv",
    authored: false,
    assigned: false,
    reviewRequested: true,
    draft: false,
    openedAt: opened.toISOString(),
    updatedAt: updated.toISOString(),
  };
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

describe("finding out whose token it is", () => {
  it("asks GitHub for the user behind the token", async () => {
    fetchMock.mockResolvedValueOnce(json({ login: "fabian", id: 1 }));

    expect(await identify(TOKEN)).toBe("fabian");
    expect(fetchMock.mock.calls).toEqual([["https://api.github.com/user", { headers: HEADERS }]]);
  });

  it("says the token was rejected on 401", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "Bad credentials" }, 401));
    await expect(identify(TOKEN)).rejects.toBeInstanceOf(Unauthorized);
  });

  it("does not mistake a rate limit for a bad token", async () => {
    fetchMock.mockResolvedValueOnce(json({ message: "API rate limit exceeded" }, 403));

    const failure = await identify(TOKEN).catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(Unauthorized);
    expect((failure as Error).message).toBe("GitHub said 403");
  });

  it("fails when the answer names nobody", async () => {
    fetchMock.mockResolvedValueOnce(json({}));
    await expect(identify(TOKEN)).rejects.toThrow("GitHub didn't say who the token belongs to");
  });

  it("fails when the network does", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(identify(TOKEN)).rejects.toThrow("offline");
  });
});

describe("listing open pull requests", () => {
  it("searches once per way a pull request can be yours", async () => {
    searchReturns({});
    expect(await listOpenPulls(TOKEN, LOGIN)).toEqual([]);

    const urls = fetchMock.mock.calls.map(([url]) => new URL(url));
    expect(urls.map((u) => u.origin + u.pathname)).toEqual(Array(3).fill("https://api.github.com/search/issues"));
    expect(urls.map((u) => Object.fromEntries(u.searchParams))).toEqual([
      { q: "is:pr is:open archived:false author:fabian", per_page: "100", page: "1" },
      { q: "is:pr is:open archived:false assignee:fabian", per_page: "100", page: "1" },
      { q: "is:pr is:open archived:false review-requested:fabian", per_page: "100", page: "1" },
    ]);
    for (const [, init] of fetchMock.mock.calls) expect(init).toEqual({ headers: HEADERS });
  });

  it("maps a pull request you were asked to review", async () => {
    searchReturns({ "review-requested": [item("acme/ember-portal", 482, { title: "Fix date picker overflow" })] });

    expect(await listOpenPulls(TOKEN, LOGIN)).toEqual([
      {
        key: "acme/ember-portal#482",
        repo: "acme/ember-portal",
        number: 482,
        title: "Fix date picker overflow",
        url: "https://github.com/acme/ember-portal/pull/482",
        author: "sanne-dv",
        authored: false,
        assigned: false,
        reviewRequested: true,
        draft: false,
        openedAt: opened.toISOString(),
        updatedAt: updated.toISOString(),
      },
    ]);
  });

  it("marks your own and the ones assigned to you", async () => {
    searchReturns({
      author: [item("acme/ember-portal", 500, { user: { login: LOGIN } })],
      assignee: [item("acme/ember-api", 31)],
    });

    const pulls = await listOpenPulls(TOKEN, LOGIN);
    expect(pulls.map((p) => [p.key, p.authored, p.assigned, p.reviewRequested])).toEqual([
      ["acme/ember-portal#500", true, false, false],
      ["acme/ember-api#31", false, true, false],
    ]);
  });

  it("lists a pull request once, with every role it has", async () => {
    const mine = item("acme/ember-portal", 500, { user: { login: LOGIN } });
    searchReturns({ author: [mine], assignee: [mine], "review-requested": [mine] });

    const pulls = await listOpenPulls(TOKEN, LOGIN);
    expect(pulls).toHaveLength(1);
    expect(pulls[0]).toMatchObject({ authored: true, assigned: true, reviewRequested: true });
  });

  it("tells the same number in two repositories apart", async () => {
    searchReturns({
      author: [item("acme/ember-portal", 7)],
      "review-requested": [item("acme/ember-api", 7)],
    });
    const pulls = await listOpenPulls(TOKEN, LOGIN);
    expect(pulls.map((p) => p.key)).toEqual(["acme/ember-portal#7", "acme/ember-api#7"]);
  });

  it("carries the draft flag, and takes a missing one as not a draft", async () => {
    searchReturns({
      author: [
        item("acme/ember-portal", 1, { draft: true }),
        item("acme/ember-portal", 2, { draft: false }),
        item("acme/ember-portal", 3),
      ],
    });
    expect((await listOpenPulls(TOKEN, LOGIN)).map((p) => p.draft)).toEqual([true, false, false]);
  });

  it("has no author for a pull request whose account is gone", async () => {
    searchReturns({ assignee: [item("acme/ember-portal", 1, { user: null })] });
    expect((await listOpenPulls(TOKEN, LOGIN))[0].author).toBeNull();
  });

  it("turns an offset timestamp into a UTC instant", async () => {
    searchReturns({
      author: [
        item("acme/ember-portal", 1, {
          created_at: "2026-09-10T23:30:00-07:00",
          updated_at: "2026-09-11T01:00:00+02:00",
        }),
      ],
    });
    expect((await listOpenPulls(TOKEN, LOGIN))[0]).toMatchObject({
      openedAt: "2026-09-11T06:30:00.000Z",
      updatedAt: "2026-09-10T23:00:00.000Z",
    });
  });

  it("asks for the next page while pages come back full", async () => {
    const many = Array.from({ length: 230 }, (_, i) => item("acme/ember-portal", i + 1));
    searchReturns({ author: many });

    expect(await listOpenPulls(TOKEN, LOGIN)).toHaveLength(230);
    const authorPages = fetchMock.mock.calls
      .map(([url]) => new URL(url))
      .filter((u) => roleOf(u) === "author")
      .map((u) => u.searchParams.get("page"));
    expect(authorPages).toEqual(["1", "2", "3"]);
  });

  it("stops after five pages per role", async () => {
    const tooMany = Array.from({ length: 700 }, (_, i) => item("acme/ember-portal", i + 1));
    searchReturns({ "review-requested": tooMany });

    expect(await listOpenPulls(TOKEN, LOGIN)).toHaveLength(500);
    expect(fetchMock).toHaveBeenCalledTimes(1 + 1 + 5);
  });

  it("reads an answer without items as nothing found", async () => {
    fetchMock.mockImplementation(async () => json({}));
    expect(await listOpenPulls(TOKEN, LOGIN)).toEqual([]);
  });

  it("refuses an incomplete search rather than treat the missing ones as gone", async () => {
    fetchMock.mockImplementation(async () =>
      json({ incomplete_results: true, items: [item("acme/ember-portal", 1)] }),
    );
    await expect(listOpenPulls(TOKEN, LOGIN)).rejects.toThrow("GitHub's search came back incomplete");
  });

  it("says the token was rejected on 401, whichever search it happens on", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ items: [] }))
      .mockResolvedValueOnce(json({ message: "Bad credentials" }, 401));
    await expect(listOpenPulls(TOKEN, LOGIN)).rejects.toBeInstanceOf(Unauthorized);
  });

  it("fails plainly on a rate limit or a server error", async () => {
    for (const status of [403, 422, 503]) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(json({ message: "no" }, status));

      const failure = await listOpenPulls(TOKEN, LOGIN).catch((e: unknown) => e);
      expect(failure).not.toBeInstanceOf(Unauthorized);
      expect((failure as Error).message).toBe(`GitHub said ${status}`);
    }
  });

  it("fails when a later search does, rather than returning a partial list", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ items: [item("acme/ember-portal", 1)] }))
      .mockResolvedValueOnce(json({ items: [] }))
      .mockRejectedValueOnce(new Error("offline"));
    await expect(listOpenPulls(TOKEN, LOGIN)).rejects.toThrow("offline");
  });
});

describe("what became of a pull request that left the open set", () => {
  async function fateOf(detail: Raw, status = 200) {
    fetchMock.mockResolvedValueOnce(json(detail, status));
    return pullFate(TOKEN, LOGIN, cachedPull());
  }

  it("looks the pull request up by repository and number", async () => {
    await fateOf({ state: "closed", merged: true });
    expect(fetchMock.mock.calls).toEqual([
      ["https://api.github.com/repos/acme/ember-portal/pulls/482", { headers: HEADERS }],
    ]);
  });

  it("is merged when it landed, though GitHub also calls that closed", async () => {
    expect(await fateOf({ state: "closed", merged: true })).toBe("merged");
  });

  it("is closed when it was closed without merging", async () => {
    expect(await fateOf({ state: "closed", merged: false })).toBe("closed");
  });

  it("is released when it is still open but no longer asks anything of you", async () => {
    expect(
      await fateOf({
        state: "open",
        merged: false,
        user: { login: "sanne-dv" },
        assignees: [{ login: "someone-else" }],
        requested_reviewers: [],
      }),
    ).toBe("released");
  });

  it("is released when open with no people listed at all", async () => {
    expect(await fateOf({ state: "open", user: null, assignees: null, requested_reviewers: null })).toBe(
      "released",
    );
  });

  it("is still yours when you wrote it, whatever case GitHub spells the login in", async () => {
    expect(await fateOf({ state: "open", user: { login: "Fabian" } })).toBe("mine");
  });

  it("is still yours when you are among the assignees", async () => {
    expect(
      await fateOf({
        state: "open",
        user: { login: "sanne-dv" },
        assignees: [{ login: "someone-else" }, { login: LOGIN }],
      }),
    ).toBe("mine");
  });

  it("is still yours when your review is still requested", async () => {
    expect(
      await fateOf({
        state: "open",
        user: { login: "sanne-dv" },
        assignees: [],
        requested_reviewers: [{ login: LOGIN }],
      }),
    ).toBe("mine");
  });

  it("is released when the repository is gone or no longer yours to see", async () => {
    expect(await fateOf({ message: "Not Found" }, 404)).toBe("released");
    expect(await fateOf({ message: "Gone" }, 410)).toBe("released");
  });

  it("is not guessed at when GitHub fails to answer", async () => {
    await expect(fateOf({ message: "rate limited" }, 403)).rejects.toThrow("GitHub said 403");
    await expect(fateOf({}, 500)).rejects.toThrow("GitHub said 500");

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await expect(pullFate(TOKEN, LOGIN, cachedPull())).rejects.toThrow("offline");
  });

  it("says the token was rejected on 401", async () => {
    await expect(fateOf({ message: "Bad credentials" }, 401)).rejects.toBeInstanceOf(Unauthorized);
  });
});
