import { beforeEach, describe, expect, it } from "vitest";
import { ManualClock } from "../lib/clock";
import { addDays, today } from "../lib/time";
import type { SqlDriver } from "../db/driver";
import { clients, items, loadSnapshot, projects } from "../db/repo";
import { createTestDb } from "../test/sqlite";
import { boardMove, buildBoard, type BoardModel } from "./board";
import type { Item, ItemKind } from "./types";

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

function add(kind: ItemKind, title: string, extra: Partial<Parameters<typeof items.create>[2]> = {}) {
  return items.create(db, clock, {
    clientId: eastmoor,
    kind,
    title,
    ...(kind === "todo" ? { deadline: today(clock) } : {}),
    ...extra,
  });
}

async function board(clientId: number | null = null): Promise<BoardModel> {
  return buildBoard(await loadSnapshot(db), clock, clientId);
}

function titles(model: BoardModel, kind: ItemKind): string[] {
  return model.columns.find((c) => c.kind === kind)!.cards.map((c) => c.item.title);
}

async function item(id: number): Promise<Item> {
  return (await loadSnapshot(db)).items.find((i) => i.id === id)!;
}

describe("the board", () => {
  it("holds every open item, whatever its date, one column per kind", async () => {
    await add("todo", "Far off", { deadline: addDays(today(clock), 90) });
    await add("todo", "Slipped", { deadline: addDays(today(clock), -2) });
    await add("idea", "Someday");
    await add("waiting", "Their answer");
    const closed = await add("todo", "Finished");
    await items.close(db, clock, closed, "done");

    const model = await board();
    expect(model.columns.map((c) => c.kind)).toEqual(["idea", "todo", "waiting"]);
    expect(titles(model, "todo")).toEqual(["Slipped", "Far off"]);
    expect(titles(model, "idea")).toEqual(["Someday"]);
    expect(titles(model, "waiting")).toEqual(["Their answer"]);
    expect(model.total).toBe(4);
  });

  it("puts what wants attention first in each column", async () => {
    await add("todo", "Next week", { deadline: addDays(today(clock), 7) });
    await add("todo", "Today");
    await add("todo", "Late", { deadline: addDays(today(clock), -1) });
    await add("waiting", "No check-in");
    await add("waiting", "Later", { checkinOn: addDays(today(clock), 5) });
    await add("waiting", "Chase now", { checkinOn: addDays(today(clock), -1) });

    const model = await board();
    expect(titles(model, "todo")).toEqual(["Late", "Today", "Next week"]);
    expect(titles(model, "waiting")).toEqual(["Chase now", "Later", "No check-in"]);
  });

  it("is red only for a todo past its deadline, amber only for a check-in that arrived", async () => {
    await add("todo", "Late", { deadline: addDays(today(clock), -1) });
    await add("todo", "Today");
    await add("waiting", "Chase now", { checkinOn: addDays(today(clock), -1) });
    await add("waiting", "Later", { checkinOn: addDays(today(clock), 5) });
    await add("idea", "Someday");

    const cards = (await board()).columns.flatMap((c) => c.cards);
    const tone = (title: string) => cards.find((c) => c.item.title === title)!.fact?.tone;
    expect(tone("Late")).toBe("red");
    expect(tone("Chase now")).toBe("amber");
    expect(tone("Today")).toBe("grey");
    expect(tone("Later")).toBe("grey");
    expect(tone("Someday")).toBe("grey");
    expect(cards.filter((c) => c.critical).map((c) => c.item.title)).toEqual(["Late"]);
  });

  it("narrows to one client, and stops naming it on the cards", async () => {
    const ember = await projects.create(db, clock, eastmoor, "Eastmoor Ember");
    await add("todo", "Ours", { projectId: ember });
    await add("todo", "Theirs", { clientId: kestrel });

    const all = await board();
    expect(titles(all, "todo")).toEqual(["Ours", "Theirs"]);
    expect(all.columns[1].cards[0].where).toBe("Eastmoor · Ember");

    const one = await board(eastmoor);
    expect(titles(one, "todo")).toEqual(["Ours"]);
    expect(one.columns[1].cards[0].where).toBe("Ember");
    expect(one.total).toBe(1);
  });
});

describe("dropping a card", () => {
  it("does nothing on its own column", async () => {
    const todo = await item(await add("todo", "Stay"));
    expect(boardMove(todo, "todo")).toBeNull();
  });

  it("maps every move between columns onto a write", async () => {
    const todo = await item(await add("todo", "T"));
    const idea = await item(await add("idea", "I"));
    const waiting = await item(await add("waiting", "W"));

    expect(boardMove(idea, "todo")).toEqual({ write: "promote", asks: null });
    expect(boardMove(todo, "idea")).toEqual({ write: "demote", asks: null });
    expect(boardMove(waiting, "idea")).toEqual({ write: "demote", asks: null });
    expect(boardMove(waiting, "todo")).toEqual({ write: "myMove", asks: "deadline" });
    expect(boardMove(todo, "waiting")).toEqual({ write: "theirMove", asks: "checkin" });
    expect(boardMove(idea, "waiting")).toEqual({ write: "theirMove", asks: "checkin" });
  });

  it("closes on the done lane — a waiting-on as replied, the rest as done", async () => {
    const todo = await item(await add("todo", "T"));
    const idea = await item(await add("idea", "I"));
    const waiting = await item(await add("waiting", "W"));

    expect(boardMove(todo, "done")).toEqual({ write: "close", outcome: "done", asks: null });
    expect(boardMove(idea, "done")).toEqual({ write: "close", outcome: "done", asks: null });
    expect(boardMove(waiting, "done")).toEqual({ write: "close", outcome: "replied", asks: null });
  });
});

describe("their move", () => {
  it("turns a todo into a waiting-on sent today, with no deadline left", async () => {
    const id = await add("todo", "Send the contract", { deadlineTime: "15:00" });
    await items.theirMove(db, clock, id);

    const after = await item(id);
    expect(after.kind).toBe("waiting");
    expect(after.sentOn).toBe(today(clock));
    expect(after.deadline).toBeNull();
    expect(after.deadlineTime).toBeNull();
    expect(after.checkinOn).toBeNull();
  });

  it("takes a check-in along, and works from an idea too", async () => {
    const id = await add("idea", "Ask about the logo");
    const friday = addDays(today(clock), 1);
    await items.theirMove(db, clock, id, friday, "10:00");

    const after = await item(id);
    expect(after.kind).toBe("waiting");
    expect(after.checkinOn).toBe(friday);
    expect(after.checkinTime).toBe("10:00");
  });

  it("starts the chasing from nothing when it goes round again", async () => {
    const id = await add("waiting", "Budget sign-off", { checkinOn: today(clock) });
    await items.chase(db, clock, id);
    await items.myMove(db, clock, id, today(clock));
    await items.theirMove(db, clock, id);

    const after = await item(id);
    expect(after.chaseCount).toBe(0);
    expect(after.lastChasedOn).toBeNull();
  });

  it("can be put back with the ideas, leaving no check-in behind", async () => {
    const id = await add("waiting", "Maybe later", {
      checkinOn: addDays(today(clock), 3),
      checkinTime: "09:00",
    });
    await items.demote(db, clock, id);

    const after = await item(id);
    expect(after.kind).toBe("idea");
    expect(after.checkinOn).toBeNull();
    expect(after.checkinTime).toBeNull();
  });
});

describe("an idea given a date, on the board", () => {
  async function datedIdea(title: string, deadline: string): Promise<number> {
    const id = await add("idea", title, { clientId: eastmoor });
    await items.reschedule(db, clock, id, deadline);
    return id;
  }
  const cardOf = (model: BoardModel, title: string) =>
    model.columns.flatMap((c) => c.cards).find((c) => c.item.title === title)!;

  it("stays in the Ideas column, red and first when its date has passed", async () => {
    await add("idea", "Old thought", { clientId: eastmoor });
    await datedIdea("Late idea", addDays(today(clock), -2));
    await add("todo", "Late todo", { clientId: eastmoor, deadline: addDays(today(clock), -2) });

    const model = await board();
    expect(titles(model, "idea")).toEqual(["Late idea", "Old thought"]);
    expect(titles(model, "todo")).toEqual(["Late todo"]);
    const [idea, todo] = [cardOf(model, "Late idea"), cardOf(model, "Late todo")];
    expect(idea.critical).toBe(true);
    // The same fact and the same red a todo with that date gets.
    expect(idea.fact).toEqual(todo.fact);
    expect(idea.fact).toEqual({ text: "2 days past", tone: "red" });
  });

  it("says its day in grey before it is late, and is not critical", async () => {
    await datedIdea("Today's idea", today(clock));
    await datedIdea("Later idea", addDays(today(clock), 4));

    const model = await board();
    expect(cardOf(model, "Today's idea")).toMatchObject({
      critical: false,
      fact: { text: "today", tone: "grey" },
    });
    expect(cardOf(model, "Later idea")).toMatchObject({ critical: false, fact: { tone: "grey" } });
    expect(cardOf(model, "Later idea").fact?.text).not.toContain("noted");
  });

  it("says when it was noted, as before, without a date", async () => {
    await add("idea", "Someday", { clientId: eastmoor });
    expect(cardOf(await board(), "Someday")).toMatchObject({
      critical: false,
      fact: { text: "noted 3 September", tone: "grey" },
    });
  });

  it("keeps its date carried to Ideas and back to Todos", async () => {
    const id = await add("todo", "Slipped", {
      clientId: eastmoor,
      deadline: addDays(today(clock), -2),
      deadlineTime: "10:00",
    });

    await items.demote(db, clock, id);
    let model = await board();
    expect(titles(model, "idea")).toEqual(["Slipped"]);
    expect(cardOf(model, "Slipped")).toMatchObject({
      critical: true,
      fact: { text: "2 days past", tone: "red" },
    });

    expect(boardMove(await item(id), "todo")).toEqual({ write: "promote", asks: null });
    await items.promote(db, clock, id);
    model = await board();
    expect(titles(model, "todo")).toEqual(["Slipped"]);
    const back = await item(id);
    expect([back.deadline, back.deadlineTime]).toEqual([addDays(today(clock), -2), "10:00"]);
  });
});
