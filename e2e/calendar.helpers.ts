import { expect, type Locator, type Page } from "@playwright/test";
import { openApp } from "./helpers";

/*
 * Everything the seed writes is relative to the moment the page loads, so the
 * tests work days out here the same way and never name a date.
 *
 * LOOPS_E2E_NOW=2026-12-12T23:10 runs a spec as if it were that local moment
 * (the browser's Date is pinned to it, timers keep running). It is how the
 * weekend branches below were checked on a weekday.
 */
const PINNED = process.env.LOOPS_E2E_NOW;

export function now(): Date {
  return PINNED ? new Date(PINNED) : new Date();
}

export async function open(page: Page): Promise<void> {
  if (PINNED) await page.clock.setFixedTime(new Date(PINNED));
  await openApp(page);
}

/* ---- Days, as the app writes them: local YYYY-MM-DD ---------------------- */

function toDay(date: Date): string {
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

function noon(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

/** Today, or a day that many days from it. */
export function day(offset = 0): string {
  return addDays(toDay(now()), offset);
}

export function addDays(from: string, count: number): string {
  const at = noon(from);
  return toDay(new Date(at.getFullYear(), at.getMonth(), at.getDate() + count, 12));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((noon(to).getTime() - noon(from).getTime()) / 86_400_000);
}

export function isWeekend(of: string): boolean {
  const dow = noon(of).getDay();
  return dow === 0 || dow === 6;
}

export function mondayOf(of: string): string {
  return addDays(of, -((noon(of).getDay() + 6) % 7));
}

/** The first of these offsets from today that lands on a working day. */
export function firstWeekday(offsets: number[]): string {
  const found = offsets.map((o) => day(o)).find((d) => !isWeekend(d));
  if (!found) throw new Error("no working day among the offsets");
  return found;
}

/** The next time this weekday (0 = Sunday) comes round; today counts. */
export function next(weekday: number): string {
  return day((weekday - now().getDay() + 7) % 7);
}

/* ---- Dates as the app words them ----------------------------------------- */

// Formatted in the page, not here: node and the two engines do not always
// agree on a month's short name.
function worded(page: Page, of: string, options: Intl.DateTimeFormatOptions): Promise<string> {
  return page.evaluate(
    ([d, o]) => {
      const [y, m, dd] = (d as string).split("-").map(Number);
      return new Intl.DateTimeFormat("en-GB", o as Intl.DateTimeFormatOptions).format(
        new Date(y, m - 1, dd),
      );
    },
    [of, options] as const,
  );
}

/** "Monday 14 September" — the day view's header. */
export function longDay(page: Page, of: string): Promise<string> {
  return worded(page, of, { weekday: "long", day: "numeric", month: "long" });
}

/** "Mon 14 Sept" — how a day reads beside a field or in a sheet. */
export function niceDay(page: Page, of: string): Promise<string> {
  return worded(page, of, { weekday: "short", day: "numeric", month: "short" });
}

/** "September 2026" — the month view's header. */
export function monthName(page: Page, of: string): Promise<string> {
  return worded(page, of, { month: "long", year: "numeric" });
}

/* ---- The calendar screen -------------------------------------------------- */

export type View = "day" | "week" | "month";

/** The label at the head of the calendar: a day, a week or a month. */
export function heading(page: Page): Locator {
  return page.locator("main header span").first();
}

export function control(page: Page, name: string): Locator {
  return page.locator("main header").getByRole("button", { name, exact: true });
}

export async function show(page: Page, view: View): Promise<void> {
  await control(page, view).click();
}

async function stepBy(page: Page, count: number): Promise<void> {
  const button = control(page, count < 0 ? "Back" : "Forward");
  for (let i = 0; i < Math.abs(count); i++) await button.click();
}

/** Day view, on the day that many days from today. */
export async function showDay(page: Page, offset: number): Promise<string> {
  const target = day(offset);
  await stepBy(page, offset);
  await expect(heading(page)).toHaveText(await longDay(page, target));
  return target;
}

/** Week view, on the work week that holds this day. */
export async function showWeekOf(page: Page, of: string): Promise<void> {
  await show(page, "week");
  await stepBy(page, daysBetween(mondayOf(day()), mondayOf(of)) / 7);
  await expect(column(page, of)).toBeVisible();
}

/** Month view, on the month that holds this day. */
export async function showMonthOf(page: Page, of: string): Promise<void> {
  await show(page, "month");
  const [y1, m1] = day().split("-").map(Number);
  const [y2, m2] = of.split("-").map(Number);
  await stepBy(page, (y2 - y1) * 12 + (m2 - m1));
  await expect(heading(page)).toHaveText(await monthName(page, of));
}

/** A day's cell in the month view showing that day's month. */
export function monthCell(page: Page, of: string): Locator {
  const first = `${of.slice(0, 7)}-01`;
  return page
    .locator("main .grid-cols-7 > button")
    .nth(daysBetween(mondayOf(first), of));
}

/** One day's slice of the hour grid. */
export function column(page: Page, of: string): Locator {
  return page.locator(`[data-calendar-day="${of}"]`);
}

/** A meeting or timed task on the hour grid, on this day or any in view. */
export function block(page: Page, title: string, of?: string): Locator {
  const grid = of ? column(page, of) : page.locator("[data-calendar-day]");
  return grid.getByRole("button").filter({ hasText: title });
}

/** The week view's header for a day: weekday, number, capacity. */
export function weekHeader(page: Page, of: string): Locator {
  const index = daysBetween(mondayOf(of), of);
  return column(page, of).locator("xpath=../button").nth(index);
}

/** Whatever sheet is in front. */
export function sheet(page: Page): Locator {
  return page.locator(".fixed.inset-0").last();
}

export async function expectNoSheet(page: Page): Promise<void> {
  await expect(page.locator(".fixed.inset-0")).toHaveCount(0);
}

/** The all-day shelf's pill of untimed tasks. */
export function pill(page: Page, label: string | RegExp): Locator {
  return page.locator("main").getByRole("button", { name: label });
}

/** A task's line in the unfolded shelf. */
export function shelfLine(page: Page, title: string): Locator {
  return page.locator("main div.group").filter({ hasText: title });
}

/** Unfold today's shelf and open a task from its line. */
export async function openFromShelf(page: Page, title: string): Promise<Locator> {
  await pill(page, /due today/).click();
  await shelfLine(page, title).getByRole("button", { name: "edit" }).click();
  await expect(sheet(page)).toContainText(title);
  return sheet(page);
}

/** Open a block's sheet, then its editor; resolves with the fields. */
export async function edit(page: Page, from: Locator) {
  await from.getByRole("button", { name: "Edit", exact: true }).click();
  const fields = editor(page);
  await expect(fields.title).toBeFocused();
  return fields;
}

export function editor(page: Page) {
  const panel = sheet(page);
  const inputs = panel.locator("input");
  return {
    panel,
    title: inputs.nth(0),
    notes: panel.locator("textarea"),
    day: inputs.nth(1),
    time: inputs.nth(2),
    amount: panel.getByLabel("How long"),
    unit: panel.getByLabel("Unit"),
    save: panel.getByRole("button", { name: "Save", exact: true }),
  };
}

/* ---- The pointer ---------------------------------------------------------- */

export type Grip = "body" | "edge";

/**
 * Press a block and travel with the real pointer, in steps so the drag is seen
 * to lift. The body moves it; the bottom edge changes how long it takes. Left
 * held unless `release` — a test may want to look, or press Escape, mid-drag.
 */
export async function drag(
  page: Page,
  target: Locator,
  by: { dx?: number; dy?: number },
  options: { grip?: Grip; release?: boolean } = {},
): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("nothing on screen to drag");
  const x = box.x + box.width / 2;
  const y = options.grip === "edge" ? box.y + box.height - 3 : box.y + Math.min(10, box.height / 2);
  const dx = by.dx ?? 0;
  const dy = by.dy ?? 0;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 3, y + dy / 3, { steps: 3 });
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  // The hook reads the pointer once per frame; give it that frame.
  await page.waitForTimeout(60);
  if (options.release !== false) await page.mouse.up();
}

/* ---- What the seed puts where --------------------------------------------- */

export const DECK = "Walk through the rebrand deck once more";
export const ESTIMATE = "Prepare the Q4 estimate for the portal";

/**
 * A timed task that the week view can show. Today's, on a working day; at a
 * weekend the work week has no column for today, so next week's instead.
 */
export function weekTask(): { title: string; day: string; time: string } {
  return isWeekend(day())
    ? { title: ESTIMATE, day: day(5), time: "14:00" }
    : { title: DECK, day: day(), time: "15:30" };
}

/**
 * A day that runs over its eight hours. Bookings skip weekends, so at a
 * weekend the first overbooked day is two days on.
 */
export function busyDay() {
  return isWeekend(day())
    ? {
        offset: 2,
        total: "9h30 · 1h30 over",
        sum: "9h30",
        over: "1h30",
        booking: "Kestrel · Frontend",
        budget: "Frontend",
        client: "Kestrel",
        meetings: "3h30",
        tasks: null as string | null,
        meeting: "Meridian portal workshop",
      }
    : {
        offset: 0,
        total: "9h · 1h over",
        sum: "9h",
        over: "1h",
        booking: "Eastmoor · Corporate",
        budget: "Corporate",
        client: "Eastmoor",
        meetings: "2h15",
        tasks: "45 min" as string | null,
        meeting: "Kestrel standup",
      };
}

/** "6h" · "1h45" · "45 min" — the capacity strip's way with a length. */
export function hours(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const m = minutes % 60;
  return m === 0 ? `${minutes / 60}h` : `${Math.floor(minutes / 60)}h${String(m).padStart(2, "0")}`;
}
