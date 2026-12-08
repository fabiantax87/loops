import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualClock } from "../lib/clock";
import { addDays, today } from "../lib/time";
import { Unauthorized, identify, listBookings } from "./api";

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
}));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: fetchMock }));

const API = "https://api.productive.io/api/v2";
const TOKEN = "pat-123";
const ORG = "4711";
const PERSON = "900";

const clock = new ManualClock(new Date(2026, 8, 14, 9));
const from = addDays(today(clock), -56);
const to = addDays(today(clock), 56);
const monday = addDays(today(clock), 7);
const friday = addDays(today(clock), 11);

type Raw = Record<string, unknown>;
type Answer = Raw | number | Error;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** Answers by path; a number is a bare status, an Error a dead network. */
function productive(routes: Record<string, Answer | Answer[]>) {
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(input);
    const path = url.pathname.replace("/api/v2", "");
    const route = routes[path];
    if (route === undefined) throw new Error(`unexpected request ${input}`);
    const page = Number(url.searchParams.get("page[number]") ?? "1");
    const answer = Array.isArray(route) ? route[page - 1] : route;
    if (answer instanceof Error) throw answer;
    return typeof answer === "number" ? json({}, answer) : json(answer);
  });
}

function paths(): string[] {
  return fetchMock.mock.calls.map(([url]) => new URL(url).pathname.replace("/api/v2", ""));
}

function membership(id: string, org: string, person: string): Raw {
  return {
    id,
    type: "organization_memberships",
    relationships: {
      organization: { data: { id: org, type: "organizations" } },
      person: { data: { id: person, type: "people" } },
    },
  };
}

function booking(id: string, attributes: Raw = {}, serviceId: string | null = "50"): Raw {
  return {
    id,
    type: "bookings",
    attributes: { started_on: monday, ended_on: friday, time: 240, ...attributes },
    relationships: {
      service: { data: serviceId ? { id: serviceId, type: "services" } : null },
      person: { data: { id: PERSON, type: "people" } },
    },
  };
}

function service(id: string, name: string, dealId: string | null = "77"): Raw {
  return {
    id,
    type: "services",
    attributes: { name },
    relationships: { deal: { data: dealId ? { id: dealId, type: "deals" } : null } },
  };
}

function deal(id: string, name: string, project: string | null, company: string | null): Raw {
  return {
    data: {
      id,
      type: "deals",
      attributes: { name },
      relationships: {
        project: { data: project ? { id: "p1", type: "projects" } : null },
        company: { data: company ? { id: "c1", type: "companies" } : null },
      },
    },
    included: [
      ...(project ? [{ id: "p1", type: "projects", attributes: { name: project } }] : []),
      ...(company ? [{ id: "c1", type: "companies", attributes: { name: company } }] : []),
      // Same ids under another type must not be mistaken for the project.
      { id: "p1", type: "people", attributes: { name: "Not a project" } },
    ],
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

describe("finding out who the token belongs to", () => {
  it("sends the token and the organization with every call", async () => {
    productive({
      "/organization_memberships": {
        data: [membership("1", ORG, PERSON)],
        included: [{ id: ORG, type: "organizations", attributes: { name: "Eastmoor Studio" } }],
      },
    });
    await identify(TOKEN, ORG, null);

    expect(fetchMock.mock.calls).toEqual([
      [
        `${API}/organization_memberships`,
        {
          headers: {
            "X-Auth-Token": TOKEN,
            "X-Organization-Id": ORG,
            "Content-Type": "application/vnd.api+json",
          },
        },
      ],
    ]);
  });

  it("reads the person and the organization's name from the membership", async () => {
    productive({
      "/organization_memberships": {
        data: [membership("1", "9999", "111"), membership("2", ORG, PERSON)],
        included: [
          { id: "9999", type: "organizations", attributes: { name: "Somewhere Else" } },
          { id: ORG, type: "organizations", attributes: { name: "Eastmoor Studio" } },
        ],
      },
    });

    expect(await identify(TOKEN, ORG, null)).toEqual({ personId: PERSON, orgName: "Eastmoor Studio" });
    expect(paths()).toEqual(["/organization_memberships"]);
  });

  it("takes the only membership there is when none names the organization", async () => {
    productive({
      "/organization_memberships": { data: [membership("1", "9999", PERSON)] },
      [`/organizations/${ORG}`]: { data: { id: ORG, type: "organizations", attributes: { name: "Eastmoor Studio" } } },
    });
    expect(await identify(TOKEN, ORG, null)).toEqual({ personId: PERSON, orgName: "Eastmoor Studio" });
  });

  it("accepts a single membership that is not wrapped in a list", async () => {
    productive({
      "/organization_memberships": { data: membership("1", ORG, PERSON) },
      [`/organizations/${ORG}`]: 404,
    });
    expect((await identify(TOKEN, ORG, null)).personId).toBe(PERSON);
  });

  it("looks the organization's name up when the membership did not include it", async () => {
    productive({
      "/organization_memberships": {
        data: [membership("1", ORG, PERSON)],
        included: [{ id: ORG, type: "organizations", attributes: { name: "   " } }],
      },
      [`/organizations/${ORG}`]: { data: { id: ORG, type: "organizations", attributes: { name: "Eastmoor Studio" } } },
    });

    expect(await identify(TOKEN, ORG, null)).toEqual({ personId: PERSON, orgName: "Eastmoor Studio" });
    expect(paths()).toEqual(["/organization_memberships", `/organizations/${ORG}`]);
  });

  it("goes without a name when the organization cannot be read", async () => {
    productive({
      "/organization_memberships": { data: [membership("1", ORG, PERSON)] },
      [`/organizations/${ORG}`]: 403,
    });
    expect(await identify(TOKEN, ORG, null)).toEqual({ personId: PERSON, orgName: null });
  });

  it("falls back to the email when memberships say nothing", async () => {
    productive({
      "/organization_memberships": { data: [] },
      "/people": { data: [{ id: PERSON, type: "people" }] },
      [`/organizations/${ORG}`]: { data: { id: ORG, type: "organizations", attributes: { name: "Eastmoor Studio" } } },
    });

    expect(await identify(TOKEN, ORG, "me@example.com")).toEqual({
      personId: PERSON,
      orgName: "Eastmoor Studio",
    });
    const people = new URL(fetchMock.mock.calls[1][0]);
    expect(people.pathname).toBe("/api/v2/people");
    expect(people.searchParams.get("filter[email]")).toBe("me@example.com");
  });

  it("falls back to the email when the memberships call fails for any reason but the token", async () => {
    productive({
      "/organization_memberships": 500,
      "/people": { data: [{ id: PERSON, type: "people" }] },
      [`/organizations/${ORG}`]: 500,
    });
    expect(await identify(TOKEN, ORG, "me@example.com")).toEqual({ personId: PERSON, orgName: null });

    productive({
      "/organization_memberships": new Error("offline"),
      "/people": { data: [{ id: PERSON, type: "people" }] },
      [`/organizations/${ORG}`]: new Error("offline"),
    });
    expect(await identify(TOKEN, ORG, "me@example.com")).toEqual({ personId: PERSON, orgName: null });
  });

  it("does not look the email up when the membership already answered", async () => {
    productive({
      "/organization_memberships": {
        data: [membership("1", ORG, PERSON)],
        included: [{ id: ORG, type: "organizations", attributes: { name: "Eastmoor Studio" } }],
      },
    });
    await identify(TOKEN, ORG, "me@example.com");
    expect(paths()).toEqual(["/organization_memberships"]);
  });

  it("says the token was rejected, on 401 and on 403, without trying anything else", async () => {
    for (const status of [401, 403]) {
      fetchMock.mockReset();
      productive({ "/organization_memberships": status });

      const failure = await identify(TOKEN, ORG, "me@example.com").catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(Unauthorized);
      expect((failure as Error).message).toBe(`Productive said ${status}`);
      expect(paths()).toEqual(["/organization_memberships"]);
    }
  });

  it("says the token was rejected when the email lookup is what gets refused", async () => {
    productive({ "/organization_memberships": 500, "/people": 401 });
    await expect(identify(TOKEN, ORG, "me@example.com")).rejects.toBeInstanceOf(Unauthorized);
  });

  it("asks for an email when nothing says who the token is", async () => {
    productive({ "/organization_memberships": { data: [] } });
    await expect(identify(TOKEN, ORG, null)).rejects.toThrow("add your Productive email");
    expect(paths()).toEqual(["/organization_memberships"]);
  });

  it("asks to check the email when Productive knows nobody by it", async () => {
    productive({ "/organization_memberships": { data: [] }, "/people": { data: [] } });
    await expect(identify(TOKEN, ORG, "typo@example.com")).rejects.toThrow("check the email");
  });
});

describe("listing bookings", () => {
  it("asks for the person's bookings in the window, services included", async () => {
    productive({ "/bookings": { data: [] } });
    expect(await listBookings(TOKEN, ORG, PERSON, from, to)).toEqual([]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    const url = new URL(input);
    expect(url.origin + url.pathname).toBe(`${API}/bookings`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      "filter[person_id]": PERSON,
      "filter[after]": from,
      "filter[before]": to,
      include: "service",
      "page[size]": "200",
      "page[number]": "1",
    });
    expect(init?.headers).toEqual({
      "X-Auth-Token": TOKEN,
      "X-Organization-Id": ORG,
      "Content-Type": "application/vnd.api+json",
    });
  });

  it("maps a booking to its days, minutes, project, client and budget", async () => {
    productive({
      "/bookings": {
        data: [booking("b1", { note: "Sprint 12", draft: false })],
        included: [service("50", "Frontend development")],
      },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
    });

    expect(await listBookings(TOKEN, ORG, PERSON, from, to)).toEqual([
      {
        id: "b1",
        project: "Eastmoor Ember",
        client: "Eastmoor",
        budget: "Ember 2026",
        startDay: monday,
        endDay: friday,
        minutesPerDay: 240,
        note: "Sprint 12",
        url: `https://app.productive.io/${ORG}/bookings/b1`,
        draft: false,
      },
    ]);
    const dealRequest = new URL(fetchMock.mock.calls[1][0]);
    expect(dealRequest.pathname).toBe("/api/v2/deals/77");
    expect(dealRequest.searchParams.get("include")).toBe("project,company");
  });

  it("marks a tentative booking as a draft", async () => {
    productive({
      "/bookings": { data: [booking("b1", { draft: true })], included: [service("50", "Frontend")] },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
    });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0].draft).toBe(true);
  });

  it("keeps the day of a date that arrives with a time attached", async () => {
    productive({
      "/bookings": {
        data: [booking("b1", { started_on: `${monday}T00:00:00.000+02:00`, ended_on: `${friday}T00:00:00.000+02:00` })],
        included: [service("50", "Frontend")],
      },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
    });

    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0]).toMatchObject({
      startDay: monday,
      endDay: friday,
    });
  });

  it("treats a booking without an end as a single day", async () => {
    productive({
      "/bookings": { data: [booking("b1", { ended_on: null })], included: [service("50", "Frontend")] },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
    });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0]).toMatchObject({
      startDay: monday,
      endDay: monday,
    });
  });

  it("reads a blank note as no note", async () => {
    productive({
      "/bookings": { data: [booking("b1", { note: "  " })], included: [service("50", "Frontend")] },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
    });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0].note).toBeNull();
  });

  it("leaves out time off, cancelled and rejected bookings, and bookings with no hours or no start", async () => {
    productive({
      "/bookings": {
        data: [
          booking("time-off", {}, null),
          booking("canceled", { canceled: true }),
          booking("rejected", { approval_status: 3 }),
          booking("cancelled-status", { approval_status: 5 }),
          booking("zero", { time: 0 }),
          booking("no-time", { time: null }),
          booking("no-start", { started_on: null }),
          booking("approved", { approval_status: 2, canceled: false }),
        ],
        included: [service("50", "Frontend")],
      },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
    });

    const bookings = await listBookings(TOKEN, ORG, PERSON, from, to);
    expect(bookings.map((b) => b.id)).toEqual(["approved"]);
  });

  it("skips a booking that arrives with no attributes at all", async () => {
    productive({
      "/bookings": {
        data: [
          { id: "bare", type: "bookings", relationships: { service: { data: { id: "50", type: "services" } } } },
          booking("b1"),
        ],
        included: [service("50", "Frontend")],
      },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
    });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to)).map((b) => b.id)).toEqual(["b1"]);
  });

  it("does not take another included resource with the service's id for the service", async () => {
    productive({
      "/bookings": {
        data: [booking("b1")],
        included: [
          {
            id: "50",
            type: "people",
            attributes: { name: "Not a service" },
            relationships: { deal: { data: { id: "99", type: "deals" } } },
          },
        ],
      },
    });

    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0].project).toBe("Project");
    expect(paths()).toEqual(["/bookings"]);
  });

  it("names the project after the budget when the deal has no project", async () => {
    productive({
      "/bookings": { data: [booking("b1")], included: [service("50", "Frontend")] },
      "/deals/77": deal("77", "Support 2026", null, "Eastmoor"),
    });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0]).toMatchObject({
      project: "Support 2026",
      client: "Eastmoor",
      budget: "Support 2026",
    });
  });

  it("goes without a client when the deal has no company", async () => {
    productive({
      "/bookings": { data: [booking("b1")], included: [service("50", "Frontend")] },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", null),
    });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0]).toMatchObject({
      project: "Eastmoor Ember",
      client: null,
    });
  });

  it("falls back to the service's name when the deal cannot be read", async () => {
    productive({
      "/bookings": { data: [booking("b1")], included: [service("50", "Frontend development")] },
      "/deals/77": 500,
    });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0]).toMatchObject({
      project: "Frontend development",
      client: null,
      budget: null,
    });
  });

  it("falls back to the service's name when the service has no deal", async () => {
    productive({
      "/bookings": { data: [booking("b1")], included: [service("50", "Internal", null)] },
    });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0].project).toBe("Internal");
    expect(paths()).toEqual(["/bookings"]);
  });

  it("still lists a booking whose service Productive did not include", async () => {
    productive({ "/bookings": { data: [booking("b1")] } });
    expect((await listBookings(TOKEN, ORG, PERSON, from, to))[0]).toMatchObject({
      id: "b1",
      project: "Project",
      client: null,
      budget: null,
      minutesPerDay: 240,
    });
  });

  it("fetches a deal once however many bookings and services share it", async () => {
    productive({
      "/bookings": {
        data: [booking("b1", {}, "50"), booking("b2", {}, "51"), booking("b3", {}, "60")],
        included: [service("50", "Frontend", "77"), service("51", "Backend", "77"), service("60", "Design", "88")],
      },
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
      "/deals/88": deal("88", "Brand refresh", "Northwind Brand", "Northwind"),
    });

    const bookings = await listBookings(TOKEN, ORG, PERSON, from, to);
    expect(bookings.map((b) => [b.id, b.project, b.client])).toEqual([
      ["b1", "Eastmoor Ember", "Eastmoor"],
      ["b2", "Eastmoor Ember", "Eastmoor"],
      ["b3", "Northwind Brand", "Northwind"],
    ]);
    expect(paths()).toEqual(["/bookings", "/deals/77", "/deals/88"]);
  });

  it("reads every page Productive says there is", async () => {
    productive({
      "/bookings": [
        { data: [booking("b1", {}, "50")], included: [service("50", "Frontend", "77")], meta: { total_pages: 3 } },
        { data: [booking("b2", {}, "60")], included: [service("60", "Design", "88")], meta: { total_pages: 3 } },
        { data: [booking("b3", {}, "50")], meta: { total_pages: 3 } },
      ],
      "/deals/77": deal("77", "Ember 2026", "Eastmoor Ember", "Eastmoor"),
      "/deals/88": deal("88", "Brand refresh", "Northwind Brand", "Northwind"),
    });

    const bookings = await listBookings(TOKEN, ORG, PERSON, from, to);
    expect(bookings.map((b) => [b.id, b.project])).toEqual([
      ["b1", "Eastmoor Ember"],
      ["b2", "Northwind Brand"],
      ["b3", "Eastmoor Ember"],
    ]);
    const pages = fetchMock.mock.calls
      .map(([url]) => new URL(url))
      .filter((u) => u.pathname.endsWith("/bookings"))
      .map((u) => [u.searchParams.get("page[number]"), u.searchParams.get("filter[after]")]);
    expect(pages).toEqual([
      ["1", from],
      ["2", from],
      ["3", from],
    ]);
  });

  it("says the token was rejected, on 401 and on 403", async () => {
    for (const status of [401, 403]) {
      productive({ "/bookings": status });
      await expect(listBookings(TOKEN, ORG, PERSON, from, to)).rejects.toBeInstanceOf(Unauthorized);
    }
  });

  it("says the token was rejected when a deal lookup is what gets refused", async () => {
    productive({
      "/bookings": { data: [booking("b1")], included: [service("50", "Frontend")] },
      "/deals/77": 401,
    });
    await expect(listBookings(TOKEN, ORG, PERSON, from, to)).rejects.toBeInstanceOf(Unauthorized);
  });

  it("fails plainly on any other refusal, so the connection is not mistaken for dead", async () => {
    productive({ "/bookings": 500 });

    const failure = await listBookings(TOKEN, ORG, PERSON, from, to).catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(Unauthorized);
    expect((failure as Error).message).toBe("Productive said 500");
  });

  it("fails when a later page does, rather than returning half the bookings", async () => {
    productive({
      "/bookings": [{ data: [booking("b1")], included: [service("50", "Frontend")], meta: { total_pages: 2 } }, 502],
    });
    await expect(listBookings(TOKEN, ORG, PERSON, from, to)).rejects.toThrow("Productive said 502");
  });

  it("fails when the network does", async () => {
    productive({ "/bookings": new Error("offline") });
    await expect(listBookings(TOKEN, ORG, PERSON, from, to)).rejects.toThrow("offline");
  });

  it("fails on a body that is not JSON", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>maintenance</html>", { status: 200 }));
    await expect(listBookings(TOKEN, ORG, PERSON, from, to)).rejects.toThrow();
  });
});
