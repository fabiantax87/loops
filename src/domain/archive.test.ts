import { beforeEach, describe, expect, it } from "vitest";
import { ManualClock } from "../lib/clock";
import { today } from "../lib/time";
import type { SqlDriver } from "../db/driver";
import { clients, items, loadSnapshot, projects } from "../db/repo";
import { createTestDb } from "../test/sqlite";
import { buildArchive } from "./archive";

let db: SqlDriver;
let clock: ManualClock;
let eastmoor: number;
let kestrel: number;

beforeEach(async () => {
  db = await createTestDb();
  // Thursday 3 September 2026, 09:00 local.
  clock = new ManualClock(new Date(2026, 8, 3, 9, 0));
  eastmoor = await clients.create(db, clock, "Eastmoor");
  kestrel = await clients.create(db, clock, "Kestrel");
});

/** Makes a todo and closes it at the clock's current moment. */
async function closed(
  title: string,
  outcome: "done" | "replied" | "dropped" = "done",
  clientId = eastmoor,
  projectId: number | null = null,
) {
  const id = await items.create(db, clock, {
    clientId,
    projectId,
    kind: "todo",
    title,
    deadline: today(clock),
  });
  await items.close(db, clock, id, outcome);
  return id;
}

async function archive(clientId: number | null = null) {
  return buildArchive(await loadSnapshot(db), clock, clientId);
}

describe("the archive", () => {
  it("is empty until something is put down", async () => {
    await items.create(db, clock, { clientId: eastmoor, kind: "idea", title: "Still open" });
    const model = await archive();
    expect(model.total).toBe(0);
    expect(model.groups).toEqual([]);
  });

  it("lists what was closed, newest first, with how it left", async () => {
    await closed("First", "done");
    clock.set(new Date(2026, 8, 3, 10, 0));
    await closed("Second", "dropped");
    clock.set(new Date(2026, 8, 3, 11, 0));
    await closed("Third", "replied");

    const model = await archive();
    expect(model.total).toBe(3);
    expect(model.groups).toHaveLength(1);
    expect(model.groups[0].label).toBe("This week");
    expect(model.groups[0].rows.map((r) => [r.item.title, r.verb])).toEqual([
      ["Third", "replied"],
      ["Second", "dropped"],
      ["First", "done"],
    ]);
    expect(model.groups[0].rows[0].when).toBe("3 Sept");
  });

  it("groups older closures by month, and names the year once it differs", async () => {
    clock.set(new Date(2025, 11, 10, 9, 0));
    await closed("Last year");
    clock.set(new Date(2026, 7, 5, 9, 0));
    await closed("In August");
    clock.set(new Date(2026, 8, 3, 9, 0));
    await closed("Just now");

    const model = await archive();
    expect(model.groups.map((g) => g.label)).toEqual(["This week", "August", "December 2025"]);
    expect(model.groups.map((g) => g.rows[0].item.title)).toEqual([
      "Just now",
      "In August",
      "Last year",
    ]);
  });

  it("narrows to one client, and says where each item lived", async () => {
    const ember = await projects.create(db, clock, eastmoor, "Ember");
    await closed("Ours", "done", eastmoor, ember);
    await closed("Theirs", "done", kestrel);

    const all = await archive();
    expect(all.total).toBe(2);

    const one = await archive(eastmoor);
    expect(one.total).toBe(1);
    expect(one.groups[0].rows[0].item.title).toBe("Ours");
    expect(one.groups[0].rows[0].where).toBe("Eastmoor · Ember");
  });

  it("shows the forty most recent but counts them all", async () => {
    for (let n = 0; n < 43; n++) await closed(`Item ${n}`);
    const model = await archive();
    expect(model.total).toBe(43);
    expect(model.groups.reduce((sum, g) => sum + g.rows.length, 0)).toBe(40);
  });
});
