import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { SqlDriver } from "../db/driver";
import { clients, items, loadSnapshot, meta } from "../db/repo";
import { emptySnapshot } from "../domain/snapshot";
import { ManualClock } from "../lib/clock";
import { createTestDb } from "../test/sqlite";
import { StoreProvider, useSnapshot, useStore } from "./store";

/*
 * No DOM here: the provider is rendered once to a string, which runs the hook
 * bodies but no effects. That is enough to reach what the store hands out on
 * its first render, and to call `act` and `reload` against a real database —
 * what they then do to React state is out of reach and not checked.
 */

type Store = ReturnType<typeof useStore>;

let db: SqlDriver;
let clock: ManualClock;

beforeEach(async () => {
  db = await createTestDb();
  clock = new ManualClock(new Date(2026, 8, 3, 9, 0));
});

function firstRender(): Store {
  let seen: Store | undefined;
  function Probe() {
    seen = useStore();
    return null;
  }
  renderToString(createElement(StoreProvider, { db, clock, children: createElement(Probe) }));
  return seen!;
}

describe("the store outside its provider", () => {
  it("refuses to be read, by either hook", () => {
    function ReadsStore() {
      useStore();
      return null;
    }
    function ReadsSnapshot() {
      useSnapshot();
      return null;
    }
    expect(() => renderToString(createElement(ReadsStore))).toThrow("useStore outside StoreProvider");
    expect(() => renderToString(createElement(ReadsSnapshot))).toThrow("useStore outside StoreProvider");
  });
});

describe("the store's first render", () => {
  it("is the empty snapshot, still loading, with the database it was given", () => {
    const store = firstRender();
    expect(store.snapshot).toBe(emptySnapshot);
    expect(store.loading).toBe(true);
    expect(store.db).toBe(db);
  });

  it("hands the same snapshot to useSnapshot", () => {
    let seen: unknown;
    function Probe() {
      seen = useSnapshot();
      return null;
    }
    renderToString(createElement(StoreProvider, { db, clock, children: createElement(Probe) }));
    expect(seen).toBe(emptySnapshot);
  });
});

describe("a write through the store", () => {
  it("runs against the database and the clock the provider was given", async () => {
    const store = firstRender();
    let handed: unknown[] = [];

    await store.act(async (...args) => {
      handed = args;
      await clients.create(args[0], args[1], "Eastmoor");
    });

    expect(handed).toEqual([db, clock]);
    expect((await loadSnapshot(db)).clients.map((c) => c.name)).toEqual(["Eastmoor"]);
  });

  it("settles the day's ideas once the write is in", async () => {
    const store = firstRender();

    await store.act(async (d, c) => {
      const client = await clients.create(d, c, "Eastmoor");
      await items.create(d, c, { clientId: client, kind: "idea", title: "A thought" });
    });

    const { items: all, ideasOfDay } = await loadSnapshot(db);
    expect(ideasOfDay).toEqual({ day: "2026-09-03", ids: [all[0].id] });
  });

  it("passes a failed write on to whoever asked, and takes the next one", async () => {
    const store = firstRender();

    await expect(
      store.act(async () => {
        throw new Error("disk full");
      }),
    ).rejects.toThrow("disk full");

    await store.act((d, c) => clients.create(d, c, "Eastmoor"));
    expect((await loadSnapshot(db)).clients).toHaveLength(1);
  });

  it("takes one write after another", async () => {
    const store = firstRender();
    await store.act((d, c) => clients.create(d, c, "Eastmoor"));
    await store.act((d, c) => clients.create(d, c, "Kestrel"));
    expect((await loadSnapshot(db)).clients.map((c) => c.name)).toEqual(["Eastmoor", "Kestrel"]);
  });
});

describe("a reload", () => {
  it("settles the day's ideas without any write", async () => {
    const client = await clients.create(db, clock, "Eastmoor");
    const idea = await items.create(db, clock, { clientId: client, kind: "idea", title: "A thought" });
    const store = firstRender();
    expect(await meta.get(db, "ideas_of_day")).toBeNull();

    await store.reload();

    expect((await loadSnapshot(db)).ideasOfDay).toEqual({ day: "2026-09-03", ids: [idea] });
  });
});
