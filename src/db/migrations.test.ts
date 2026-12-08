import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb, emptyTestDb } from "../test/sqlite";
import type { SqlDriver } from "./driver";
import { MIGRATIONS, applyMigrations } from "./migrations";

const AT = "2026-08-01T09:00:00.000Z";

let db: SqlDriver;
let client: number;

async function insert(table: string, fields: Record<string, unknown>): Promise<number> {
  const keys = Object.keys(fields);
  const { lastInsertId } = await db.execute(
    `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`,
    keys.map((k) => fields[k]),
  );
  return lastInsertId;
}

function insertItem(fields: Record<string, unknown>): Promise<number> {
  return insert("items", {
    client_id: client,
    kind: "todo",
    title: "Send the estimate",
    deadline: "2026-09-05",
    created_at: AT,
    updated_at: AT,
    ...fields,
  });
}

function update(id: number, set: string): Promise<unknown> {
  return db.execute(`UPDATE items SET ${set} WHERE id = ?`, [id]);
}

async function count(table: string): Promise<number> {
  return (await db.select<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))[0].n;
}

beforeEach(async () => {
  db = await createTestDb();
  client = await insert("clients", { name: "Ravel", created_at: AT });
});

describe("the migration list", () => {
  it("is numbered from one without gaps or repeats, each with a name and a script", () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(MIGRATIONS.map((_, index) => index + 1));
    for (const migration of MIGRATIONS) {
      expect(migration.name.trim()).not.toBe("");
      expect(migration.sql.trim()).not.toBe("");
    }
  });

  it("has an entry for every file in src-tauri/migrations", () => {
    const files = Object.keys(import.meta.glob("../../src-tauri/migrations/*.sql"));
    expect(MIGRATIONS).toHaveLength(files.length);
  });
});

describe("applying migrations", () => {
  it("runs every one on an empty database, in order, and writes each down", async () => {
    const fresh = emptyTestDb();
    await expect(applyMigrations(fresh)).resolves.toEqual(MIGRATIONS.map((m) => m.version));

    const recorded = await fresh.select<{ version: number; name: string; applied_at: string }>(
      "SELECT version, name, applied_at FROM _loops_migrations ORDER BY version",
    );
    expect(recorded.map((r) => [r.version, r.name])).toEqual(MIGRATIONS.map((m) => [m.version, m.name]));
    for (const row of recorded) expect(new Date(row.applied_at).toISOString()).toBe(row.applied_at);
  });

  it("picks up where an older database left off, keeping what was in it", async () => {
    const old = emptyTestDb();
    await old.execute(
      "CREATE TABLE _loops_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
    );
    const shipped = MIGRATIONS.slice(0, 8);
    for (const migration of shipped) {
      await old.executeScript(migration.sql);
      await old.execute("INSERT INTO _loops_migrations (version, name, applied_at) VALUES (?, ?, ?)", [
        migration.version,
        migration.name,
        AT,
      ]);
    }
    await old.execute("INSERT INTO clients (name, created_at) VALUES ('Ravel', ?)", [AT]);
    await old.execute(
      `INSERT INTO items (client_id, kind, title, deadline, created_at, updated_at)
       VALUES (1, 'todo', 'Send the estimate', '2026-09-05', ?, ?)`,
      [AT, AT],
    );

    await expect(applyMigrations(old)).resolves.toEqual(MIGRATIONS.slice(8).map((m) => m.version));

    const rows = await old.select<{ title: string; pull_key: string | null; leading: number }>(
      "SELECT i.title, i.pull_key, c.leading FROM items i JOIN clients c ON c.id = i.client_id",
    );
    expect(rows).toEqual([{ title: "Send the estimate", pull_key: null, leading: 0 }]);
  });

  it("stops at a migration that fails and does not write it down", async () => {
    const broken = emptyTestDb();
    await broken.executeScript("CREATE TABLE items (id INTEGER PRIMARY KEY)");

    await expect(applyMigrations(broken)).rejects.toThrow();

    const recorded = await broken.select<{ version: number }>(
      "SELECT version FROM _loops_migrations ORDER BY version",
    );
    expect(recorded.map((r) => r.version)).toEqual([1, 2, 3, 4]);
  });

  it("empties the old scratch keys when loops become items", async () => {
    const old = emptyTestDb();
    for (const migration of MIGRATIONS.slice(0, 4)) await old.executeScript(migration.sql);
    await old.execute("INSERT INTO app_meta (key, value) VALUES ('rotation_cursor', '7')");

    await old.executeScript(MIGRATIONS[4].sql);

    expect(await old.select("SELECT * FROM app_meta")).toEqual([]);
  });
});

describe("the schema keeps the kind rules", () => {
  it("an idea has no deadline, on the way in or afterwards", async () => {
    await expect(insertItem({ kind: "idea", deadline: "2026-09-05" })).rejects.toThrow();
    const idea = await insertItem({ kind: "idea", deadline: null, idea_since: "2026-06-14" });
    await expect(update(idea, "deadline = '2026-09-05'")).rejects.toThrow();
  });

  it("an idea has no check-in, on the way in or afterwards", async () => {
    await expect(
      insertItem({ kind: "idea", deadline: null, checkin_on: "2026-09-05" }),
    ).rejects.toThrow();
    const idea = await insertItem({ kind: "idea", deadline: null });
    await expect(update(idea, "checkin_on = '2026-09-05'")).rejects.toThrow();
  });

  it("a todo cannot become an idea while it still has its deadline", async () => {
    const todo = await insertItem({});
    await expect(update(todo, "kind = 'idea'")).rejects.toThrow();
    await expect(update(todo, "kind = 'idea', deadline = NULL")).resolves.toBeDefined();
  });

  it("a waiting-on cannot become an idea while it still has its check-in", async () => {
    const waiting = await insertItem({
      kind: "waiting",
      deadline: null,
      sent_on: "2026-08-01",
      checkin_on: "2026-08-08",
    });
    await expect(update(waiting, "kind = 'idea'")).rejects.toThrow();
    await expect(update(waiting, "kind = 'idea', checkin_on = NULL")).resolves.toBeDefined();
  });

  it("a todo needs a deadline or the day it was picked up", async () => {
    await expect(insertItem({ deadline: null })).rejects.toThrow();
    await expect(insertItem({ deadline: null, started_on: "2026-08-01" })).resolves.toBeGreaterThan(0);
    await expect(insertItem({ started_on: "2026-08-01" })).resolves.toBeGreaterThan(0);
  });

  it("a plain todo cannot lose its deadline, but a picked-up one can", async () => {
    const plain = await insertItem({});
    await expect(update(plain, "deadline = NULL")).rejects.toThrow();

    const picked = await insertItem({ started_on: "2026-08-01" });
    await expect(update(picked, "deadline = NULL")).resolves.toBeDefined();
  });

  it("an idea cannot become a todo with neither a deadline nor a picked-up day", async () => {
    const idea = await insertItem({ kind: "idea", deadline: null });
    await expect(update(idea, "kind = 'todo'")).rejects.toThrow();
    await expect(update(idea, "kind = 'todo', started_on = '2026-08-03'")).resolves.toBeDefined();
  });

  it("a waiting-on knows the day it was sent", async () => {
    await expect(insertItem({ kind: "waiting", deadline: null })).rejects.toThrow();
    await expect(
      insertItem({ kind: "waiting", deadline: null, checkin_on: "2026-08-08" }),
    ).rejects.toThrow();
    const waiting = await insertItem({ kind: "waiting", deadline: null, sent_on: "2026-08-01" });
    await expect(update(waiting, "sent_on = NULL")).rejects.toThrow();
  });

  it("a todo cannot become a waiting-on without the day it was sent", async () => {
    const todo = await insertItem({});
    await expect(update(todo, "kind = 'waiting', deadline = NULL")).rejects.toThrow();
    await expect(
      update(todo, "kind = 'waiting', deadline = NULL, sent_on = '2026-08-03'"),
    ).resolves.toBeDefined();
  });

  it("knows three kinds and no others", async () => {
    for (const kind of ["someday", "TODO", ""]) {
      await expect(insertItem({ kind })).rejects.toThrow();
    }
    await expect(insertItem({ kind: null })).rejects.toThrow();
  });
});

describe("how an item ends", () => {
  const closed = { status: "closed", outcome: "done", closed_at: "2026-08-27T16:00:00.000Z" };

  it("a closed item needs both an outcome and the moment it closed", async () => {
    await expect(insertItem({ ...closed, outcome: null })).rejects.toThrow();
    await expect(insertItem({ ...closed, closed_at: null })).rejects.toThrow();
    await expect(insertItem(closed)).resolves.toBeGreaterThan(0);
  });

  it("an open item has neither", async () => {
    await expect(insertItem({ outcome: "done" })).rejects.toThrow();
    await expect(insertItem({ closed_at: closed.closed_at })).rejects.toThrow();
    await expect(insertItem({ outcome: "done", closed_at: closed.closed_at })).rejects.toThrow();
  });

  it("cannot be closed or reopened by halves", async () => {
    const id = await insertItem({});
    await expect(update(id, "status = 'closed'")).rejects.toThrow();
    await expect(update(id, "status = 'closed', outcome = 'done'")).rejects.toThrow();
    await expect(
      update(id, `status = 'closed', outcome = 'done', closed_at = '${closed.closed_at}'`),
    ).resolves.toBeDefined();
    await expect(update(id, "status = 'open'")).rejects.toThrow();
    await expect(update(id, "status = 'open', outcome = NULL")).rejects.toThrow();
    await expect(
      update(id, "status = 'open', outcome = NULL, closed_at = NULL"),
    ).resolves.toBeDefined();
  });

  it("ends as done, replied or dropped and nothing else", async () => {
    for (const outcome of ["done", "replied", "dropped"]) {
      await expect(insertItem({ ...closed, outcome })).resolves.toBeGreaterThan(0);
    }
    for (const outcome of ["superseded", "deleted", ""]) {
      await expect(insertItem({ ...closed, outcome })).rejects.toThrow();
    }
  });

  it("is open or closed and nothing else", async () => {
    await expect(insertItem({ status: "snoozed" })).rejects.toThrow();
    await expect(insertItem({ ...closed, status: "archived" })).rejects.toThrow();
  });
});

describe("what an item must have", () => {
  it("a title, a client, and both timestamps", async () => {
    await expect(insertItem({ title: null })).rejects.toThrow();
    await expect(insertItem({ client_id: null })).rejects.toThrow();
    await expect(insertItem({ created_at: null })).rejects.toThrow();
    await expect(insertItem({ updated_at: null })).rejects.toThrow();
  });

  it("starts open, unchased, and with nothing optional set", async () => {
    const id = await insertItem({});
    const [row] = await db.select<Record<string, unknown>>("SELECT * FROM items WHERE id = ?", [id]);
    expect(row).toMatchObject({
      status: "open",
      chase_count: 0,
      outcome: null,
      closed_at: null,
      project_id: null,
      contact_id: null,
      notes: null,
      deadline_time: null,
      checkin_time: null,
      duration_minutes: null,
      pull_key: null,
    });
  });

  it("cannot point at a project or a contact that does not exist", async () => {
    await expect(insertItem({ project_id: 999 })).rejects.toThrow();
    await expect(insertItem({ contact_id: 999 })).rejects.toThrow();
  });
});

describe("clients, projects and contacts", () => {
  it("a client needs a name and starts as one you do not lead", async () => {
    await expect(insert("clients", { name: null, created_at: AT })).rejects.toThrow();
    const [row] = await db.select<{ leading: number; archived_at: string | null }>(
      "SELECT leading, archived_at FROM clients WHERE id = ?",
      [client],
    );
    expect(row).toEqual({ leading: 0, archived_at: null });
  });

  it("a project is active, paused or done, and active unless told otherwise", async () => {
    const id = await insert("projects", { client_id: client, name: "Website", created_at: AT });
    const [row] = await db.select<{ status: string }>("SELECT status FROM projects WHERE id = ?", [id]);
    expect(row.status).toBe("active");
    await expect(db.execute("UPDATE projects SET status = 'archived' WHERE id = ?", [id])).rejects.toThrow();
    await expect(
      insert("projects", { client_id: client, name: "Portal", status: "cancelled", created_at: AT }),
    ).rejects.toThrow();
  });

  it("a project name is unique within its client, whatever the case", async () => {
    const other = await insert("clients", { name: "Eastmoor", created_at: AT });
    await insert("projects", { client_id: client, name: "Website", created_at: AT });
    await expect(
      insert("projects", { client_id: client, name: "WEBSITE", created_at: AT }),
    ).rejects.toThrow();
    await expect(
      insert("projects", { client_id: other, name: "Website", created_at: AT }),
    ).resolves.toBeGreaterThan(0);
  });

  it("a contact name is unique within its client, whatever the case", async () => {
    const other = await insert("clients", { name: "Eastmoor", created_at: AT });
    await insert("contacts", { client_id: client, name: "John", created_at: AT });
    await expect(insert("contacts", { client_id: client, name: "john", created_at: AT })).rejects.toThrow();
    await expect(
      insert("contacts", { client_id: other, name: "John", created_at: AT }),
    ).resolves.toBeGreaterThan(0);
  });

  it("a contact needs a client that exists", async () => {
    await expect(insert("contacts", { client_id: 999, name: "John", created_at: AT })).rejects.toThrow();
  });

  it("a contact outlives its project, and an item outlives its contact", async () => {
    const project = await insert("projects", { client_id: client, name: "Website", created_at: AT });
    const contact = await insert("contacts", {
      client_id: client,
      project_id: project,
      name: "John",
      created_at: AT,
    });
    const id = await insertItem({ contact_id: contact });

    await db.execute("DELETE FROM projects WHERE id = ?", [project]);
    expect(await db.select("SELECT project_id FROM contacts WHERE id = ?", [contact])).toEqual([
      { project_id: null },
    ]);

    await db.execute("DELETE FROM contacts WHERE id = ?", [contact]);
    expect(await db.select("SELECT contact_id FROM items WHERE id = ?", [id])).toEqual([
      { contact_id: null },
    ]);
  });

  it("projects, contacts and repositories go with their client", async () => {
    const project = await insert("projects", { client_id: client, name: "Website", created_at: AT });
    await insert("contacts", { client_id: client, name: "John", created_at: AT });
    await db.execute("INSERT INTO project_repos (repo, project_id) VALUES ('acme/site', ?)", [project]);

    await db.execute("DELETE FROM clients WHERE id = ?", [client]);

    expect(await count("projects")).toBe(0);
    expect(await count("contacts")).toBe(0);
    expect(await count("project_repos")).toBe(0);
  });
});

describe("the borrowed caches", () => {
  it("a repository answers to one project, whatever the case it is written in", async () => {
    const a = await insert("projects", { client_id: client, name: "Website", created_at: AT });
    const b = await insert("projects", { client_id: client, name: "Portal", created_at: AT });
    await db.execute("INSERT INTO project_repos (repo, project_id) VALUES ('acme/site', ?)", [a]);
    await expect(
      db.execute("INSERT INTO project_repos (repo, project_id) VALUES ('ACME/Site', ?)", [b]),
    ).rejects.toThrow();
    await expect(
      db.execute("INSERT INTO project_repos (repo, project_id) VALUES ('acme/other', 999)"),
    ).rejects.toThrow();
  });

  it("an event is one row per calendar, confirmed unless Google says otherwise", async () => {
    const event = { id: "e1", calendar_id: "primary", title: "Standup", updated_at: AT };
    await insert("google_events", event);
    await expect(insert("google_events", event)).rejects.toThrow();
    await expect(insert("google_events", { ...event, calendar_id: "work" })).resolves.toBeDefined();
    expect(await db.select("SELECT DISTINCT status FROM google_events")).toEqual([{ status: "confirmed" }]);
  });

  it("a calendar is enabled, a booking firm, and a pull request untasked until told otherwise", async () => {
    await insert("google_calendars", { id: "primary", summary: "Private" });
    await insert("productive_bookings", {
      id: "b1",
      project: "Ember",
      start_day: "2026-09-14",
      end_day: "2026-09-16",
      minutes_per_day: 360,
      updated_at: AT,
    });
    await insert("github_pulls", {
      key: "acme/site#1",
      repo: "acme/site",
      number: 1,
      title: "Fix",
      url: "https://github.com/acme/site/pull/1",
      opened_at: AT,
      updated_at: AT,
    });

    expect(await db.select("SELECT enabled FROM google_calendars")).toEqual([{ enabled: 1 }]);
    expect(await db.select("SELECT draft, budget FROM productive_bookings")).toEqual([
      { draft: 0, budget: null },
    ]);
    expect(
      await db.select("SELECT tasked, authored, assigned, review_requested, draft FROM github_pulls"),
    ).toEqual([{ tasked: 0, authored: 0, assigned: 0, review_requested: 0, draft: 0 }]);
  });

  it("a booking needs its project, days and minutes", async () => {
    const full = {
      id: "b1",
      project: "Ember",
      start_day: "2026-09-14",
      end_day: "2026-09-16",
      minutes_per_day: 360,
      updated_at: AT,
    };
    for (const missing of ["project", "start_day", "end_day", "minutes_per_day"] as const) {
      await expect(insert("productive_bookings", { ...full, [missing]: null })).rejects.toThrow();
    }
    await insert("productive_bookings", full);
    await expect(insert("productive_bookings", full)).rejects.toThrow();
  });

  it("app meta holds one value per key", async () => {
    await insert("app_meta", { key: "email", value: "me@example.com" });
    await expect(insert("app_meta", { key: "email", value: "other@example.com" })).rejects.toThrow();
    await expect(insert("app_meta", { key: "other", value: null })).rejects.toThrow();
  });
});
