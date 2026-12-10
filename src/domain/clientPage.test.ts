import { beforeEach, describe, expect, it } from "vitest";
import { ManualClock } from "../lib/clock";
import { addDays, today } from "../lib/time";
import type { SqlDriver } from "../db/driver";
import {
  clients,
  contacts,
  githubPulls,
  items,
  loadSnapshot,
  projectRepos,
  projects,
} from "../db/repo";
import { createTestDb } from "../test/sqlite";
import { buildClientPage } from "./clientPage";
import type { ItemKind, Pull } from "./types";

let db: SqlDriver;
let clock: ManualClock;
let eastmoor: number;
let ember: number;
let corporate: number;

beforeEach(async () => {
  db = await createTestDb();
  // Monday 14 September 2026, 09:00 local.
  clock = new ManualClock(new Date(2026, 8, 14, 9, 0));
  eastmoor = await clients.create(db, clock, "Eastmoor");
  ember = await projects.create(db, clock, eastmoor, "Eastmoor Ember");
  corporate = await projects.create(db, clock, eastmoor, "Eastmoor Corporate");
});

function add(kind: ItemKind, title: string, extra: Partial<Parameters<typeof items.create>[2]> = {}) {
  return items.create(db, clock, {
    clientId: eastmoor,
    kind,
    title,
    ...(kind === "todo" ? { deadline: today(clock) } : {}),
    ...extra,
  });
}

async function page(clientId = eastmoor) {
  return buildClientPage(await loadSnapshot(db), clock, clientId);
}

describe("the client page", () => {
  it("names the client and lists its people", async () => {
    await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne de Vries" });
    const model = await page();
    expect(model.name).toBe("Eastmoor");
    expect(model.contacts.map((c) => c.name)).toEqual(["Sanne de Vries"]);
  });

  it("keeps another client's items off the page", async () => {
    const kestrel = await clients.create(db, clock, "Kestrel");
    await add("todo", "Ours");
    await add("todo", "Theirs", { clientId: kestrel });
    expect((await page()).todos.map((r) => r.item.title)).toEqual(["Ours"]);
  });

  it("counts what is open per project and colours the worst of it", async () => {
    await add("todo", "Late", { projectId: ember, deadline: addDays(today(clock), -2) });
    await add("waiting", "Overdue answer", {
      projectId: ember,
      checkinOn: addDays(today(clock), -1),
    });
    await add("waiting", "Chase me", {
      projectId: corporate,
      checkinOn: addDays(today(clock), -1),
    });

    const lines = (await page()).projects;
    expect(lines.map((l) => [l.project.name, l.open, l.tone])).toEqual([
      ["Eastmoor Corporate", 1, "amber"],
      ["Eastmoor Ember", 2, "red"],
    ]);
  });

  it("leaves a project with nothing wrong grey", async () => {
    await add("todo", "Fine", { projectId: ember, deadline: addDays(today(clock), 3) });
    const [line] = (await page()).projects;
    expect(line.tone).toBe("grey");
  });
});

describe("rows on the client page", () => {
  it("puts late todos first, then by deadline, each with its fact", async () => {
    await add("todo", "Friday", { deadline: addDays(today(clock), 4) });
    await add("todo", "Today");
    await add("todo", "Slipped", { deadline: addDays(today(clock), -2) });
    const idea = await add("idea", "Picked up");
    await items.promote(db, clock, idea);

    const todos = (await page()).todos;
    expect(todos.map((r) => [r.item.title, r.fact?.text, r.fact?.tone, r.critical])).toEqual([
      ["Slipped", "2 days past", "red", true],
      ["Picked up", "picked up", "grey", false],
      ["Today", "today", "grey", false],
      ["Friday", "Fri 18 Sept", "grey", false],
    ]);
  });

  it("says when a waiting-on is to be chased, and how often it has been", async () => {
    await add("waiting", "Quiet");
    await add("waiting", "Later", { checkinOn: addDays(today(clock), 2) });
    await add("waiting", "This afternoon", { checkinOn: today(clock), checkinTime: "15:00" });
    const due = await add("waiting", "Due", { checkinOn: addDays(today(clock), -1) });

    let waiting = (await page()).waiting;
    expect(waiting[0].item.id).toBe(due);
    expect(waiting[0].chaseDue).toBe(true);
    expect(waiting[0].fact).toEqual({ text: "check-in passed", tone: "amber" });

    const facts = Object.fromEntries(waiting.map((r) => [r.item.title, r.fact?.text]));
    expect(facts["Quiet"]).toBe("no check-in");
    expect(facts["Later"]).toBe("check in Wed 16 Sept");
    expect(facts["This afternoon"]).toBe("check in today · 15:00");

    await items.chase(db, clock, due);
    waiting = (await page()).waiting;
    expect(waiting.find((r) => r.item.id === due)?.where).toBe("asked 14 September · chased once");

    await items.chase(db, clock, due);
    waiting = (await page()).waiting;
    expect(waiting.find((r) => r.item.id === due)?.where).toBe(
      "asked 14 September · chased two times",
    );
  });

  it("lists ideas oldest first, and says when each was noted", async () => {
    clock.set(new Date(2026, 8, 1, 9, 0));
    await add("idea", "Older");
    clock.set(new Date(2026, 8, 14, 9, 0));
    await add("idea", "Newer");

    const ideas = (await page()).ideas;
    expect(ideas.map((r) => [r.item.title, r.fact?.text])).toEqual([
      ["Older", "noted 1 September"],
      ["Newer", "noted 14 September"],
    ]);
  });

  it("drops the client's name from the project, and names the contact", async () => {
    const sanne = await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne de Vries" });
    await add("todo", "With both", { projectId: ember, contactId: sanne });
    await add("todo", "Bare");

    const rows = (await page()).todos;
    expect(rows.find((r) => r.item.title === "With both")?.where).toBe("Ember · Sanne de Vries");
    expect(rows.find((r) => r.item.title === "Bare")?.where).toBe("");
  });
});

describe("pull requests on the client page", () => {
  const REPO = "acme/ember-portal";

  function pull(number: number, overrides: Partial<Pull> = {}): Pull {
    return {
      key: `${REPO}#${number}`,
      repo: REPO,
      number,
      title: `Pull ${number}`,
      url: `https://github.com/${REPO}/pull/${number}`,
      author: "sanne-dv",
      authored: false,
      assigned: false,
      reviewRequested: true,
      draft: false,
      openedAt: new Date(2026, 8, 10, 9).toISOString(),
      updatedAt: new Date(2026, 8, 10, 9).toISOString(),
      ...overrides,
    };
  }

  beforeEach(async () => {
    await projectRepos.setFor(db, ember, [REPO]);
  });

  it("groups them under the project that owns the repository, oldest first", async () => {
    await githubPulls.replaceAll(
      db,
      clock,
      [
        pull(2, { openedAt: new Date(2026, 8, 14, 8).toISOString() }),
        pull(1, { authored: true, reviewRequested: false, draft: true }),
        pull(3, { assigned: true, reviewRequested: false }),
      ],
      new Map(),
    );

    const groups = (await page()).pulls;
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe("Ember");
    expect(groups[0].rows.map((r) => [r.pull.number, r.where, r.fact.text])).toEqual([
      [1, `${REPO} #1 · yours · draft`, "open 4 days"],
      [3, `${REPO} #3 · assigned to you`, "open 4 days"],
      [2, `${REPO} #2 · sanne-dv asked for your review`, "opened today"],
    ]);
    expect(groups[0].rows.every((r) => r.fact.tone === "grey")).toBe(true);
  });

  it("turns a pull request red only once the todo it made has gone past", async () => {
    await githubPulls.replaceAll(
      db,
      clock,
      [pull(1, { openedAt: new Date(2026, 8, 1, 9).toISOString() })],
      new Map(),
    );
    const [row] = (await page()).pulls[0].rows;
    expect(row.fact).toEqual({ text: "open 13 days", tone: "red" });
  });

  it("leaves out a project with no open pull requests", async () => {
    expect((await page()).pulls).toEqual([]);
  });
});

describe("an idea given a date, on the client page", () => {
  async function datedIdea(title: string, deadline: string, extra = {}): Promise<number> {
    const id = await add("idea", title, { clientId: eastmoor, ...extra });
    await items.reschedule(db, clock, id, deadline);
    return id;
  }

  it("is filed under ideas, critical and red once late, and first there", async () => {
    await add("idea", "Old thought", { clientId: eastmoor });
    await datedIdea("Late idea", addDays(today(clock), -2));
    await add("todo", "Late todo", { clientId: eastmoor, deadline: addDays(today(clock), -2) });

    const model = await page();
    expect(model.ideas.map((r) => r.item.title)).toEqual(["Late idea", "Old thought"]);
    expect(model.todos.map((r) => r.item.title)).toEqual(["Late todo"]);
    const [idea] = model.ideas;
    expect(idea.critical).toBe(true);
    expect(idea.fact).toEqual({ text: "2 days past", tone: "red" });
    expect(idea.fact).toEqual(model.todos[0].fact);
  });

  it("turns its project red when late, as a late todo does", async () => {
    await datedIdea("Late idea", addDays(today(clock), -1), { projectId: ember });
    await datedIdea("Fine idea", addDays(today(clock), 3), { projectId: corporate });

    const tones = Object.fromEntries(
      (await page()).projects.map((l) => [l.project.name, l.tone]),
    );
    expect(tones).toEqual({ "Eastmoor Ember": "red", "Eastmoor Corporate": "grey" });
  });

  it("reads today, or its day, in grey before it is late", async () => {
    await datedIdea("Today's idea", today(clock));
    await datedIdea("Friday's idea", "2026-09-18");

    const facts = Object.fromEntries((await page()).ideas.map((r) => [r.item.title, r.fact]));
    expect(facts["Today's idea"]).toEqual({ text: "today", tone: "grey" });
    expect(facts["Friday's idea"]).toEqual({ text: "Fri 18 Sept", tone: "grey" });
    expect((await page()).ideas.every((r) => !r.critical)).toBe(true);
  });

  it("says when it was noted, and is never critical, without a date", async () => {
    await add("idea", "Someday", { clientId: eastmoor });
    const [row] = (await page()).ideas;
    expect(row.critical).toBe(false);
    expect(row.fact).toEqual({ text: "noted 14 September", tone: "grey" });
  });
});
