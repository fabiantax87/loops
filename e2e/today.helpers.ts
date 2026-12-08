import { expect, type Locator, type Page } from "@playwright/test";

/* Shared by the today, client, archive and clients specs. Every date is
   formatted by the page itself, with the same Intl call the app makes, so an
   expectation can never disagree with the engine about how a day is written. */

export const LATE = "Send the Ember data-sharing agreement to Sanne";
export const LATE_PR = "Get PR #214 merged: Redirect map for the retired /donor pages";
export const LATE_REVIEW = "Review PR #1038: Replace the icon font with SVG sprites";
export const SHIP = "Ship the corporate site redirect map";
export const BRAM = "Review Bram's component PR before standup";
export const DECK = "Walk through the rebrand deck once more";
export const DUE_PR = "Get PR #482 merged: Fix date picker overflow on the allocation form";
export const SANNE = "Sanne on the staging approval";
export const LEGAL = "Kestrel legal on the processing addendum";
export const ICONS = "Retire the old icon set from the Kestrel repo";

export const DAY_FIELD = "mon · fri 15:00 · 12 sep";

export function main(page: Page): Locator {
  return page.locator("main");
}

/** A client's button in the rail, whatever badge it is wearing. */
export function clientNav(page: Page, name: string): Locator {
  return page.locator("nav").getByRole("button", { name: new RegExp(`^${name}`) });
}

export async function openClient(page: Page, name: string): Promise<void> {
  await clientNav(page, name).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

/** The band on Today that carries this label. */
export function band(page: Page, label: string): Locator {
  return page.locator("main section", { has: page.getByText(label, { exact: true }) });
}

/** The rows of a band, or of the client page's open tab, top to bottom. */
export function rowsOf(container: Locator): Locator {
  return container.locator(":scope > div");
}

export function tab(page: Page, label: string): Locator {
  return page.getByRole("tab", { name: new RegExp(`^${label}`) });
}

export function panel(page: Page): Locator {
  return page.getByRole("tabpanel");
}

/** The sheet that is open, backdrop and all. */
export function sheet(page: Page): Locator {
  return page.locator(".fixed.inset-0");
}

/** The ⋯ menu of a row, once opened. */
export function menuOf(row: Locator): Locator {
  return row
    .getByRole("button", { name: "More", exact: true })
    .locator("xpath=following-sibling::div")
    .getByRole("button");
}

/** Open a row's ⋯ and choose from it. */
export async function choose(row: Locator, item: string): Promise<void> {
  await row.getByRole("button", { name: "More", exact: true }).click();
  await row.getByRole("button", { name: item, exact: true }).click();
}

export async function formatDay(
  page: Page,
  offset: number,
  options: Intl.DateTimeFormatOptions,
): Promise<string> {
  return page.evaluate(
    ([days, format]) => {
      const date = new Date();
      date.setHours(12, 0, 0, 0);
      date.setDate(date.getDate() + days);
      return new Intl.DateTimeFormat("en-GB", format).format(date);
    },
    [offset, options] as const,
  );
}

/** "Fri 5 Sep" */
export function niceDay(page: Page, offset: number): Promise<string> {
  return formatDay(page, offset, { weekday: "short", day: "numeric", month: "short" });
}

/** "26 August" */
export function noteDay(page: Page, offset: number): Promise<string> {
  return formatDay(page, offset, { day: "numeric", month: "long" });
}

/** "Monday" */
export function weekday(page: Page, offset: number): Promise<string> {
  return formatDay(page, offset, { weekday: "long" });
}

/** Days until the next Monday that is not today. */
export function daysToMonday(page: Page): Promise<number> {
  return page.evaluate(() => (1 - new Date().getDay() + 7) % 7 || 7);
}

/** Catch what the app would hand to the browser, without going anywhere. */
export async function recordOpens(page: Page): Promise<void> {
  await page.evaluate(() => {
    const opened: string[] = [];
    (window as unknown as { __opened: string[] }).__opened = opened;
    window.open = (url) => {
      opened.push(String(url));
      return null;
    };
  });
}

export function opened(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
}
