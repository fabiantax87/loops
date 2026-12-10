import { beforeEach, describe, expect, it } from "vitest";
import type { IdeasOfDay } from "../domain/snapshot";
import { ManualClock } from "../lib/clock";
import { addDays, today } from "../lib/time";
import { createTestDb } from "../test/sqlite";
import type { SqlDriver } from "./driver";
import { clients, items, loadSnapshot, meta, settleIdeasOfDay } from "./repo";

let db: SqlDriver;
let clock: ManualClock;
let eastmoor: number;

/** Thursday 3 September 2026, 09:00 local. */
const MORNING = new Date(2026, 8, 3, 9, 0);

beforeEach(async () => {
  db = await createTestDb();
  clock = new ManualClock(MORNING);
  eastmoor = await clients.create(db, clock, "Eastmoor");
});

/** An idea written some days before this morning; the clock ends up back where it was. */
async function idea(title: string, daysAgo: number, startedDaysAgo?: number): Promise<number> {
  const now = clock.now();
  clock.set(new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 9, 0));
  const id = await items.create(db, clock, { clientId: eastmoor, kind: "idea", title });
  if (startedDaysAgo !== undefined) {
    clock.set(new Date(now.getFullYear(), now.getMonth(), now.getDate() - startedDaysAgo, 9, 0));
    await items.promote(db, clock, id);
    await items.demote(db, clock, id);
  }
  clock.set(now);
  return id;
}

function todo(deadline: string | null): Promise<number> {
  return items.create(db, clock, { clientId: eastmoor, kind: "todo", title: "Send it", deadline });
}

function waiting(checkinOn: string | null, checkinTime: string | null = null): Promise<number> {
  return items.create(db, clock, {
    clientId: eastmoor,
    kind: "waiting",
    title: "Legal on the addendum",
    checkinOn,
    checkinTime,
  });
}

async function settle(): Promise<IdeasOfDay | null> {
  await settleIdeasOfDay(db, clock);
  return (await loadSnapshot(db)).ideasOfDay;
}

describe("which ideas a quiet day chooses", () => {
  it("takes the three oldest, oldest first", async () => {
    const august = await idea("August thought", 30);
    await idea("Fresh thought", 2);
    const june = await idea("June thought", 80);
    await idea("Last week's thought", 7);
    const july = await idea("July thought", 60);

    expect(await settle()).toEqual({ day: "2026-09-03", ids: [june, july, august] });
  });

  it("puts ones once started ahead of older ones never touched", async () => {
    const june = await idea("June thought", 80);
    const july = await idea("July thought", 60);
    await idea("August thought", 30);
    const started = await idea("Once started", 5, 2);

    expect((await settle())?.ids).toEqual([started, june, july]);
  });

  it("orders the started ones by when they were picked up, earliest first", async () => {
    const recent = await idea("Picked up last week", 90, 7);
    const never = await idea("Never touched", 100);
    const longAgo = await idea("Picked up a month ago", 40, 30);
    const middle = await idea("Picked up a fortnight ago", 50, 14);
    await idea("Picked up yesterday", 95, 1);

    expect((await settle())?.ids).toEqual([longAgo, middle, recent]);
    expect((await loadSnapshot(db)).items.find((i) => i.id === never)?.status).toBe("open");
  });

  it("breaks a tie between ideas of the same day by which was written first", async () => {
    const a = await idea("First of the day", 10);
    const b = await idea("Second of the day", 10);
    const c = await idea("Third of the day", 10);
    await idea("Fourth of the day", 10);

    expect((await settle())?.ids).toEqual([a, b, c]);
  });

  it("takes what there is when there are fewer than three", async () => {
    const only = await idea("The only one", 4);
    const second = await idea("Written yesterday", 1);
    expect((await settle())?.ids).toEqual([only, second]);
  });

  it("passes over ideas that were closed, and everything that is not an idea", async () => {
    const dropped = await idea("Dropped", 90);
    await items.close(db, clock, dropped, "dropped");
    const kept = await idea("Kept", 10);
    await todo(addDays(today(clock), 5));
    await waiting(null);

    expect((await settle())?.ids).toEqual([kept]);
  });

  it("ranks a todo turned into an idea, its date taken off, by the day it was written", async () => {
    clock.set(new Date(2026, 6, 1, 9, 0));
    const wasTodo = await todo("2026-07-10");
    clock.set(MORNING);
    await items.demote(db, clock, wasTodo);
    await items.clearDate(db, clock, wasTodo);
    const older = await idea("Older", 90);
    const newer = await idea("Newer", 30);

    expect((await settle())?.ids).toEqual([older, wasTodo, newer]);
  });

  it("records an empty choice on a quiet day with no ideas at all", async () => {
    expect(await settle()).toEqual({ day: "2026-09-03", ids: [] });
  });
});

describe("a day with something dated chooses nothing", () => {
  beforeEach(async () => {
    await idea("June thought", 80);
  });

  it("holds back for a todo due today", async () => {
    await todo(today(clock));
    expect(await settle()).toBeNull();
  });

  it("holds back for a todo past its deadline", async () => {
    clock.advance({ days: -3 });
    await todo(today(clock));
    clock.advance({ days: 3 });
    expect(await settle()).toBeNull();
  });

  it("holds back for an idea dated today, and for one whose date has passed", async () => {
    const dated = await idea("Dated", 20);
    await items.reschedule(db, clock, dated, today(clock));
    expect(await settle()).toBeNull();

    await items.reschedule(db, clock, dated, addDays(today(clock), -4));
    expect(await settle()).toBeNull();
  });

  it("holds back for a late todo that was moved to Ideas", async () => {
    clock.advance({ days: -3 });
    const moved = await todo(today(clock));
    clock.advance({ days: 3 });
    await items.demote(db, clock, moved);
    expect(await settle()).toBeNull();
  });

  it("is not held back by an idea dated ahead, and does not choose it either", async () => {
    const ahead = await idea("Dated ahead", 200);
    await items.reschedule(db, clock, ahead, addDays(today(clock), 5));

    const chosen = await settle();
    expect(chosen?.ids).toHaveLength(1);
    expect(chosen?.ids).not.toContain(ahead);
  });

  it("holds back for a picked-up idea that has no deadline", async () => {
    const picked = await idea("Picked up", 20);
    await items.promote(db, clock, picked);
    expect(await settle()).toBeNull();
  });

  it("holds back for a check-in that arrives today, even one timed for later", async () => {
    await waiting(today(clock), "17:00");
    expect(await settle()).toBeNull();
  });

  it("holds back for a check-in that arrived days ago", async () => {
    clock.advance({ days: -6 });
    await waiting(addDays(today(clock), 2));
    clock.advance({ days: 6 });
    expect(await settle()).toBeNull();
  });

  it("is not held back by a deadline or a check-in that is still ahead", async () => {
    await todo(addDays(today(clock), 1));
    await waiting(addDays(today(clock), 1));
    expect((await settle())?.ids).toHaveLength(1);
  });

  it("is not held back by a waiting-on with no check-in", async () => {
    await waiting(null);
    expect((await settle())?.ids).toHaveLength(1);
  });

  it("is not held back by dated work that is already closed", async () => {
    await items.close(db, clock, await todo(today(clock)), "done");
    await items.close(db, clock, await waiting(today(clock)), "replied");
    expect((await settle())?.ids).toHaveLength(1);
  });

  it("chooses later the same day, once the dated work is out of the way", async () => {
    const due = await todo(today(clock));
    expect(await settle()).toBeNull();

    clock.advance({ hours: 4 });
    await items.close(db, clock, due, "done");

    expect((await settle())?.ids).toHaveLength(1);
  });
});

describe("the choice is made once a day", () => {
  it("is the same after a restart", async () => {
    await idea("June thought", 80);
    await idea("July thought", 60);
    const chosen = await settle();

    clock.advance({ hours: 6 });
    expect(await settle()).toEqual(chosen);
    expect(await settle()).toEqual(chosen);
    expect(await meta.get(db, "ideas_of_day")).toBe(JSON.stringify(chosen));
  });

  it("does not let an idea captured later push its way in", async () => {
    const june = await idea("June thought", 80);
    const july = await idea("July thought", 60);
    const august = await idea("August thought", 30);
    await settle();

    clock.advance({ hours: 2 });
    await idea("Older than all of them", 200);
    await idea("Once started", 10, 3);

    expect((await settle())?.ids).toEqual([june, july, august]);
  });

  it("is not filled up later when the morning found fewer than three", async () => {
    const only = await idea("The only one", 4);
    await settle();
    await items.create(db, clock, { clientId: eastmoor, kind: "idea", title: "Thought of at lunch" });
    expect((await settle())?.ids).toEqual([only]);
  });

  it("survives a deadline captured at noon", async () => {
    const june = await idea("June thought", 80);
    await settle();

    clock.advance({ hours: 3 });
    await todo(today(clock));
    await waiting(today(clock));

    expect(await settle()).toEqual({ day: "2026-09-03", ids: [june] });
  });

  it("keeps listing an idea that was picked up or dropped during the day", async () => {
    const june = await idea("June thought", 80);
    const july = await idea("July thought", 60);
    const august = await idea("August thought", 30);
    await idea("Fresh thought", 2);
    await settle();

    await items.promote(db, clock, june);
    await items.close(db, clock, july, "dropped");

    expect((await settle())?.ids).toEqual([june, july, august]);
  });

  it("holds until the last minute of the day", async () => {
    const june = await idea("June thought", 80);
    await settle();
    clock.set(new Date(2026, 8, 3, 23, 59));
    await idea("A late thought, older on paper", 300);
    expect(await settle()).toEqual({ day: "2026-09-03", ids: [june] });
  });
});

describe("the next day", () => {
  it("chooses afresh just after midnight", async () => {
    const june = await idea("June thought", 80);
    const july = await idea("July thought", 60);
    const august = await idea("August thought", 30);
    const fresh = await idea("Fresh thought", 2);
    await settle();
    await items.close(db, clock, june, "dropped");

    clock.set(new Date(2026, 8, 4, 0, 5));

    expect(await settle()).toEqual({ day: "2026-09-04", ids: [july, august, fresh] });
  });

  it("leaves yesterday's choice on file, dated yesterday, when today has dated work", async () => {
    const june = await idea("June thought", 80);
    await settle();
    await todo(addDays(today(clock), 1));

    clock.advance({ days: 1 });

    expect(await settle()).toEqual({ day: "2026-09-03", ids: [june] });
  });

  it("puts an idea picked up and put back yesterday first in line", async () => {
    await idea("June thought", 80);
    const fresh = await idea("Fresh thought", 2);
    await idea("July thought", 60);
    await idea("August thought", 30);
    await settle();
    await items.promote(db, clock, fresh);
    await items.demote(db, clock, fresh);

    clock.advance({ days: 1 });

    expect((await settle())?.ids[0]).toBe(fresh);
  });

  it("chooses again across a month end and a year end", async () => {
    clock.set(new Date(2026, 11, 31, 9, 0));
    const a = await idea("A thought", 20);
    expect(await settle()).toEqual({ day: "2026-12-31", ids: [a] });

    clock.advance({ days: 1 });
    expect(await settle()).toEqual({ day: "2027-01-01", ids: [a] });
  });
});
