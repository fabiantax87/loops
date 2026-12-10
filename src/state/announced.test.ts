import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlDriver } from "../db/driver";
import { meta } from "../db/repo";
import { createTestDb } from "../test/sqlite";
import { type AnnouncedRef, NOTIFIED_KEY, loadAnnounced, persistAnnounced } from "./announced";

let db: SqlDriver;
let ref: AnnouncedRef;

/** How often the stored keys were read. */
function reads(spy: { mock: { calls: unknown[][] } }): number {
  return spy.mock.calls.filter((call) => String(call[0]).includes("app_meta")).length;
}

beforeEach(async () => {
  db = await createTestDb();
  ref = { current: null };
});

describe("what has already been announced", () => {
  it("two callers at once both see the stored keys, and the store is read once", async () => {
    await meta.set(db, NOTIFIED_KEY, JSON.stringify(["7:2026-09-07", "due:3:2026-09-03T15:00"]));
    const select = vi.spyOn(db, "select");

    // Started in the same tick, as the check-in and the deadline announcers are.
    const first = loadAnnounced(ref, db);
    const second = loadAnnounced(ref, db);
    const [a, b] = await Promise.all([first, second]);

    expect([...a]).toEqual(["7:2026-09-07", "due:3:2026-09-03T15:00"]);
    expect(b.has("due:3:2026-09-03T15:00")).toBe(true);
    // One set between them: what one announcer adds, the other sees.
    expect(b).toBe(a);
    expect(reads(select)).toBe(1);
  });

  it("is not read again later in the same run", async () => {
    await meta.set(db, NOTIFIED_KEY, JSON.stringify(["7:2026-09-07"]));
    const select = vi.spyOn(db, "select");

    const first = await loadAnnounced(ref, db);
    first.add("8:2026-09-08");
    const later = await loadAnnounced(ref, db);

    expect([...later]).toEqual(["7:2026-09-07", "8:2026-09-08"]);
    expect(reads(select)).toBe(1);
  });

  it("starts empty when nothing was ever said", async () => {
    expect((await loadAnnounced(ref, db)).size).toBe(0);
  });

  it("tries again after a read that failed, rather than calling it empty", async () => {
    await meta.set(db, NOTIFIED_KEY, JSON.stringify(["7:2026-09-07"]));
    const select = vi.spyOn(db, "select").mockRejectedValueOnce(new Error("database is locked"));

    const first = loadAnnounced(ref, db);
    const second = loadAnnounced(ref, db);
    await expect(first).rejects.toThrow("database is locked");
    await expect(second).rejects.toThrow("database is locked");

    expect([...(await loadAnnounced(ref, db))]).toEqual(["7:2026-09-07"]);
    expect(reads(select)).toBe(2);
  });

  it("survives a restart: what one run saved, the next run loads", async () => {
    const seen = await loadAnnounced(ref, db);
    seen.add("due:3:2026-09-03T15:00");
    await persistAnnounced(seen, db);

    const nextRun: AnnouncedRef = { current: null };
    expect([...(await loadAnnounced(nextRun, db))]).toEqual(["due:3:2026-09-03T15:00"]);
  });

  it("keeps the newest two hundred keys", async () => {
    const many = new Set(Array.from({ length: 205 }, (_, n) => `k${n}`));
    await persistAnnounced(many, db);
    const stored = JSON.parse((await meta.get(db, NOTIFIED_KEY)) as string) as string[];
    expect(stored).toHaveLength(200);
    expect([stored[0], stored[199]]).toEqual(["k5", "k204"]);
  });
});
