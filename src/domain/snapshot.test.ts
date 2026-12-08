import { describe, expect, it } from "vitest";
import {
  type Snapshot,
  attribution,
  clientById,
  contactById,
  contactsOf,
  emptySnapshot,
  openItems,
  projectById,
  projectOfRepo,
  projectsOf,
  reposOf,
} from "./snapshot";
import type { Client, Contact, Item, Project } from "./types";

const AT = "2026-09-03T07:00:00.000Z";

function client(id: number, name: string): Client {
  return { id, name, notes: null, leading: false, archivedAt: null, createdAt: AT };
}

function project(id: number, clientId: number, name: string): Project {
  return { id, clientId, name, status: "active", createdAt: AT };
}

function contact(id: number, clientId: number, name: string): Contact {
  return { id, clientId, projectId: null, name, role: null, email: null, createdAt: AT };
}

function item(id: number, overrides: Partial<Item> = {}): Item {
  return {
    id,
    clientId: 1,
    projectId: null,
    contactId: null,
    kind: "idea",
    title: `Item ${id}`,
    notes: null,
    deadline: null,
    deadlineTime: null,
    durationMinutes: null,
    ideaSince: "2026-09-03",
    startedOn: null,
    sentOn: null,
    checkinOn: null,
    checkinTime: null,
    lastChasedOn: null,
    chaseCount: 0,
    status: "open",
    outcome: null,
    createdAt: AT,
    updatedAt: AT,
    closedAt: null,
    pullKey: null,
    ...overrides,
  };
}

const EASTMOOR = 1;
const KESTREL = 2;
const EMBER = 10;
const CORPORATE = 11;
const PORTAL = 20;
const SANNE = 100;
const JOHN = 101;
const WENDE = 200;

const snapshot: Snapshot = {
  clients: [client(EASTMOOR, "Eastmoor"), client(KESTREL, "Kestrel")],
  projects: [
    project(EMBER, EASTMOOR, "Ember"),
    project(CORPORATE, EASTMOOR, "Corporate"),
    project(PORTAL, KESTREL, "Portal"),
  ],
  contacts: [
    contact(SANNE, EASTMOOR, "Sanne de Vries"),
    contact(JOHN, EASTMOOR, "John"),
    contact(WENDE, KESTREL, "Wende"),
  ],
  items: [
    item(1),
    item(2, { status: "closed", outcome: "done", closedAt: AT }),
    item(3, { clientId: KESTREL, kind: "waiting", sentOn: "2026-09-01", ideaSince: null }),
    item(4, { status: "closed", outcome: "dropped", closedAt: AT }),
  ],
  repos: [
    { repo: "acme/ember-portal", projectId: EMBER },
    { repo: "Acme/Ember-API", projectId: EMBER },
    { repo: "acme/kestrel", projectId: PORTAL },
    { repo: "acme/orphan", projectId: 999 },
  ],
  pulls: [],
  ideasOfDay: null,
};

describe("the empty snapshot", () => {
  it("holds nothing at all", () => {
    expect(emptySnapshot).toEqual({
      clients: [],
      projects: [],
      contacts: [],
      items: [],
      repos: [],
      pulls: [],
      ideasOfDay: null,
    });
  });

  it("answers every lookup with nothing", () => {
    expect(clientById(emptySnapshot, 1)).toBeUndefined();
    expect(projectById(emptySnapshot, 1)).toBeUndefined();
    expect(contactById(emptySnapshot, 1)).toBeUndefined();
    expect(projectsOf(emptySnapshot, 1)).toEqual([]);
    expect(contactsOf(emptySnapshot, 1)).toEqual([]);
    expect(reposOf(emptySnapshot, 1)).toEqual([]);
    expect(projectOfRepo(emptySnapshot, "acme/ember-portal")).toBeUndefined();
    expect(openItems(emptySnapshot)).toEqual([]);
  });
});

describe("looking things up by id", () => {
  it("finds a client, a project and a contact", () => {
    expect(clientById(snapshot, KESTREL)?.name).toBe("Kestrel");
    expect(projectById(snapshot, CORPORATE)?.name).toBe("Corporate");
    expect(contactById(snapshot, JOHN)?.name).toBe("John");
  });

  it("finds nothing for an id nobody has", () => {
    expect(clientById(snapshot, 999)).toBeUndefined();
    expect(projectById(snapshot, 999)).toBeUndefined();
    expect(contactById(snapshot, 999)).toBeUndefined();
  });

  it("finds nothing when an item has no project or contact", () => {
    expect(projectById(snapshot, null)).toBeUndefined();
    expect(contactById(snapshot, null)).toBeUndefined();
  });

  it("does not mistake one table's id for another's", () => {
    expect(projectById(snapshot, EASTMOOR)).toBeUndefined();
    expect(contactById(snapshot, EMBER)).toBeUndefined();
    expect(clientById(snapshot, SANNE)).toBeUndefined();
  });
});

describe("what belongs to a client", () => {
  it("lists its projects and its contacts in snapshot order, and nobody else's", () => {
    expect(projectsOf(snapshot, EASTMOOR).map((p) => p.id)).toEqual([EMBER, CORPORATE]);
    expect(projectsOf(snapshot, KESTREL).map((p) => p.id)).toEqual([PORTAL]);
    expect(contactsOf(snapshot, EASTMOOR).map((c) => c.id)).toEqual([SANNE, JOHN]);
    expect(contactsOf(snapshot, KESTREL).map((c) => c.id)).toEqual([WENDE]);
  });

  it("lists nothing for a client with neither", () => {
    expect(projectsOf(snapshot, 999)).toEqual([]);
    expect(contactsOf(snapshot, 999)).toEqual([]);
  });
});

describe("repositories", () => {
  it("lists a project's repositories as written", () => {
    expect(reposOf(snapshot, EMBER)).toEqual(["acme/ember-portal", "Acme/Ember-API"]);
    expect(reposOf(snapshot, PORTAL)).toEqual(["acme/kestrel"]);
    expect(reposOf(snapshot, CORPORATE)).toEqual([]);
  });

  it("finds the project a repository answers to, whatever the case on either side", () => {
    expect(projectOfRepo(snapshot, "acme/ember-portal")?.id).toBe(EMBER);
    expect(projectOfRepo(snapshot, "ACME/EMBER-PORTAL")?.id).toBe(EMBER);
    expect(projectOfRepo(snapshot, "acme/ember-api")?.id).toBe(EMBER);
    expect(projectOfRepo(snapshot, "acme/kestrel")?.id).toBe(PORTAL);
  });

  it("finds nothing for a repository no project claims, or one that is only similar", () => {
    expect(projectOfRepo(snapshot, "acme/unknown")).toBeUndefined();
    expect(projectOfRepo(snapshot, "acme/ember")).toBeUndefined();
    expect(projectOfRepo(snapshot, "acme/ember-portal-v2")).toBeUndefined();
    expect(projectOfRepo(snapshot, "")).toBeUndefined();
  });

  it("finds nothing when the link points at a project that is gone", () => {
    expect(projectOfRepo(snapshot, "acme/orphan")).toBeUndefined();
  });
});

describe("open items", () => {
  it("are the ones not closed, in snapshot order, whatever their kind", () => {
    expect(openItems(snapshot).map((i) => i.id)).toEqual([1, 3]);
  });

  it("are none when everything is closed", () => {
    const allClosed = { ...snapshot, items: snapshot.items.filter((i) => i.status === "closed") };
    expect(openItems(allClosed)).toEqual([]);
  });
});

describe("the context line under a row", () => {
  it("names client, project and contact, in that order", () => {
    expect(attribution(snapshot, item(9, { projectId: EMBER, contactId: SANNE }))).toBe(
      "Eastmoor · Ember · Sanne de Vries",
    );
  });

  it("leaves out whatever the item does not have", () => {
    expect(attribution(snapshot, item(9))).toBe("Eastmoor");
    expect(attribution(snapshot, item(9, { projectId: CORPORATE }))).toBe("Eastmoor · Corporate");
    expect(attribution(snapshot, item(9, { contactId: JOHN }))).toBe("Eastmoor · John");
  });

  it("drops the client where the screen already says it", () => {
    const full = item(9, { projectId: EMBER, contactId: SANNE });
    expect(attribution(snapshot, full, { client: false })).toBe("Ember · Sanne de Vries");
    expect(attribution(snapshot, item(9, { contactId: JOHN }), { client: false })).toBe("John");
    expect(attribution(snapshot, item(9), { client: false })).toBe("");
  });

  it("names the client when asked to outright, or when not told either way", () => {
    const full = item(9, { clientId: KESTREL, projectId: PORTAL, contactId: WENDE });
    expect(attribution(snapshot, full, { client: true })).toBe("Kestrel · Portal · Wende");
    expect(attribution(snapshot, full, {})).toBe("Kestrel · Portal · Wende");
    expect(attribution(snapshot, full, { client: undefined })).toBe("Kestrel · Portal · Wende");
  });

  it("puts a dash where the client cannot be found", () => {
    expect(attribution(snapshot, item(9, { clientId: 999, projectId: EMBER }))).toBe("— · Ember");
    expect(attribution(emptySnapshot, item(9))).toBe("—");
  });

  it("skips a project or contact that is no longer there", () => {
    expect(attribution(snapshot, item(9, { projectId: 999, contactId: 998 }))).toBe("Eastmoor");
    expect(attribution(snapshot, item(9, { projectId: 999, contactId: JOHN }))).toBe("Eastmoor · John");
  });
});
