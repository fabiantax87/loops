import init0001 from "../../src-tauri/migrations/0001_init.sql?raw";
import feelTen0002 from "../../src-tauri/migrations/0002_feel_ten.sql?raw";
import contacts0003 from "../../src-tauri/migrations/0003_contacts.sql?raw";
import rapport0004 from "../../src-tauri/migrations/0004_contact_rapport.sql?raw";
import items0005 from "../../src-tauri/migrations/0005_items.sql?raw";
import timeOfDay0006 from "../../src-tauri/migrations/0006_time_of_day.sql?raw";
import itemNotes0007 from "../../src-tauri/migrations/0007_item_notes.sql?raw";
import calendar0008 from "../../src-tauri/migrations/0008_calendar.sql?raw";
import leading0009 from "../../src-tauri/migrations/0009_leading_clients.sql?raw";
import productive0010 from "../../src-tauri/migrations/0010_productive.sql?raw";
import clientEmail0011 from "../../src-tauri/migrations/0011_client_email.sql?raw";
import bookingBudget0012 from "../../src-tauri/migrations/0012_booking_budget.sql?raw";
import contactEmail0013 from "../../src-tauri/migrations/0013_contact_email.sql?raw";
import github0014 from "../../src-tauri/migrations/0014_github.sql?raw";
import ideaDates0015 from "../../src-tauri/migrations/0015_idea_dates.sql?raw";
import type { SqlDriver } from "./driver";

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

/**
 * The same files the Rust side compiles in via `include_str!`. Keep this list
 * and `migrations()` in `src-tauri/src/lib.rs` in step: one schema, two
 * runners. In the packaged app the Rust plugin applies them at startup; this
 * runner exists for the test harness and any headless tooling.
 */
export const MIGRATIONS: Migration[] = [
  { version: 1, name: "initial schema", sql: init0001 },
  { version: 2, name: "feel stamps become a 1-10 rating", sql: feelTen0002 },
  { version: 3, name: "contacts — the people at each client", sql: contacts0003 },
  { version: 4, name: "how it is with each person", sql: rapport0004 },
  { version: 5, name: "loops become items — todo, idea, waiting", sql: items0005 },
  { version: 6, name: "deadlines and check-ins learn a time of day", sql: timeOfDay0006 },
  { version: 7, name: "items learn notes", sql: itemNotes0007 },
  { version: 8, name: "task durations and the Google Calendar cache", sql: calendar0008 },
  { version: 9, name: "clients you lead", sql: leading0009 },
  { version: 10, name: "the Productive bookings cache", sql: productive0010 },
  { version: 11, name: "clients learn an email address", sql: clientEmail0011 },
  { version: 12, name: "bookings remember their budget", sql: bookingBudget0012 },
  { version: 13, name: "contacts learn an email address", sql: contactEmail0013 },
  { version: 14, name: "GitHub pull requests, per project", sql: github0014 },
  { version: 15, name: "an idea may carry a date", sql: ideaDates0015 },
];

export async function applyMigrations(driver: SqlDriver): Promise<number[]> {
  await driver.execute(
    `CREATE TABLE IF NOT EXISTS _loops_migrations (
       version    INTEGER PRIMARY KEY,
       name       TEXT NOT NULL,
       applied_at TEXT NOT NULL
     )`,
  );
  const done = await driver.select<{ version: number }>(
    "SELECT version FROM _loops_migrations",
  );
  const already = new Set(done.map((r) => r.version));

  const applied: number[] = [];
  for (const migration of MIGRATIONS) {
    if (already.has(migration.version)) continue;
    await driver.executeScript(migration.sql);
    await driver.execute(
      "INSERT INTO _loops_migrations (version, name, applied_at) VALUES (?, ?, ?)",
      [migration.version, migration.name, new Date().toISOString()],
    );
    applied.push(migration.version);
  }
  return applied;
}
