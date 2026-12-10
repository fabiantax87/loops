import { beforeEach, describe, expect, it } from "vitest";
import type { Booking } from "../domain/capacity";
import type { Meeting } from "../domain/calendar";
import { emptySnapshot } from "../domain/snapshot";
import type { Item, Pull } from "../domain/types";
import { ManualClock } from "../lib/clock";
import { addDays, today } from "../lib/time";
import { createTestDb } from "../test/sqlite";
import type { SqlDriver } from "./driver";
import {
  type NewItem,
  clients,
  contacts,
  githubPulls,
  googleCalendars,
  googleEvents,
  items,
  loadSnapshot,
  meta,
  productiveBookings,
  projectRepos,
  projects,
} from "./repo";

let db: SqlDriver;
let clock: ManualClock;
let eastmoor: number;

/** Thursday 3 September 2026, 09:00 local. */
const START = new Date(2026, 8, 3, 9, 0);

beforeEach(async () => {
  db = await createTestDb();
  clock = new ManualClock(START);
  eastmoor = await clients.create(db, clock, "Eastmoor");
});

async function item(id: number): Promise<Item> {
  return (await loadSnapshot(db)).items.find((i) => i.id === id)!;
}

function add(kind: NewItem["kind"], extra: Partial<NewItem> = {}): Promise<number> {
  return items.create(db, clock, {
    clientId: eastmoor,
    kind,
    title: "Send the agreement",
    ...(kind === "todo" ? { deadline: addDays(today(clock), 2) } : {}),
    ...extra,
  });
}

async function count(table: string): Promise<number> {
  const rows = await db.select<{ n: number }>(`SELECT count(*) AS n FROM ${table}`);
  return rows[0].n;
}

describe("clients", () => {
  it("is created with a trimmed name, its notes, and the clock's instant", async () => {
    const id = await clients.create(db, clock, "  Kestrel  ", "Invoices go to finance");
    const made = (await loadSnapshot(db)).clients.find((c) => c.id === id);
    expect(made).toEqual({
      id,
      name: "Kestrel",
      notes: "Invoices go to finance",
      leading: false,
      archivedAt: null,
      createdAt: START.toISOString(),
    });
  });

  it("has no notes unless some were given", async () => {
    const made = (await loadSnapshot(db)).clients.find((c) => c.id === eastmoor);
    expect(made?.notes).toBeNull();
  });

  it("refuses a name another client already has, whatever the case or padding", async () => {
    await expect(clients.create(db, clock, " eastmoor ")).rejects.toThrow();
    expect(await count("clients")).toBe(1);
  });

  it("is renamed with the name trimmed", async () => {
    await clients.rename(db, eastmoor, "  Eastmoor Group ");
    expect((await loadSnapshot(db)).clients[0].name).toBe("Eastmoor Group");
  });

  it("cannot be renamed onto another client's name", async () => {
    await clients.create(db, clock, "Kestrel");
    await expect(clients.rename(db, eastmoor, "KESTREL")).rejects.toThrow();
    expect((await loadSnapshot(db)).clients.map((c) => c.name)).toEqual(["Eastmoor", "Kestrel"]);
  });

  it("is marked as one you lead, and unmarked again", async () => {
    const kestrel = await clients.create(db, clock, "Kestrel");
    await clients.setLeading(db, eastmoor, true);
    const leading = async () =>
      Object.fromEntries((await loadSnapshot(db)).clients.map((c) => [c.id, c.leading]));
    expect(await leading()).toEqual({ [eastmoor]: true, [kestrel]: false });

    await clients.setLeading(db, eastmoor, false);
    expect(await leading()).toEqual({ [eastmoor]: false, [kestrel]: false });
  });

  it("is archived at the clock's instant and keeps everything it had", async () => {
    const project = await projects.create(db, clock, eastmoor, "Ember");
    const todo = await add("todo", { projectId: project });
    clock.advance({ days: 3, hours: 2 });

    await clients.archive(db, clock, eastmoor);

    const shot = await loadSnapshot(db);
    expect(shot.clients[0].archivedAt).toBe(clock.now().toISOString());
    expect(shot.projects.map((p) => p.id)).toEqual([project]);
    expect(shot.items.map((i) => [i.id, i.status])).toEqual([[todo, "open"]]);
  });

  it("archiving one client leaves the others alone", async () => {
    const kestrel = await clients.create(db, clock, "Kestrel");
    await clients.archive(db, clock, kestrel);
    const shot = await loadSnapshot(db);
    expect(shot.clients.find((c) => c.id === eastmoor)?.archivedAt).toBeNull();
  });
});

describe("the new-client sheet", () => {
  it("writes the client, its projects and its contacts in one go", async () => {
    const id = await clients.createFull(db, clock, {
      name: " Kestrel ",
      projects: ["Webshop", " Portal "],
      contacts: [
        { name: " Sanne de Vries ", role: " lead ", projectName: "Webshop" },
        { name: "John" },
      ],
    });

    const shot = await loadSnapshot(db);
    expect(shot.clients.find((c) => c.id === id)?.name).toBe("Kestrel");
    const made = shot.projects.filter((p) => p.clientId === id);
    expect(made.map((p) => p.name)).toEqual(["Portal", "Webshop"]);
    const webshop = made.find((p) => p.name === "Webshop")!.id;
    expect(
      shot.contacts
        .filter((c) => c.clientId === id)
        .map((c) => [c.name, c.role, c.projectId]),
    ).toEqual([
      ["John", null, null],
      ["Sanne de Vries", "lead", webshop],
    ]);
  });

  it("finds a contact's project by name, whatever the case or padding", async () => {
    const id = await clients.createFull(db, clock, {
      name: "Kestrel",
      projects: ["Webshop"],
      contacts: [{ name: "Sanne", projectName: "  webSHOP " }],
    });
    const shot = await loadSnapshot(db);
    const webshop = shot.projects.find((p) => p.clientId === id)!.id;
    expect(shot.contacts[0].projectId).toBe(webshop);
  });

  it("leaves a contact without a project when the one named was never added", async () => {
    await clients.createFull(db, clock, {
      name: "Kestrel",
      projects: ["Webshop"],
      contacts: [
        { name: "Sanne", projectName: "Portal", role: null },
        { name: "John", projectName: null },
      ],
    });
    expect((await loadSnapshot(db)).contacts.map((c) => [c.name, c.projectId, c.role])).toEqual([
      ["John", null, null],
      ["Sanne", null, null],
    ]);
  });

  it("skips rows left blank", async () => {
    const id = await clients.createFull(db, clock, {
      name: "Kestrel",
      projects: ["", "   ", "Webshop"],
      contacts: [{ name: "   " }, { name: "John" }],
    });
    const shot = await loadSnapshot(db);
    expect(shot.projects.filter((p) => p.clientId === id).map((p) => p.name)).toEqual(["Webshop"]);
    expect(shot.contacts.map((c) => c.name)).toEqual(["John"]);
  });

  it("needs nothing but a name", async () => {
    const id = await clients.createFull(db, clock, { name: "Kestrel", projects: [], contacts: [] });
    const shot = await loadSnapshot(db);
    expect(shot.clients.map((c) => c.id)).toContain(id);
    expect(shot.projects).toEqual([]);
    expect(shot.contacts).toEqual([]);
  });

  it("does not leave half a client behind when a name was typed twice", async () => {
    const before = await count("clients");
    const outcome = await clients
      .createFull(db, clock, {
        name: "Kestrel",
        projects: ["Webshop", "Portal"],
        contacts: [{ name: "John" }, { name: "john" }, { name: "Sanne" }],
      })
      .then(
        () => "saved",
        () => "refused",
      );

    const shot = await loadSnapshot(db);
    if (outcome === "refused") {
      expect(shot.clients).toHaveLength(before);
      expect(shot.projects).toEqual([]);
      expect(shot.contacts).toEqual([]);
    } else {
      expect(shot.contacts.map((c) => c.name)).toContain("Sanne");
    }
  });

  it("refuses a project typed twice before anything is written", async () => {
    const before = await loadSnapshot(db);
    await expect(
      clients.createFull(db, clock, {
        name: "Kestrel",
        projects: ["Webshop", " webSHOP "],
        contacts: [{ name: "John" }],
      }),
    ).rejects.toThrow("two projects are named webSHOP");
    expect(await loadSnapshot(db)).toEqual(before);
  });

  it("refuses a contact typed twice before anything is written", async () => {
    const before = await loadSnapshot(db);
    await expect(
      clients.createFull(db, clock, {
        name: "Kestrel",
        projects: ["Webshop"],
        contacts: [{ name: "John" }, { name: "Sanne" }, { name: " JOHN " }],
      }),
    ).rejects.toThrow("two contacts are named JOHN");
    expect(await loadSnapshot(db)).toEqual(before);
  });
});

describe("projects", () => {
  it("is created active under its client, the name trimmed", async () => {
    const id = await projects.create(db, clock, eastmoor, "  Eastmoor Ember ");
    expect((await loadSnapshot(db)).projects).toEqual([
      {
        id,
        clientId: eastmoor,
        name: "Eastmoor Ember",
        status: "active",
        createdAt: START.toISOString(),
      },
    ]);
  });

  it("may share its name with a project at another client, but not within one", async () => {
    const kestrel = await clients.create(db, clock, "Kestrel");
    await projects.create(db, clock, eastmoor, "Website");
    await expect(projects.create(db, clock, kestrel, "Website")).resolves.toBeGreaterThan(0);
    await expect(projects.create(db, clock, eastmoor, " website ")).rejects.toThrow();
  });

  it("cannot belong to a client that does not exist", async () => {
    await expect(projects.create(db, clock, 999, "Website")).rejects.toThrow();
  });

  it("is renamed with the name trimmed", async () => {
    const id = await projects.create(db, clock, eastmoor, "Ember");
    await projects.rename(db, id, " Ember Portal ");
    expect((await loadSnapshot(db)).projects[0].name).toBe("Ember Portal");
  });

  it("moves between active, paused and done, and nowhere else", async () => {
    const id = await projects.create(db, clock, eastmoor, "Ember");
    const other = await projects.create(db, clock, eastmoor, "Corporate");
    const status = async (project: number) =>
      (await loadSnapshot(db)).projects.find((p) => p.id === project)!.status;

    for (const next of ["paused", "done", "active"] as const) {
      await projects.setStatus(db, id, next);
      expect(await status(id)).toBe(next);
      expect(await status(other)).toBe("active");
    }
    await expect(projects.setStatus(db, id, "archived" as never)).rejects.toThrow();
    expect(await status(id)).toBe("active");
  });

  it("is removed without taking its items or people along", async () => {
    const id = await projects.create(db, clock, eastmoor, "Ember");
    const kept = await projects.create(db, clock, eastmoor, "Corporate");
    const person = await contacts.create(db, clock, { clientId: eastmoor, projectId: id, name: "Sanne" });
    const todo = await add("todo", { projectId: id, contactId: person });
    await projectRepos.setFor(db, id, ["acme/ember"]);
    await projectRepos.setFor(db, kept, ["acme/corporate"]);

    await projects.remove(db, id);

    const shot = await loadSnapshot(db);
    expect(shot.projects.map((p) => p.id)).toEqual([kept]);
    expect(shot.contacts.map((c) => [c.id, c.projectId])).toEqual([[person, null]]);
    expect(shot.items.map((i) => [i.id, i.projectId, i.contactId, i.status])).toEqual([
      [todo, null, person, "open"],
    ]);
    expect(shot.repos).toEqual([{ repo: "acme/corporate", projectId: kept }]);
  });
});

describe("contacts", () => {
  it("is created with name, role and email trimmed", async () => {
    const project = await projects.create(db, clock, eastmoor, "Ember");
    const id = await contacts.create(db, clock, {
      clientId: eastmoor,
      projectId: project,
      name: "  Sanne de Vries ",
      role: " lead ",
      email: " sanne@eastmoor.nl ",
    });
    expect((await loadSnapshot(db)).contacts).toEqual([
      {
        id,
        clientId: eastmoor,
        projectId: project,
        name: "Sanne de Vries",
        role: "lead",
        email: "sanne@eastmoor.nl",
        createdAt: START.toISOString(),
      },
    ]);
  });

  it("has no project, role or email unless given, and a blank one counts as none", async () => {
    await contacts.create(db, clock, { clientId: eastmoor, name: "John" });
    await contacts.create(db, clock, { clientId: eastmoor, name: "Wende", role: "  ", email: "" });
    expect(
      (await loadSnapshot(db)).contacts.map((c) => [c.name, c.projectId, c.role, c.email]),
    ).toEqual([
      ["John", null, null, null],
      ["Wende", null, null, null],
    ]);
  });

  it("may share a name with someone at another client, but not within one", async () => {
    const kestrel = await clients.create(db, clock, "Kestrel");
    await contacts.create(db, clock, { clientId: eastmoor, name: "John" });
    await expect(
      contacts.create(db, clock, { clientId: kestrel, name: "John" }),
    ).resolves.toBeGreaterThan(0);
    await expect(contacts.create(db, clock, { clientId: eastmoor, name: " JOHN " })).rejects.toThrow();
  });

  it("changes only the fields an edit names", async () => {
    const project = await projects.create(db, clock, eastmoor, "Ember");
    const id = await contacts.create(db, clock, {
      clientId: eastmoor,
      name: "Jon",
      role: "lead",
      email: "jon@eastmoor.nl",
    });
    const read = async () => {
      const c = (await loadSnapshot(db)).contacts.find((x) => x.id === id)!;
      return [c.name, c.role, c.email, c.projectId];
    };

    await contacts.edit(db, id, { name: " John " });
    expect(await read()).toEqual(["John", "lead", "jon@eastmoor.nl", null]);

    await contacts.edit(db, id, { role: " product owner " });
    expect(await read()).toEqual(["John", "product owner", "jon@eastmoor.nl", null]);

    await contacts.edit(db, id, { email: " john@eastmoor.nl " });
    expect(await read()).toEqual(["John", "product owner", "john@eastmoor.nl", null]);

    await contacts.edit(db, id, { projectId: project });
    expect(await read()).toEqual(["John", "product owner", "john@eastmoor.nl", project]);
  });

  it("clears a role, an email or a project when an edit hands over nothing", async () => {
    const project = await projects.create(db, clock, eastmoor, "Ember");
    const id = await contacts.create(db, clock, {
      clientId: eastmoor,
      projectId: project,
      name: "John",
      role: "lead",
      email: "john@eastmoor.nl",
    });

    await contacts.edit(db, id, { role: null, email: null, projectId: null });

    const [c] = (await loadSnapshot(db)).contacts;
    expect([c.name, c.role, c.email, c.projectId]).toEqual(["John", null, null, null]);
  });

  it("treats a blank role as no role", async () => {
    const id = await contacts.create(db, clock, { clientId: eastmoor, name: "John", role: "lead" });
    await contacts.edit(db, id, { role: "   " });
    expect((await loadSnapshot(db)).contacts[0].role).toBeNull();
  });

  it("is left as it was by an edit that names nothing", async () => {
    const id = await contacts.create(db, clock, { clientId: eastmoor, name: "John", role: "lead" });
    const before = (await loadSnapshot(db)).contacts;
    await contacts.edit(db, id, {});
    expect((await loadSnapshot(db)).contacts).toEqual(before);
  });

  it("editing one person leaves the others alone", async () => {
    const john = await contacts.create(db, clock, { clientId: eastmoor, name: "John" });
    await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne", role: "lead" });
    await contacts.edit(db, john, { role: "finance" });
    expect((await loadSnapshot(db)).contacts.map((c) => [c.name, c.role])).toEqual([
      ["John", "finance"],
      ["Sanne", "lead"],
    ]);
  });

  it("cannot be renamed onto a colleague's name", async () => {
    const john = await contacts.create(db, clock, { clientId: eastmoor, name: "John" });
    await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne" });
    await expect(contacts.edit(db, john, { name: "sanne" })).rejects.toThrow();
  });

  it("is removed while the items that named them stay, pointing at nobody", async () => {
    const john = await contacts.create(db, clock, { clientId: eastmoor, name: "John" });
    const sanne = await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne" });
    const open = await add("waiting", { contactId: john });
    const closed = await add("todo", { contactId: john });
    await items.close(db, clock, closed, "done");
    const hers = await add("idea", { contactId: sanne });

    await contacts.remove(db, john);

    const shot = await loadSnapshot(db);
    expect(shot.contacts.map((c) => c.id)).toEqual([sanne]);
    expect(shot.items.map((i) => [i.id, i.contactId, i.status])).toEqual([
      [open, null, "open"],
      [closed, null, "closed"],
      [hers, sanne, "open"],
    ]);
  });
});

describe("creating an item", () => {
  it("writes a todo with its deadline, moment and length, open and unchased", async () => {
    const project = await projects.create(db, clock, eastmoor, "Ember");
    const person = await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne" });
    const id = await items.create(db, clock, {
      clientId: eastmoor,
      projectId: project,
      contactId: person,
      kind: "todo",
      title: "  Send Sanne the agreement ",
      notes: "  See the thread from Tuesday ",
      deadline: "2026-09-04",
      deadlineTime: "15:00",
      durationMinutes: 45,
    });

    expect(await item(id)).toEqual({
      id,
      clientId: eastmoor,
      projectId: project,
      contactId: person,
      kind: "todo",
      title: "Send Sanne the agreement",
      notes: "See the thread from Tuesday",
      deadline: "2026-09-04",
      deadlineTime: "15:00",
      durationMinutes: 45,
      ideaSince: null,
      startedOn: null,
      sentOn: null,
      checkinOn: null,
      checkinTime: null,
      lastChasedOn: null,
      chaseCount: 0,
      status: "open",
      outcome: null,
      createdAt: START.toISOString(),
      updatedAt: START.toISOString(),
      closedAt: null,
      pullKey: null,
    } satisfies Item);
  });

  it("refuses a todo without a deadline and writes nothing", async () => {
    await expect(
      items.create(db, clock, { clientId: eastmoor, kind: "todo", title: "Send it" }),
    ).rejects.toThrow("a todo needs a deadline");
    await expect(
      items.create(db, clock, { clientId: eastmoor, kind: "todo", title: "Send it", deadline: null }),
    ).rejects.toThrow("a todo needs a deadline");
    expect(await count("items")).toBe(0);
  });

  it("gives a todo no project, contact, notes, moment or length unless told", async () => {
    const made = await item(await add("todo"));
    expect([made.projectId, made.contactId, made.notes, made.deadlineTime, made.durationMinutes]).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it("keeps a check-in off a todo", async () => {
    const made = await item(await add("todo", { checkinOn: "2026-09-10", checkinTime: "10:00" }));
    expect([made.checkinOn, made.checkinTime, made.sentOn, made.ideaSince]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it("writes an idea with today as its age and no dates, whatever came along", async () => {
    const made = await item(
      await add("idea", {
        deadline: "2026-09-10",
        deadlineTime: "15:00",
        durationMinutes: 60,
        checkinOn: "2026-09-10",
        checkinTime: "10:00",
      }),
    );
    expect(made.kind).toBe("idea");
    expect(made.ideaSince).toBe("2026-09-03");
    expect([
      made.deadline,
      made.deadlineTime,
      made.durationMinutes,
      made.checkinOn,
      made.checkinTime,
      made.sentOn,
      made.startedOn,
    ]).toEqual([null, null, null, null, null, null, null]);
  });

  it("writes a waiting-on as sent today, with no check-in unless one was asked for", async () => {
    const made = await item(await add("waiting"));
    expect(made.kind).toBe("waiting");
    expect(made.sentOn).toBe("2026-09-03");
    expect([made.checkinOn, made.checkinTime, made.ideaSince, made.chaseCount]).toEqual([
      null,
      null,
      null,
      0,
    ]);
  });

  it("writes a waiting-on's check-in day and moment, and keeps a deadline off it", async () => {
    const made = await item(
      await add("waiting", {
        checkinOn: "2026-09-08",
        checkinTime: "10:30",
        deadline: "2026-09-10",
        deadlineTime: "15:00",
        durationMinutes: 60,
      }),
    );
    expect([made.checkinOn, made.checkinTime]).toEqual(["2026-09-08", "10:30"]);
    expect([made.deadline, made.deadlineTime, made.durationMinutes]).toEqual([null, null, null]);
  });

  it("stores blank notes as none", async () => {
    expect((await item(await add("idea", { notes: "   " }))).notes).toBeNull();
    expect((await item(await add("idea", { notes: null }))).notes).toBeNull();
  });

  it("dates an idea and a waiting-on by the local day, late at night and just after midnight", async () => {
    clock.set(new Date(2026, 8, 3, 23, 45));
    expect((await item(await add("idea"))).ideaSince).toBe("2026-09-03");
    expect((await item(await add("waiting"))).sentOn).toBe("2026-09-03");

    clock.set(new Date(2026, 8, 4, 0, 15));
    expect((await item(await add("idea"))).ideaSince).toBe("2026-09-04");
    expect((await item(await add("waiting"))).sentOn).toBe("2026-09-04");
  });

  it("cannot be filed under a client that does not exist", async () => {
    await expect(add("idea", { clientId: 999 })).rejects.toThrow();
    expect(await count("items")).toBe(0);
  });
});

describe("editing an item", () => {
  it("changes only the fields named, and says when", async () => {
    const project = await projects.create(db, clock, eastmoor, "Ember");
    const person = await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne" });
    const id = await add("todo", { deadline: "2026-09-05", deadlineTime: "15:00" });
    clock.advance({ hours: 1 });

    await items.edit(db, clock, id, { title: "  Send the signed agreement " });
    let now = await item(id);
    expect([now.title, now.notes, now.projectId, now.contactId]).toEqual([
      "Send the signed agreement",
      null,
      null,
      null,
    ]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
    expect(now.createdAt).toBe(START.toISOString());

    await items.edit(db, clock, id, { notes: " Countersigned copy ", projectId: project, contactId: person });
    now = await item(id);
    expect([now.title, now.notes, now.projectId, now.contactId]).toEqual([
      "Send the signed agreement",
      "Countersigned copy",
      project,
      person,
    ]);
    expect([now.kind, now.deadline, now.deadlineTime, now.status]).toEqual([
      "todo",
      "2026-09-05",
      "15:00",
      "open",
    ]);
  });

  it("clears notes, project and contact when handed nothing", async () => {
    const project = await projects.create(db, clock, eastmoor, "Ember");
    const person = await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne" });
    const id = await add("idea", { notes: "Context", projectId: project, contactId: person });

    await items.edit(db, clock, id, { notes: "  ", projectId: null, contactId: null });

    const now = await item(id);
    expect([now.notes, now.projectId, now.contactId]).toEqual([null, null, null]);

    await items.edit(db, clock, id, { notes: "Back again" });
    await items.edit(db, clock, id, { notes: null });
    expect((await item(id)).notes).toBeNull();
  });

  it("is not touched by an edit that names nothing", async () => {
    const id = await add("idea");
    const before = await item(id);
    clock.advance({ hours: 1 });
    await items.edit(db, clock, id, {});
    expect(await item(id)).toEqual(before);
  });

  it("leaves every other item as it was", async () => {
    const id = await add("idea");
    const other = await add("idea", { title: "Something else" });
    const before = await item(other);
    clock.advance({ hours: 1 });
    await items.edit(db, clock, id, { title: "Renamed" });
    expect(await item(other)).toEqual(before);
  });
});

describe("moving an item to another client", () => {
  it("keeps everything else about it, and says when it moved", async () => {
    const kestrel = await clients.create(db, clock, "Kestrel");
    const project = await projects.create(db, clock, kestrel, "Portal");
    const id = await add("waiting", { checkinOn: "2026-09-08", checkinTime: "10:00", notes: "Context" });
    const before = await item(id);
    clock.advance({ days: 1 });

    await items.move(db, clock, id, { clientId: kestrel, projectId: project, contactId: null });

    expect(await item(id)).toEqual({
      ...before,
      clientId: kestrel,
      projectId: project,
      contactId: null,
      updatedAt: clock.now().toISOString(),
    });
  });

  it("refuses a client that does not exist and leaves the item where it was", async () => {
    const id = await add("idea");
    await expect(
      items.move(db, clock, id, { clientId: 999, projectId: null, contactId: null }),
    ).rejects.toThrow();
    expect((await item(id)).clientId).toBe(eastmoor);
  });
});

describe("closing and reopening", () => {
  it.each(["done", "replied", "dropped"] as const)(
    "closes as %s at the clock's instant and keeps the row",
    async (outcome) => {
      const id = await add("todo", { deadline: "2026-09-05" });
      clock.advance({ hours: 5 });

      await items.close(db, clock, id, outcome);

      const closed = await item(id);
      expect([closed.status, closed.outcome]).toEqual(["closed", outcome]);
      expect(closed.closedAt).toBe(clock.now().toISOString());
      expect(closed.updatedAt).toBe(clock.now().toISOString());
      expect([closed.kind, closed.deadline, closed.title]).toEqual([
        "todo",
        "2026-09-05",
        "Send the agreement",
      ]);
    },
  );

  it("closes only the item it was asked to", async () => {
    const id = await add("idea");
    const other = await add("idea");
    await items.close(db, clock, id, "dropped");
    expect((await item(other)).status).toBe("open");
  });

  it("reopens exactly as it was, with no outcome left behind", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08" });
    const before = await item(id);
    clock.advance({ days: 1 });
    await items.close(db, clock, id, "replied");
    clock.advance({ days: 1 });

    await items.reopen(db, clock, id);

    expect(await item(id)).toEqual({ ...before, updatedAt: clock.now().toISOString() });
  });

  it("settles a waiting-on as replied", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08" });
    clock.advance({ days: 2 });

    await items.settled(db, clock, id);

    const closed = await item(id);
    expect([closed.status, closed.outcome, closed.closedAt]).toEqual([
      "closed",
      "replied",
      clock.now().toISOString(),
    ]);
    expect(closed.kind).toBe("waiting");
  });
});

describe("rescheduling a todo", () => {
  it("moves the day and lets the moment it had come along", async () => {
    const id = await add("todo", { deadline: "2026-09-04", deadlineTime: "15:00" });
    clock.advance({ days: 3 });

    await items.reschedule(db, clock, id, "2026-09-10");

    const now = await item(id);
    expect([now.deadline, now.deadlineTime]).toEqual(["2026-09-10", "15:00"]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
  });

  it("replaces the moment when one is given", async () => {
    const id = await add("todo", { deadline: "2026-09-04", deadlineTime: "15:00" });
    await items.reschedule(db, clock, id, "2026-09-10", "09:30");
    const now = await item(id);
    expect([now.deadline, now.deadlineTime]).toEqual(["2026-09-10", "09:30"]);
  });

  it("drops the moment when told there is none", async () => {
    const id = await add("todo", { deadline: "2026-09-04", deadlineTime: "15:00" });
    await items.reschedule(db, clock, id, "2026-09-10", null);
    const now = await item(id);
    expect([now.deadline, now.deadlineTime]).toEqual(["2026-09-10", null]);
  });

  it("stays without a moment when it never had one", async () => {
    const id = await add("todo", { deadline: "2026-09-04" });
    await items.reschedule(db, clock, id, "2026-12-31");
    const now = await item(id);
    expect([now.deadline, now.deadlineTime]).toEqual(["2026-12-31", null]);
  });

  it("gives a picked-up idea its first deadline, and it stays picked up", async () => {
    const id = await add("idea");
    await items.promote(db, clock, id);
    await items.reschedule(db, clock, id, "2026-09-10");
    const now = await item(id);
    expect([now.kind, now.deadline, now.startedOn, now.ideaSince]).toEqual([
      "todo",
      "2026-09-10",
      "2026-09-03",
      "2026-09-03",
    ]);
  });

  it("leaves other todos where they were", async () => {
    const id = await add("todo", { deadline: "2026-09-04" });
    const other = await add("todo", { deadline: "2026-09-04", deadlineTime: "11:00" });
    await items.reschedule(db, clock, id, "2026-09-10", "09:00");
    const untouched = await item(other);
    expect([untouched.deadline, untouched.deadlineTime]).toEqual(["2026-09-04", "11:00"]);
  });
});

describe("picking an idea up and putting it back", () => {
  it("promotes an idea to a todo with no deadline, started today, its age kept", async () => {
    const id = await add("idea", { notes: "Context" });
    clock.set(new Date(2026, 8, 20, 23, 30));

    await items.promote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.deadline, now.startedOn, now.ideaSince]).toEqual([
      "todo",
      null,
      "2026-09-20",
      "2026-09-03",
    ]);
    expect([now.status, now.notes, now.title]).toEqual(["open", "Context", "Send the agreement"]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
  });

  it("demotes it back with its age and the fact it was once started", async () => {
    const id = await add("idea");
    clock.advance({ days: 10 });
    await items.promote(db, clock, id);
    clock.advance({ days: 2 });

    await items.demote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.ideaSince, now.startedOn, now.deadline]).toEqual([
      "idea",
      "2026-09-03",
      "2026-09-13",
      null,
    ]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
  });

  it("keeps the deadline a picked-up idea was given when it goes back", async () => {
    const id = await add("idea");
    await items.promote(db, clock, id);
    await items.reschedule(db, clock, id, "2026-09-10");

    await items.demote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.deadline, now.ideaSince, now.startedOn]).toEqual([
      "idea",
      "2026-09-10",
      "2026-09-03",
      "2026-09-03",
    ]);
  });

  it("turns a todo that was never an idea into one aged from the day it was written, its deadline kept", async () => {
    const id = await add("todo", { deadline: "2026-09-10" });
    clock.advance({ days: 12 });

    await items.demote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.deadline, now.ideaSince, now.startedOn]).toEqual([
      "idea",
      "2026-09-10",
      "2026-09-03",
      null,
    ]);
  });

  it("reads the day a todo was written as a local day, not a UTC one", async () => {
    clock.set(new Date(2026, 8, 3, 23, 45));
    const late = await add("todo", { deadline: "2026-09-10" });
    clock.set(new Date(2026, 8, 4, 0, 15));
    const early = await add("todo", { deadline: "2026-09-10" });
    clock.advance({ days: 5 });

    await items.demote(db, clock, late);
    await items.demote(db, clock, early);

    expect((await item(late)).ideaSince).toBe("2026-09-03");
    expect((await item(early)).ideaSince).toBe("2026-09-04");
  });

  it("keeps a timed todo's deadline, time and length when it becomes an idea", async () => {
    const id = await add("todo", {
      deadline: "2026-09-10",
      deadlineTime: "15:00",
      durationMinutes: 45,
    });

    await items.demote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime, now.durationMinutes]).toEqual([
      "idea",
      "2026-09-10",
      "15:00",
      45,
    ]);
  });

  it("brings it back as a todo with exactly the same deadline and time, on any later day", async () => {
    const id = await add("todo", { deadline: "2026-09-10", deadlineTime: "15:00" });
    await items.demote(db, clock, id);
    // Well past the deadline: it must not land on the day it is picked up.
    clock.advance({ days: 30 });

    await items.promote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime]).toEqual(["todo", "2026-09-10", "15:00"]);
    // It was not picked up dateless, so it is not marked as started.
    expect(now.startedOn).toBeNull();
    expect(now.ideaSince).toBe("2026-09-03");
  });

  it("promotes an idea given a date into a todo with that date", async () => {
    const id = await add("idea");
    await items.reschedule(db, clock, id, "2026-09-18", "09:30");

    await items.promote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime, now.startedOn]).toEqual([
      "todo",
      "2026-09-18",
      "09:30",
      null,
    ]);
  });

  it("promotes an idea without a date into the dateless picked-up todo, as before", async () => {
    const id = await add("todo", { deadline: "2026-09-10", deadlineTime: "15:00" });
    await items.demote(db, clock, id);
    await items.clearDate(db, clock, id);
    clock.advance({ days: 2 });

    await items.promote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime, now.startedOn]).toEqual([
      "todo",
      null,
      null,
      "2026-09-05",
    ]);
  });

  it("turns a waiting-on into an idea with no check-in left", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08", checkinTime: "10:00" });
    clock.advance({ days: 3 });

    await items.demote(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.checkinOn, now.checkinTime, now.ideaSince]).toEqual([
      "idea",
      null,
      null,
      "2026-09-03",
    ]);
  });

  it("leaves a waiting-on turned idea with no deadline either", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08" });
    await items.demote(db, clock, id);
    expect((await item(id)).deadline).toBeNull();
  });

  it("cannot demote an item that is not there", async () => {
    await expect(items.demote(db, clock, 999)).rejects.toThrow("no item 999");
  });
});

describe("a date on an idea", () => {
  it("is set by reschedule, with a time or without", async () => {
    const id = await add("idea");
    clock.advance({ minutes: 5 });

    await items.reschedule(db, clock, id, "2026-09-12");
    expect([(await item(id)).deadline, (await item(id)).deadlineTime]).toEqual(["2026-09-12", null]);

    await items.reschedule(db, clock, id, "2026-09-14", "11:00");
    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime]).toEqual(["idea", "2026-09-14", "11:00"]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
  });

  it("is set by the calendar's schedule, day, moment and length together", async () => {
    const id = await add("idea");
    await items.setSchedule(db, clock, id, {
      deadline: "2026-09-12",
      deadlineTime: "14:00",
      durationMinutes: 90,
    });
    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime, now.durationMinutes]).toEqual([
      "idea",
      "2026-09-12",
      "14:00",
      90,
    ]);
  });

  it("can be cleared again, day and time, leaving the idea as it was", async () => {
    const id = await add("idea");
    await items.reschedule(db, clock, id, "2026-09-12", "11:00");
    clock.advance({ minutes: 5 });

    await items.clearDate(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime, now.ideaSince]).toEqual([
      "idea",
      null,
      null,
      "2026-09-03",
    ]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
  });

  it("is never cleared from a todo", async () => {
    const id = await add("todo", { deadline: "2026-09-10", deadlineTime: "15:00" });
    await items.clearDate(db, clock, id);
    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime]).toEqual(["todo", "2026-09-10", "15:00"]);
  });
});

describe("chasing", () => {
  async function waitingFor(days: number | null): Promise<number> {
    return add("waiting", { checkinOn: days === null ? null : addDays(today(clock), days) });
  }

  async function checkinAfterChase(id: number): Promise<number> {
    await items.chase(db, clock, id);
    const now = await item(id);
    return Math.round(
      (new Date(`${now.checkinOn}T12:00:00Z`).getTime() -
        new Date(`${today(clock)}T12:00:00Z`).getTime()) /
        86_400_000,
    );
  }

  it("records the chase: today, one more on the count, and when it happened", async () => {
    const id = await waitingFor(4);
    clock.advance({ days: 4, hours: 3 });

    await items.chase(db, clock, id);

    const now = await item(id);
    expect([now.lastChasedOn, now.chaseCount]).toEqual(["2026-09-07", 1]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
    expect([now.kind, now.status, now.sentOn]).toEqual(["waiting", "open", "2026-09-03"]);
  });

  it("waits the window you first gave it, counted from the day of the chase", async () => {
    const id = await waitingFor(6);
    // Chased three days late: the next check-in is six days from now, not from the old one.
    clock.advance({ days: 9 });
    expect(await checkinAfterChase(id)).toBe(6);
    expect((await item(id)).checkinOn).toBe("2026-09-18");
  });

  it.each([
    [0, 2],
    [1, 2],
    [2, 2],
    [3, 3],
    [13, 13],
    [14, 14],
    [15, 14],
    [60, 14],
  ])("turns a first window of %i days into a wait of %i", async (given, expected) => {
    const id = await waitingFor(given);
    clock.advance({ days: given });
    expect(await checkinAfterChase(id)).toBe(expected);
  });

  it("waits five days when no check-in was ever set", async () => {
    const id = await waitingFor(null);
    clock.advance({ days: 20 });
    expect(await checkinAfterChase(id)).toBe(5);
    expect((await item(id)).checkinOn).toBe("2026-09-28");
  });

  it("waits two days when the check-in somehow lies before the day it was sent", async () => {
    const id = await waitingFor(null);
    await items.setCheckin(db, clock, id, "2026-08-20");
    expect(await checkinAfterChase(id)).toBe(2);
  });

  it("takes the check-in day it is handed instead of working one out", async () => {
    const id = await waitingFor(4);
    clock.advance({ days: 4 });

    await items.chase(db, clock, id, "2026-10-01");

    const now = await item(id);
    expect([now.checkinOn, now.lastChasedOn, now.chaseCount]).toEqual(["2026-10-01", "2026-09-07", 1]);
  });

  it("keeps the check-in's time of day", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-07", checkinTime: "10:30" });
    clock.advance({ days: 4 });
    await items.chase(db, clock, id);
    expect((await item(id)).checkinTime).toBe("10:30");
  });

  it("counts every chase", async () => {
    const id = await waitingFor(4);
    for (let round = 1; round <= 3; round += 1) {
      clock.advance({ days: 4 });
      await items.chase(db, clock, id);
      const now = await item(id);
      expect([now.chaseCount, now.lastChasedOn]).toEqual([round, today(clock)]);
    }
  });

  it("still waits the first window on the second and third chase", async () => {
    const id = await waitingFor(4);
    clock.advance({ days: 4 });
    expect(await checkinAfterChase(id)).toBe(4);
    clock.advance({ days: 4 });
    expect(await checkinAfterChase(id)).toBe(4);
    clock.advance({ days: 4 });
    expect(await checkinAfterChase(id)).toBe(4);
  });

  it("still waits the first window after a chase made late", async () => {
    const id = await waitingFor(4);
    // Two days after the check-in passed, both times.
    clock.advance({ days: 6 });
    expect(await checkinAfterChase(id)).toBe(4);
    expect((await item(id)).checkinOn).toBe("2026-09-13");
    clock.advance({ days: 6 });
    expect(await checkinAfterChase(id)).toBe(4);
    expect((await item(id)).checkinOn).toBe("2026-09-19");
  });

  it("crosses a month end and a year end", async () => {
    clock.set(new Date(2026, 11, 28, 9, 0));
    const id = await waitingFor(3);
    clock.advance({ days: 3 });
    await items.chase(db, clock, id);
    expect((await item(id)).checkinOn).toBe("2027-01-03");
  });

  it("chases only the item it was asked to", async () => {
    const id = await waitingFor(4);
    const other = await waitingFor(4);
    const before = await item(other);
    clock.advance({ days: 4 });
    await items.chase(db, clock, id);
    expect(await item(other)).toEqual(before);
  });

  it("cannot chase an item that is not there", async () => {
    await expect(items.chase(db, clock, 999)).rejects.toThrow("no item 999");
  });
});

describe("they replied, and now it is my move", () => {
  it("becomes a todo with the deadline given, the check-in gone", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08", checkinTime: "10:00" });
    clock.advance({ days: 5 });
    await items.chase(db, clock, id);

    await items.myMove(db, clock, id, "2026-09-15");

    const now = await item(id);
    expect([now.kind, now.deadline, now.deadlineTime, now.checkinOn, now.checkinTime]).toEqual([
      "todo",
      "2026-09-15",
      null,
      null,
      null,
    ]);
    expect([now.status, now.startedOn, now.ideaSince]).toEqual(["open", null, null]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
  });

  it("takes a moment of the day along when one is given", async () => {
    const id = await add("waiting");
    await items.myMove(db, clock, id, "2026-09-15", "14:00");
    const now = await item(id);
    expect([now.deadline, now.deadlineTime]).toEqual(["2026-09-15", "14:00"]);
  });
});

describe("my part is done, and now it is their move", () => {
  it("becomes a waiting-on sent today, with no deadline or moment left", async () => {
    const id = await add("todo", { deadline: "2026-09-04", deadlineTime: "15:00" });
    clock.set(new Date(2026, 8, 6, 23, 40));

    await items.theirMove(db, clock, id);

    const now = await item(id);
    expect([now.kind, now.sentOn, now.deadline, now.deadlineTime]).toEqual([
      "waiting",
      "2026-09-06",
      null,
      null,
    ]);
    expect([now.checkinOn, now.checkinTime, now.lastChasedOn, now.chaseCount]).toEqual([
      null,
      null,
      null,
      0,
    ]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
  });

  it("takes a check-in day and its moment along", async () => {
    const id = await add("todo");
    await items.theirMove(db, clock, id, "2026-09-10", "09:30");
    const now = await item(id);
    expect([now.checkinOn, now.checkinTime]).toEqual(["2026-09-10", "09:30"]);
  });

  it("drops a moment that has no check-in day to belong to", async () => {
    const id = await add("todo");
    await items.theirMove(db, clock, id, null, "09:30");
    const now = await item(id);
    expect([now.checkinOn, now.checkinTime]).toEqual([null, null]);
  });

  it("forgets earlier chasing when a waiting-on goes round again", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-05" });
    clock.advance({ days: 2 });
    await items.chase(db, clock, id);
    await items.myMove(db, clock, id, "2026-09-08");
    clock.advance({ days: 1 });

    await items.theirMove(db, clock, id, "2026-09-12");

    const now = await item(id);
    expect([now.sentOn, now.checkinOn, now.lastChasedOn, now.chaseCount]).toEqual([
      "2026-09-06",
      "2026-09-12",
      null,
      0,
    ]);
  });
});

describe("setting a check-in", () => {
  it("moves the day and keeps the moment it had", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08", checkinTime: "10:00" });
    clock.advance({ hours: 2 });

    await items.setCheckin(db, clock, id, "2026-09-11");

    const now = await item(id);
    expect([now.checkinOn, now.checkinTime]).toEqual(["2026-09-11", "10:00"]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
    expect([now.sentOn, now.chaseCount]).toEqual(["2026-09-03", 0]);
  });

  it("replaces the moment when one is given, and drops it when told there is none", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08", checkinTime: "10:00" });

    await items.setCheckin(db, clock, id, "2026-09-11", "16:15");
    let now = await item(id);
    expect([now.checkinOn, now.checkinTime]).toEqual(["2026-09-11", "16:15"]);

    await items.setCheckin(db, clock, id, "2026-09-12", null);
    now = await item(id);
    expect([now.checkinOn, now.checkinTime]).toEqual(["2026-09-12", null]);
  });

  it("gives a waiting-on its first check-in", async () => {
    const id = await add("waiting");
    await items.setCheckin(db, clock, id, "2026-09-20");
    expect((await item(id)).checkinOn).toBe("2026-09-20");
  });

  it("takes the check-in away again", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08", checkinTime: "10:00" });
    await items.setCheckin(db, clock, id, null, null);
    const now = await item(id);
    expect([now.checkinOn, now.checkinTime]).toEqual([null, null]);
  });

  it("writes day, moment and length together from the calendar", async () => {
    const id = await add("waiting", { checkinOn: "2026-09-08" });
    clock.advance({ hours: 2 });

    await items.setCheckinSchedule(db, clock, id, {
      checkinOn: "2026-09-09",
      checkinTime: "11:00",
      durationMinutes: 15,
    });
    let now = await item(id);
    expect([now.checkinOn, now.checkinTime, now.durationMinutes]).toEqual(["2026-09-09", "11:00", 15]);
    expect(now.updatedAt).toBe(clock.now().toISOString());

    await items.setCheckinSchedule(db, clock, id, {
      checkinOn: "2026-09-10",
      checkinTime: null,
      durationMinutes: null,
    });
    now = await item(id);
    expect([now.checkinOn, now.checkinTime, now.durationMinutes]).toEqual(["2026-09-10", null, null]);
    expect([now.kind, now.sentOn]).toEqual(["waiting", "2026-09-03"]);
  });
});

describe("the calendar's task editor", () => {
  it("writes day, moment and length in one go", async () => {
    const id = await add("todo", { deadline: "2026-09-04" });
    const other = await add("todo", { deadline: "2026-09-04", deadlineTime: "09:00", durationMinutes: 30 });
    clock.advance({ hours: 2 });

    await items.setSchedule(db, clock, id, {
      deadline: "2026-09-07",
      deadlineTime: "13:30",
      durationMinutes: 90,
    });

    const now = await item(id);
    expect([now.deadline, now.deadlineTime, now.durationMinutes]).toEqual(["2026-09-07", "13:30", 90]);
    expect(now.updatedAt).toBe(clock.now().toISOString());
    const untouched = await item(other);
    expect([untouched.deadline, untouched.deadlineTime, untouched.durationMinutes]).toEqual([
      "2026-09-04",
      "09:00",
      30,
    ]);
  });

  it("takes the moment and the length away again", async () => {
    const id = await add("todo", { deadline: "2026-09-04", deadlineTime: "13:30", durationMinutes: 90 });
    await items.setSchedule(db, clock, id, {
      deadline: "2026-09-04",
      deadlineTime: null,
      durationMinutes: null,
    });
    const now = await item(id);
    expect([now.deadline, now.deadlineTime, now.durationMinutes]).toEqual(["2026-09-04", null, null]);
  });
});

function meeting(overrides: Partial<Meeting> & { id: string }): Meeting {
  return {
    calendarId: "primary",
    title: "Standup",
    allDay: false,
    start: "2026-09-14T08:00:00.000Z",
    end: "2026-09-14T08:30:00.000Z",
    startDay: null,
    endDay: null,
    location: null,
    description: null,
    attendees: [],
    meetUrl: null,
    htmlLink: null,
    status: "confirmed",
    ...overrides,
  };
}

function allDay(id: string, startDay: string, endDay: string, overrides: Partial<Meeting> = {}): Meeting {
  return meeting({ id, allDay: true, start: null, end: null, startDay, endDay, ...overrides });
}

describe("the Google calendars", () => {
  it("lists them by name whatever the case, each enabled until switched off", async () => {
    await googleCalendars.upsert(db, "work", "work");
    await googleCalendars.upsert(db, "primary", "Private");
    await googleCalendars.upsert(db, "holidays", "Holidays");

    expect(await googleCalendars.list(db)).toEqual([
      { id: "holidays", summary: "Holidays", enabled: true },
      { id: "primary", summary: "Private", enabled: true },
      { id: "work", summary: "work", enabled: true },
    ]);
  });

  it("is empty before anything was synced", async () => {
    expect(await googleCalendars.list(db)).toEqual([]);
  });

  it("switches one calendar off and on without touching the others", async () => {
    await googleCalendars.upsert(db, "primary", "Private");
    await googleCalendars.upsert(db, "work", "Work");

    await googleCalendars.setEnabled(db, "work", false);
    expect((await googleCalendars.list(db)).map((c) => [c.id, c.enabled])).toEqual([
      ["primary", true],
      ["work", false],
    ]);

    await googleCalendars.setEnabled(db, "work", true);
    expect((await googleCalendars.list(db)).map((c) => c.enabled)).toEqual([true, true]);
  });

  it("takes a new name from the next sync and stays switched off", async () => {
    await googleCalendars.upsert(db, "work", "Work");
    await googleCalendars.setEnabled(db, "work", false);

    await googleCalendars.upsert(db, "work", "Work (Eastmoor)");

    expect(await googleCalendars.list(db)).toEqual([
      { id: "work", summary: "Work (Eastmoor)", enabled: false },
    ]);
  });
});

describe("forgetting calendars that have left the account", () => {
  beforeEach(async () => {
    for (const id of ["primary", "work", "holidays"]) await googleCalendars.upsert(db, id, id);
    for (const calendarId of ["primary", "work", "holidays"]) {
      await googleEvents.replaceWindow(
        db,
        clock,
        calendarId,
        "2026-09-01T00:00:00.000Z",
        "2026-10-01T00:00:00.000Z",
        [meeting({ id: `in-${calendarId}`, calendarId })],
      );
    }
  });

  const calendars = async () => (await googleCalendars.list(db)).map((c) => c.id);
  const events = async () =>
    (await db.select<{ id: string }>("SELECT id FROM google_events ORDER BY id")).map((r) => r.id);

  it("removes the ones not named, with their events, and says which", async () => {
    await expect(googleCalendars.keepOnly(db, ["primary", "holidays"])).resolves.toEqual(["work"]);
    expect(await calendars()).toEqual(["holidays", "primary"]);
    expect(await events()).toEqual(["in-holidays", "in-primary"]);
  });

  it("leaves everything when all are named, and ignores a name it never had", async () => {
    await expect(
      googleCalendars.keepOnly(db, ["primary", "work", "holidays", "new@example.com"]),
    ).resolves.toEqual([]);
    expect(await calendars()).toEqual(["holidays", "primary", "work"]);
    expect(await events()).toHaveLength(3);
  });

  it("keeps whether a remaining calendar was switched off", async () => {
    await googleCalendars.setEnabled(db, "primary", false);
    await googleCalendars.keepOnly(db, ["primary"]);
    expect(await googleCalendars.list(db)).toEqual([
      { id: "primary", summary: "primary", enabled: false },
    ]);
  });
});

describe("the Google events cache", () => {
  const MIN = "2026-09-01T00:00:00.000Z";
  const MAX = "2026-10-01T00:00:00.000Z";

  beforeEach(async () => {
    await googleCalendars.upsert(db, "primary", "Private");
    await googleCalendars.upsert(db, "work", "Work");
  });

  const ids = async (min = MIN, max = MAX) =>
    (await googleEvents.listBetween(db, min, max)).map((m) => m.id);

  it("hands a timed meeting back exactly as it was stored", async () => {
    const full = meeting({
      id: "a",
      title: "Quarterly review",
      location: "Room 4",
      description: "Bring the numbers",
      attendees: [
        { name: "Sanne de Vries", email: "sanne@eastmoor.nl", self: false, response: "accepted" },
        { name: null, email: "me@example.com", self: true, response: null },
      ],
      meetUrl: "https://meet.google.com/abc-defg-hij",
      htmlLink: "https://calendar.google.com/event?eid=a",
      status: "tentative",
    });
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [full]);
    expect(await googleEvents.listBetween(db, MIN, MAX)).toEqual([full]);
  });

  it("hands an all-day event back as all-day, with its days and no instants", async () => {
    const day = allDay("holiday", "2026-09-14", "2026-09-15", { title: "Day off" });
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [day]);
    expect(await googleEvents.listBetween(db, MIN, MAX)).toEqual([day]);
  });

  it("reads an event stored without attendees as having none", async () => {
    await db.execute(
      `INSERT INTO google_events (id, calendar_id, title, start_at, end_at, updated_at)
       VALUES ('raw', 'primary', 'Old row', ?, ?, ?)`,
      ["2026-09-14T08:00:00.000Z", "2026-09-14T09:00:00.000Z", MIN],
    );
    const [read] = await googleEvents.listBetween(db, MIN, MAX);
    expect(read.attendees).toEqual([]);
    expect(read.status).toBe("confirmed");
    expect(read.allDay).toBe(false);
  });

  it("lists in order of start, timed and all-day together", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [
      meeting({ id: "late", start: "2026-09-14T15:00:00.000Z", end: "2026-09-14T16:00:00.000Z" }),
      allDay("day-15", "2026-09-15", "2026-09-16"),
      meeting({ id: "early", start: "2026-09-14T07:00:00.000Z", end: "2026-09-14T08:00:00.000Z" }),
      allDay("day-14", "2026-09-14", "2026-09-15"),
    ]);
    expect(await ids()).toEqual(["day-14", "early", "late", "day-15"]);
  });

  it("lists what touches the window and nothing that merely borders it", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z", [
      meeting({ id: "before", start: "2026-09-13T08:00:00.000Z", end: "2026-09-13T09:00:00.000Z" }),
      meeting({ id: "ends-at-start", start: "2026-09-13T23:00:00.000Z", end: "2026-09-14T00:00:00.000Z" }),
      meeting({ id: "straddles-start", start: "2026-09-13T23:30:00.000Z", end: "2026-09-14T00:30:00.000Z" }),
      meeting({ id: "inside", start: "2026-09-14T10:00:00.000Z", end: "2026-09-14T11:00:00.000Z" }),
      meeting({ id: "straddles-end", start: "2026-09-14T23:30:00.000Z", end: "2026-09-15T00:30:00.000Z" }),
      meeting({ id: "starts-at-end", start: "2026-09-15T00:00:00.000Z", end: "2026-09-15T01:00:00.000Z" }),
      meeting({ id: "covers", start: "2026-09-10T00:00:00.000Z", end: "2026-09-20T00:00:00.000Z" }),
    ]);

    expect(await ids("2026-09-14T00:00:00.000Z", "2026-09-15T00:00:00.000Z")).toEqual([
      "covers",
      "straddles-start",
      "inside",
      "straddles-end",
    ]);
  });

  it("lists an all-day event for the days it covers, its end day excluded", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z", [
      allDay("the-13th", "2026-09-13", "2026-09-14"),
      allDay("the-14th", "2026-09-14", "2026-09-15"),
      allDay("the-15th", "2026-09-15", "2026-09-16"),
      allDay("the-16th", "2026-09-16", "2026-09-17"),
      allDay("all-week", "2026-09-10", "2026-09-19"),
    ]);

    expect(await ids("2026-09-14T00:00:00.000Z", "2026-09-16T00:00:00.000Z")).toEqual([
      "all-week",
      "the-14th",
      "the-15th",
    ]);
  });

  it("lists a meeting with no length inside its window, even at the window's first moment", async () => {
    const at = (id: string, instant: string) => meeting({ id, start: instant, end: instant });
    await googleEvents.replaceWindow(db, clock, "primary", "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z", [
      at("before", "2026-09-13T23:59:00.000Z"),
      at("first-moment", "2026-09-14T00:00:00.000Z"),
      at("inside", "2026-09-14T10:00:00.000Z"),
      at("at-the-end", "2026-09-15T00:00:00.000Z"),
    ]);

    expect(await ids("2026-09-14T00:00:00.000Z", "2026-09-15T00:00:00.000Z")).toEqual([
      "first-moment",
      "inside",
    ]);
  });

  describe("a row cached with no end, from before such events were given one", () => {
    beforeEach(async () => {
      await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [
        meeting({ id: "stuck", start: "2026-09-14T08:00:00.000Z", end: null }),
        meeting({ id: "ordinary" }),
      ]);
      expect(
        await db.select("SELECT end_at FROM google_events WHERE id = 'stuck'"),
      ).toEqual([{ end_at: null }]);
    });

    it("is listed inside its window, and not outside it", async () => {
      expect((await ids()).sort()).toEqual(["ordinary", "stuck"]);
      expect(await ids("2026-09-15T00:00:00.000Z", MAX)).toEqual([]);
      expect(await ids(MIN, "2026-09-14T08:00:00.000Z")).toEqual([]);
    });

    it("is removed when its window is replaced", async () => {
      await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [meeting({ id: "ordinary" })]);
      expect(await ids()).toEqual(["ordinary"]);
      expect(await db.select("SELECT id FROM google_events WHERE id = 'stuck'")).toEqual([]);
    });

    it("is left alone by a window it is not in", async () => {
      await googleEvents.replaceWindow(db, clock, "primary", MAX, "2026-11-01T00:00:00.000Z", []);
      expect((await ids()).sort()).toEqual(["ordinary", "stuck"]);
    });
  });

  it("hides the events of a calendar that is switched off, and shows them again", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [meeting({ id: "mine" })]);
    await googleEvents.replaceWindow(db, clock, "work", MIN, MAX, [
      meeting({ id: "theirs", calendarId: "work" }),
    ]);

    await googleCalendars.setEnabled(db, "work", false);
    expect(await ids()).toEqual(["mine"]);

    await googleCalendars.setEnabled(db, "work", true);
    expect((await ids()).sort()).toEqual(["mine", "theirs"]);
  });

  it("files every event under the calendar being synced", async () => {
    await googleEvents.replaceWindow(db, clock, "work", MIN, MAX, [meeting({ id: "a", calendarId: "primary" })]);
    expect((await googleEvents.listBetween(db, MIN, MAX)).map((m) => m.calendarId)).toEqual(["work"]);
  });

  it("drops what the next sync of the window no longer has", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [
      meeting({ id: "kept" }),
      meeting({ id: "cancelled" }),
      allDay("cancelled-day", "2026-09-20", "2026-09-21"),
    ]);

    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [meeting({ id: "kept" })]);

    expect(await ids()).toEqual(["kept"]);
  });

  it("takes the new details of an event it already had", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [meeting({ id: "a", title: "Standup" })]);
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [
      meeting({
        id: "a",
        title: "Standup (moved)",
        start: "2026-09-15T09:00:00.000Z",
        end: "2026-09-15T09:15:00.000Z",
        location: "Online",
      }),
    ]);

    const listed = await googleEvents.listBetween(db, MIN, MAX);
    expect(listed.map((m) => [m.id, m.title, m.start, m.location])).toEqual([
      ["a", "Standup (moved)", "2026-09-15T09:00:00.000Z", "Online"],
    ]);
  });

  it("follows an event that moved into the window from outside it", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", "2026-10-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z", [
      meeting({ id: "a", start: "2026-10-05T09:00:00.000Z", end: "2026-10-05T10:00:00.000Z" }),
    ]);

    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [
      meeting({ id: "a", start: "2026-09-20T09:00:00.000Z", end: "2026-09-20T10:00:00.000Z" }),
    ]);

    expect(await ids(MIN, "2026-11-01T00:00:00.000Z")).toEqual(["a"]);
    expect(await ids("2026-10-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z")).toEqual([]);
  });

  it("leaves events outside the synced window where they were", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z", [
      meeting({ id: "august", start: "2026-08-20T09:00:00.000Z", end: "2026-08-20T10:00:00.000Z" }),
      meeting({ id: "september", start: "2026-09-20T09:00:00.000Z", end: "2026-09-20T10:00:00.000Z" }),
      meeting({ id: "october", start: "2026-10-20T09:00:00.000Z", end: "2026-10-20T10:00:00.000Z" }),
      allDay("august-day", "2026-08-10", "2026-08-11"),
      allDay("october-day", "2026-10-10", "2026-10-11"),
    ]);

    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, []);

    expect(await ids("2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z")).toEqual([
      "august-day",
      "august",
      "october-day",
      "october",
    ]);
  });

  it("leaves another calendar's events alone", async () => {
    await googleEvents.replaceWindow(db, clock, "work", MIN, MAX, [meeting({ id: "a", calendarId: "work" })]);
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, []);
    expect(await ids()).toEqual(["a"]);
  });

  it("keeps two calendars' events apart even when they share an id", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [meeting({ id: "shared", title: "Mine" })]);
    await googleEvents.replaceWindow(db, clock, "work", MIN, MAX, [
      meeting({ id: "shared", calendarId: "work", title: "Theirs" }),
    ]);
    expect((await googleEvents.listBetween(db, MIN, MAX)).map((m) => m.title).sort()).toEqual([
      "Mine",
      "Theirs",
    ]);
  });

  it("stamps each cached event with the clock's instant", async () => {
    clock.advance({ hours: 3 });
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [meeting({ id: "a" })]);
    const rows = await db.select<{ updated_at: string }>("SELECT updated_at FROM google_events");
    expect(rows).toEqual([{ updated_at: clock.now().toISOString() }]);
  });

  it("takes the events and the calendars with it on disconnect", async () => {
    await googleEvents.replaceWindow(db, clock, "primary", MIN, MAX, [
      meeting({ id: "a" }),
      allDay("b", "2026-09-14", "2026-09-15"),
    ]);
    const todo = await add("todo");

    await googleEvents.clear(db);

    expect(await count("google_events")).toBe(0);
    expect(await googleCalendars.list(db)).toEqual([]);
    expect(await ids()).toEqual([]);
    expect((await item(todo)).status).toBe("open");
  });
});

function booking(overrides: Partial<Booking> & { id: string }): Booking {
  return {
    project: "Ember",
    client: "Eastmoor",
    budget: "Frontend",
    startDay: "2026-09-14",
    endDay: "2026-09-16",
    minutesPerDay: 360,
    note: null,
    url: null,
    draft: false,
    ...overrides,
  };
}

describe("the Productive bookings cache", () => {
  const ids = async (from: string, to: string) =>
    (await productiveBookings.listBetween(db, from, to)).map((b) => b.id);

  it("hands a booking back exactly as it was stored", async () => {
    const full = booking({
      id: "1",
      note: "Sprint 12",
      url: "https://app.productive.io/1/bookings/1",
      draft: true,
    });
    const bare = booking({ id: "2", client: null, budget: null, startDay: "2026-09-15" });
    await productiveBookings.replaceWindow(db, clock, "2026-09-01", "2026-09-30", [full, bare]);
    expect(await productiveBookings.listBetween(db, "2026-09-01", "2026-09-30")).toEqual([full, bare]);
  });

  it("lists a booking on every day it covers, first and last included", async () => {
    await productiveBookings.replaceWindow(db, clock, "2026-09-01", "2026-09-30", [booking({ id: "1" })]);

    expect(await ids("2026-09-13", "2026-09-13")).toEqual([]);
    expect(await ids("2026-09-14", "2026-09-14")).toEqual(["1"]);
    expect(await ids("2026-09-15", "2026-09-15")).toEqual(["1"]);
    expect(await ids("2026-09-16", "2026-09-16")).toEqual(["1"]);
    expect(await ids("2026-09-17", "2026-09-17")).toEqual([]);
    expect(await ids("2026-09-01", "2026-09-14")).toEqual(["1"]);
    expect(await ids("2026-09-16", "2026-09-30")).toEqual(["1"]);
    expect(await ids("2026-09-01", "2026-12-31")).toEqual(["1"]);
  });

  it("lists by first day, then by project whatever the case", async () => {
    await productiveBookings.replaceWindow(db, clock, "2026-09-01", "2026-09-30", [
      booking({ id: "z", project: "zebra", startDay: "2026-09-14" }),
      booking({ id: "late", project: "Alpha", startDay: "2026-09-15" }),
      booking({ id: "a", project: "Alpha", startDay: "2026-09-14" }),
      booking({ id: "m", project: "Mango", startDay: "2026-09-14" }),
    ]);
    expect(await ids("2026-09-01", "2026-09-30")).toEqual(["a", "m", "z", "late"]);
  });

  it("drops what the next sync of the window no longer has, edges included", async () => {
    await productiveBookings.replaceWindow(db, clock, "2026-08-01", "2026-10-31", [
      booking({ id: "before", startDay: "2026-08-28", endDay: "2026-08-31" }),
      booking({ id: "ends-on-first-day", startDay: "2026-08-28", endDay: "2026-09-01" }),
      booking({ id: "inside" }),
      booking({ id: "starts-on-last-day", startDay: "2026-09-30", endDay: "2026-10-02" }),
      booking({ id: "after", startDay: "2026-10-01", endDay: "2026-10-02" }),
    ]);

    await productiveBookings.replaceWindow(db, clock, "2026-09-01", "2026-09-30", []);

    expect(await ids("2026-01-01", "2026-12-31")).toEqual(["before", "after"]);
  });

  it("takes the new details of a booking it already had, even one that moved in from outside", async () => {
    await productiveBookings.replaceWindow(db, clock, "2026-10-01", "2026-10-31", [
      booking({ id: "1", startDay: "2026-10-05", endDay: "2026-10-06", minutesPerDay: 240 }),
    ]);

    await productiveBookings.replaceWindow(db, clock, "2026-09-01", "2026-09-30", [
      booking({ id: "1", startDay: "2026-09-21", endDay: "2026-09-22", minutesPerDay: 480, draft: true }),
    ]);

    expect(await productiveBookings.listBetween(db, "2026-01-01", "2026-12-31")).toEqual([
      booking({ id: "1", startDay: "2026-09-21", endDay: "2026-09-22", minutesPerDay: 480, draft: true }),
    ]);
  });

  it("stamps each cached booking with the clock's instant", async () => {
    clock.advance({ hours: 3 });
    await productiveBookings.replaceWindow(db, clock, "2026-09-01", "2026-09-30", [booking({ id: "1" })]);
    const rows = await db.select<{ updated_at: string }>("SELECT updated_at FROM productive_bookings");
    expect(rows).toEqual([{ updated_at: clock.now().toISOString() }]);
  });

  it("takes the bookings with it on disconnect, and nothing else", async () => {
    await productiveBookings.replaceWindow(db, clock, "2026-09-01", "2026-09-30", [
      booking({ id: "1" }),
      booking({ id: "2" }),
    ]);
    const todo = await add("todo");

    await productiveBookings.clear(db);

    expect(await ids("2026-01-01", "2026-12-31")).toEqual([]);
    expect((await item(todo)).status).toBe("open");
  });
});

describe("a project's repositories", () => {
  let ember: number;
  let corporate: number;

  beforeEach(async () => {
    ember = await projects.create(db, clock, eastmoor, "Ember");
    corporate = await projects.create(db, clock, eastmoor, "Corporate");
  });

  const repos = async () => (await loadSnapshot(db)).repos;

  it("are replaced as a set", async () => {
    await projectRepos.setFor(db, ember, ["acme/portal", "acme/api"]);
    await projectRepos.setFor(db, ember, ["acme/api", "acme/design"]);
    expect(await repos()).toEqual([
      { repo: "acme/api", projectId: ember },
      { repo: "acme/design", projectId: ember },
    ]);
  });

  it("are all let go by an empty list", async () => {
    await projectRepos.setFor(db, ember, ["acme/portal"]);
    await projectRepos.setFor(db, corporate, ["acme/site"]);
    await projectRepos.setFor(db, ember, []);
    expect(await repos()).toEqual([{ repo: "acme/site", projectId: corporate }]);
  });

  it("are trimmed, and one named twice is kept once", async () => {
    await projectRepos.setFor(db, ember, ["  acme/portal ", "acme/portal", "ACME/Portal"]);
    const linked = await repos();
    expect(linked).toHaveLength(1);
    expect(linked[0].repo.toLowerCase()).toBe("acme/portal");
    expect(linked[0].projectId).toBe(ember);
  });

  it("move here from another project when named, whatever the case, leaving its others", async () => {
    await projectRepos.setFor(db, corporate, ["acme/site", "acme/portal"]);
    await projectRepos.setFor(db, ember, ["ACME/PORTAL"]);
    expect((await repos()).map((r) => [r.repo.toLowerCase(), r.projectId])).toEqual([
      ["acme/portal", ember],
      ["acme/site", corporate],
    ]);
  });

  it("cannot be given to a project that does not exist", async () => {
    await expect(projectRepos.setFor(db, 999, ["acme/portal"])).rejects.toThrow();
  });
});

function pull(overrides: Partial<Pull> = {}): Pull {
  const number = overrides.number ?? 482;
  return {
    key: `acme/portal#${number}`,
    repo: "acme/portal",
    number,
    title: "Fix date picker overflow",
    url: `https://github.com/acme/portal/pull/${number}`,
    author: "sanne-dv",
    authored: false,
    assigned: false,
    reviewRequested: true,
    draft: false,
    openedAt: new Date(2026, 8, 1, 9).toISOString(),
    updatedAt: new Date(2026, 8, 2, 9).toISOString(),
    ...overrides,
  };
}

describe("the pull request cache", () => {
  let ember: number;

  beforeEach(async () => {
    ember = await projects.create(db, clock, eastmoor, "Ember");
    await projectRepos.setFor(db, ember, ["acme/portal"]);
  });

  const pullTodos = async () => (await loadSnapshot(db)).items.filter((i) => i.pullKey !== null);

  it("hands a pull request back exactly as it was stored, oldest first", async () => {
    const newer = pull({ number: 490, openedAt: new Date(2026, 8, 2, 9).toISOString() });
    const older = pull({ number: 401, author: null, authored: true, assigned: true, reviewRequested: false, draft: true });
    await githubPulls.replaceAll(db, clock, [newer, older], new Map());

    expect(await githubPulls.list(db)).toEqual([older, newer]);
    expect((await loadSnapshot(db)).pulls).toEqual([older, newer]);
  });

  it("takes the new details of a pull request it already had", async () => {
    await githubPulls.replaceAll(db, clock, [pull()], new Map());
    const changed = pull({ title: "Fix date picker", draft: true, reviewRequested: false, assigned: true });
    await githubPulls.replaceAll(db, clock, [changed], new Map());
    expect(await githubPulls.list(db)).toEqual([changed]);
  });

  it("says who it is waiting on in the todo's notes, link first", async () => {
    await githubPulls.replaceAll(
      db,
      clock,
      [
        pull({ number: 1 }),
        pull({ number: 2, author: null }),
        pull({ number: 3, reviewRequested: false, authored: true }),
        pull({ number: 4, reviewRequested: false, assigned: true }),
        pull({ number: 5, reviewRequested: false, assigned: true, author: null }),
      ],
      new Map(),
    );

    const notes = Object.fromEntries((await pullTodos()).map((i) => [i.pullKey, i.notes]));
    const link = (n: number) => `https://github.com/acme/portal/pull/${n}`;
    expect(notes).toEqual({
      "acme/portal#1": `${link(1)}\nsanne-dv asked for your review in acme/portal.`,
      "acme/portal#2": `${link(2)}\nSomeone asked for your review in acme/portal.`,
      "acme/portal#3": `${link(3)}\nYour pull request in acme/portal.`,
      "acme/portal#4": `${link(4)}\nAssigned to you in acme/portal, opened by sanne-dv.`,
      "acme/portal#5": `${link(5)}\nAssigned to you in acme/portal.`,
    });
  });

  it("words a review as a review and everything else as something to get merged", async () => {
    await githubPulls.replaceAll(
      db,
      clock,
      [pull({ number: 1 }), pull({ number: 4, reviewRequested: false, assigned: true })],
      new Map(),
    );
    expect((await pullTodos()).map((i) => i.title).sort()).toEqual([
      "Get PR #4 merged: Fix date picker overflow",
      "Review PR #1: Fix date picker overflow",
    ]);
  });

  it("counts a pull request that vanished without a word as done", async () => {
    await githubPulls.replaceAll(db, clock, [pull()], new Map());
    clock.advance({ hours: 2 });

    await githubPulls.replaceAll(db, clock, [], new Map());

    const [todo] = await pullTodos();
    expect([todo.status, todo.outcome, todo.closedAt]).toEqual(["closed", "done", clock.now().toISOString()]);
    expect(await githubPulls.list(db)).toEqual([]);
  });

  it("closes only the todo of the pull request that left", async () => {
    await githubPulls.replaceAll(db, clock, [pull({ number: 1 }), pull({ number: 2 })], new Map());
    const mine = await add("todo");

    await githubPulls.replaceAll(db, clock, [pull({ number: 2 })], new Map([["acme/portal#1", "closed"]]));

    expect((await pullTodos()).map((i) => [i.pullKey, i.status, i.outcome])).toEqual([
      ["acme/portal#1", "closed", "dropped"],
      ["acme/portal#2", "open", null],
    ]);
    expect((await item(mine)).status).toBe("open");
  });

  it("keeps the todos on disconnect, and does not double them on reconnect", async () => {
    await githubPulls.replaceAll(db, clock, [pull()], new Map());

    await githubPulls.clear(db);
    expect(await githubPulls.list(db)).toEqual([]);
    expect((await pullTodos()).map((i) => i.status)).toEqual(["open"]);

    await githubPulls.replaceAll(db, clock, [pull()], new Map());
    expect((await pullTodos()).map((i) => i.status)).toEqual(["open"]);
    await expect(githubPulls.ensureTodos(db, clock)).resolves.toBe(0);
  });

  it("says how many todos it made", async () => {
    await projectRepos.setFor(db, ember, []);
    await githubPulls.replaceAll(db, clock, [pull({ number: 1 }), pull({ number: 2 })], new Map());
    await expect(githubPulls.ensureTodos(db, clock)).resolves.toBe(0);

    await projectRepos.setFor(db, ember, ["acme/portal"]);
    await expect(githubPulls.ensureTodos(db, clock)).resolves.toBe(2);
    await expect(githubPulls.ensureTodos(db, clock)).resolves.toBe(0);
  });

  it("dates the todo a week after the pull request opened, by the local day it opened on", async () => {
    await githubPulls.replaceAll(
      db,
      clock,
      [
        pull({ number: 1, openedAt: new Date(2026, 7, 27, 23, 45).toISOString() }),
        pull({ number: 2, openedAt: new Date(2026, 7, 28, 0, 15).toISOString() }),
        pull({ number: 3, openedAt: new Date(2026, 11, 28, 9, 0).toISOString() }),
      ],
      new Map(),
    );
    expect((await pullTodos()).map((i) => i.deadline)).toEqual(["2026-09-03", "2026-09-04", "2027-01-04"]);
  });
});

describe("app meta", () => {
  it("has nothing under a key never written", async () => {
    expect(await meta.get(db, "last_sync")).toBeNull();
  });

  it("reads back what was written, key by key", async () => {
    await meta.set(db, "last_sync", "2026-09-03T07:00:00.000Z");
    await meta.set(db, "email", "me@example.com");
    expect(await meta.get(db, "last_sync")).toBe("2026-09-03T07:00:00.000Z");
    expect(await meta.get(db, "email")).toBe("me@example.com");
  });

  it("replaces the value on a second write", async () => {
    await meta.set(db, "email", "me@example.com");
    await meta.set(db, "email", "other@example.com");
    expect(await meta.get(db, "email")).toBe("other@example.com");
    expect(await count("app_meta")).toBe(1);
  });

  it("keeps an empty value as empty, not as missing", async () => {
    await meta.set(db, "email", "");
    expect(await meta.get(db, "email")).toBe("");
  });
});

describe("the snapshot", () => {
  it("of an empty database is the empty snapshot", async () => {
    expect(await loadSnapshot(await createTestDb())).toEqual(emptySnapshot);
  });

  it("sorts clients, projects and contacts by name, whatever the case", async () => {
    const zeta = await clients.create(db, clock, "zeta");
    await clients.create(db, clock, "Alder");
    for (const name of ["website", "Api", "Zoning"]) await projects.create(db, clock, zeta, name);
    for (const name of ["wende", "John", "Sanne"]) {
      await contacts.create(db, clock, { clientId: zeta, name });
    }

    const shot = await loadSnapshot(db);
    expect(shot.clients.map((c) => c.name)).toEqual(["Alder", "Eastmoor", "zeta"]);
    expect(shot.projects.map((p) => p.name)).toEqual(["Api", "website", "Zoning"]);
    expect(shot.contacts.map((c) => c.name)).toEqual(["John", "Sanne", "wende"]);
  });

  it("lists items in the order they were written, open and closed alike", async () => {
    clock.advance({ hours: 2 });
    const second = await add("idea", { title: "Second" });
    const third = await add("waiting", { title: "Third" });
    clock.set(new Date(2026, 8, 1, 9, 0));
    const first = await add("todo", { title: "First", deadline: "2026-09-10" });
    await items.close(db, clock, second, "dropped");

    expect((await loadSnapshot(db)).items.map((i) => i.id)).toEqual([first, second, third]);
  });

  it("carries the repositories in order and no pull requests before a sync", async () => {
    const ember = await projects.create(db, clock, eastmoor, "Ember");
    await projectRepos.setFor(db, ember, ["acme/portal", "acme/api"]);
    const shot = await loadSnapshot(db);
    expect(shot.repos).toEqual([
      { repo: "acme/api", projectId: ember },
      { repo: "acme/portal", projectId: ember },
    ]);
    expect(shot.pulls).toEqual([]);
  });

  it("has no ideas of the day until a day has chosen some", async () => {
    expect((await loadSnapshot(db)).ideasOfDay).toBeNull();
    await meta.set(db, "ideas_of_day", JSON.stringify({ day: "2026-09-03", ids: [4, 2] }));
    expect((await loadSnapshot(db)).ideasOfDay).toEqual({ day: "2026-09-03", ids: [4, 2] });
  });
});
