import { beforeEach, describe, expect, it } from "vitest";
import type { SqlDriver } from "../db/driver";
import { clients, contacts, loadSnapshot, projects } from "../db/repo";
import type { Item } from "../domain/types";
import { type Clock, ManualClock } from "../lib/clock";
import { createTestDb } from "../test/sqlite";
import { type CaptureDraft, commitCapture } from "./commit";

let db: SqlDriver;
let clock: ManualClock;
let eastmoor: number;
let writes: number;

/** Thursday 3 September 2026, 09:00 local. */
const START = new Date(2026, 8, 3, 9, 0);

/** The store's `act`, minus React: run the write against the database. */
async function act(write: (db: SqlDriver, clock: Clock) => Promise<unknown>): Promise<void> {
  writes += 1;
  await write(db, clock);
}

function draft(overrides: Partial<CaptureDraft> = {}): CaptureDraft {
  return {
    kind: "todo",
    title: "Send Sanne the agreement",
    notes: null,
    clientId: eastmoor,
    projectId: null,
    contactId: null,
    deadline: "2026-09-04",
    deadlineTime: null,
    checkinOn: null,
    checkinTime: null,
    ...overrides,
  };
}

async function saved(): Promise<Item[]> {
  return (await loadSnapshot(db)).items;
}

beforeEach(async () => {
  db = await createTestDb();
  clock = new ManualClock(START);
  eastmoor = await clients.create(db, clock, "Eastmoor");
  writes = 0;
});

describe("saving from the capture bar", () => {
  it("writes a todo with everything the bar worked out", async () => {
    const project = await projects.create(db, clock, eastmoor, "Ember");
    const person = await contacts.create(db, clock, { clientId: eastmoor, name: "Sanne" });

    const done = await commitCapture(
      draft({
        title: "  Send Sanne the agreement ",
        notes: " The signed copy ",
        projectId: project,
        contactId: person,
        deadline: "2026-09-04",
        deadlineTime: "15:00",
      }),
      act,
    );

    expect(done).toBe(true);
    expect(writes).toBe(1);
    const [item] = await saved();
    expect(item).toMatchObject({
      kind: "todo",
      title: "Send Sanne the agreement",
      notes: "The signed copy",
      clientId: eastmoor,
      projectId: project,
      contactId: person,
      deadline: "2026-09-04",
      deadlineTime: "15:00",
      status: "open",
      createdAt: START.toISOString(),
    });
  });

  it("writes an idea with no dates, even if the bar still held some", async () => {
    const done = await commitCapture(
      draft({
        kind: "idea",
        deadline: "2026-09-04",
        deadlineTime: "15:00",
        checkinOn: "2026-09-08",
        checkinTime: "10:00",
      }),
      act,
    );

    expect(done).toBe(true);
    const [item] = await saved();
    expect(item).toMatchObject({
      kind: "idea",
      ideaSince: "2026-09-03",
      deadline: null,
      deadlineTime: null,
      checkinOn: null,
      checkinTime: null,
    });
  });

  it("writes an idea that never had a deadline", async () => {
    expect(await commitCapture(draft({ kind: "idea", deadline: null }), act)).toBe(true);
    expect((await saved()).map((i) => i.kind)).toEqual(["idea"]);
  });

  it("writes a waiting-on sent today, with the check-in asked for", async () => {
    const done = await commitCapture(
      draft({ kind: "waiting", deadline: null, checkinOn: "2026-09-08", checkinTime: "10:00" }),
      act,
    );

    expect(done).toBe(true);
    const [item] = await saved();
    expect(item).toMatchObject({
      kind: "waiting",
      sentOn: "2026-09-03",
      checkinOn: "2026-09-08",
      checkinTime: "10:00",
      deadline: null,
    });
  });

  it("writes a waiting-on without a check-in when none was asked for", async () => {
    expect(await commitCapture(draft({ kind: "waiting", deadline: null }), act)).toBe(true);
    const [item] = await saved();
    expect([item.kind, item.checkinOn, item.checkinTime]).toEqual(["waiting", null, null]);
  });

  it("keeps a check-in off a todo and a deadline off a waiting-on", async () => {
    await commitCapture(draft({ checkinOn: "2026-09-08", checkinTime: "10:00" }), act);
    await commitCapture(
      draft({ kind: "waiting", deadline: "2026-09-04", deadlineTime: "15:00" }),
      act,
    );

    const [todo, waiting] = await saved();
    expect([todo.checkinOn, todo.checkinTime]).toEqual([null, null]);
    expect([waiting.deadline, waiting.deadlineTime]).toEqual([null, null]);
  });

  it("stores blank notes as none", async () => {
    await commitCapture(draft({ notes: "   " }), act);
    expect((await saved())[0].notes).toBeNull();
  });
});

describe("what the capture bar refuses", () => {
  it.each(["", "   ", "\n\t"])("saves nothing for the title %j", async (title) => {
    for (const kind of ["todo", "idea", "waiting"] as const) {
      expect(await commitCapture(draft({ kind, title }), act)).toBe(false);
    }
    expect(writes).toBe(0);
    expect(await saved()).toEqual([]);
  });

  it("saves no todo without a deadline", async () => {
    expect(await commitCapture(draft({ deadline: null }), act)).toBe(false);
    expect(await commitCapture(draft({ deadline: null, deadlineTime: "15:00" }), act)).toBe(false);
    expect(writes).toBe(0);
    expect(await saved()).toEqual([]);
  });

  it("does not claim success when the write fails", async () => {
    await expect(commitCapture(draft({ clientId: 999 }), act)).rejects.toThrow();
    expect(await saved()).toEqual([]);
  });

  it("makes exactly one write per save", async () => {
    await commitCapture(draft(), act);
    await commitCapture(draft({ kind: "idea", deadline: null }), act);
    expect(writes).toBe(2);
    expect(await saved()).toHaveLength(2);
  });
});
