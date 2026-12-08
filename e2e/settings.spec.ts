import { expect, test, type Locator, type Page } from "@playwright/test";
import { go } from "./helpers";
import { block, busyDay, column, day, expectNoSheet, open, sheet, showDay } from "./calendar.helpers";

/*
 * At localhost nothing is connected and nothing can be: the three services
 * show the seeded data, and updates belong to the installed app. So these
 * tests cover the sheet itself and what it says in that state. The connect
 * and manage sheets behind each row, and the update check's other states, are
 * only reachable inside the Tauri window.
 */

const SERVICES = ["GitHub", "Google Calendar", "Productive"];

async function openSettings(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const panel = sheet(page);
  await expect(panel.getByText("Settings", { exact: true })).toBeVisible();
  return panel;
}

/** A connection's row: its name and the line under it. */
function service(panel: Locator, name: string): Locator {
  return panel.getByText(name, { exact: true }).locator("xpath=..");
}

test.beforeEach(async ({ page }) => {
  await open(page);
});

test("the cog opens Settings, with connections and updates", async ({ page }) => {
  const panel = await openSettings(page);
  await expect(panel.getByText("Connections", { exact: true })).toBeVisible();
  for (const name of SERVICES) {
    await expect(panel.getByText(name, { exact: true })).toBeVisible();
  }
  await expect(panel.getByText("Updates", { exact: true })).toBeVisible();
  await expect(panel.getByText("esc dismiss")).toBeVisible();
});

test("the X closes it", async ({ page }) => {
  const panel = await openSettings(page);
  await panel.getByRole("button", { name: "Close" }).click();
  await expectNoSheet(page);
});

test("Escape closes it", async ({ page }) => {
  await openSettings(page);
  await page.keyboard.press("Escape");
  await expectNoSheet(page);
});

test("a click outside closes it, a click inside does not", async ({ page }) => {
  const panel = await openSettings(page);
  await panel.getByText("Connections", { exact: true }).click();
  await panel.getByText("GitHub", { exact: true }).click();
  await expect(panel.getByText("Settings", { exact: true })).toBeVisible();

  await page.mouse.click(15, 500);
  await expectNoSheet(page);
});

test("it opens again after being closed", async ({ page }) => {
  await openSettings(page);
  await page.keyboard.press("Escape");
  await expectNoSheet(page);
  const panel = await openSettings(page);
  await expect(panel.getByText("Connections", { exact: true })).toBeVisible();
});

test("it opens over whichever screen is up and leaves that screen in place", async ({ page }) => {
  await go(page, "Board");
  await openSettings(page);
  await page.keyboard.press("Escape");
  await expectNoSheet(page);
  await expect(page.locator('[data-board-lane="todo"]')).toBeVisible();

  await go(page, "Archive");
  await openSettings(page);
  await page.keyboard.press("Escape");
  await expect(page.locator("main")).toContainText("Archive");
});

test("every connection reads as demo data", async ({ page }) => {
  const panel = await openSettings(page);
  for (const name of SERVICES) {
    await expect(service(panel, name)).toContainText("demo data");
  }
  // None of the lines a live build would show instead.
  await expect(panel).not.toContainText("synced");
  await expect(panel).not.toContainText("open pull requests become todos");
  await expect(panel).not.toContainText("meetings on the calendar");
  await expect(panel).not.toContainText("bookings in the calendar's capacity strip");
  await expect(panel).not.toContainText("couldn't be reached");
});

test("nothing can be connected, managed or disconnected", async ({ page }) => {
  const panel = await openSettings(page);
  for (const label of ["Connect…", "Manage", "Disconnect", "Sync now"]) {
    await expect(panel.getByRole("button", { name: label })).toHaveCount(0);
  }
  // The X is the only control there is.
  await expect(panel.getByRole("button")).toHaveCount(1);
  await expect(panel.locator("input, textarea, select")).toHaveCount(0);
});

test("updates are said to belong to the installed app, with no check to run", async ({ page }) => {
  const panel = await openSettings(page);
  const updates = service(panel, "Loops");
  await expect(updates).toContainText("updates only exist in the installed app");
  // No version either: that comes from the app shell.
  await expect(updates.getByText("Loops", { exact: true })).toBeVisible();

  await expect(panel.getByRole("button", { name: "Check for updates" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Restart to update" })).toHaveCount(0);
  for (const words of ["checking…", "up to date", "couldn't reach the update server"]) {
    await expect(panel).not.toContainText(words);
  }
});

test("the title bar carries no update notice", async ({ page }) => {
  await openSettings(page);
  for (const words of [
    "checking for updates…",
    "up to date",
    "couldn't reach the update server",
    "downloading",
    "is ready — restart",
  ]) {
    await expect(page.getByText(words)).toHaveCount(0);
  }
});

test("the demo data is what the rest of the app shows", async ({ page }) => {
  // Pull requests, as todos.
  await expect(page.locator("main")).toContainText("Get PR #482 merged");

  // Meetings and bookings, on the calendar — still there after Settings closes.
  const busy = busyDay();
  await go(page, "Calendar");
  await expect(column(page, day())).toBeVisible();
  await openSettings(page);
  await page.keyboard.press("Escape");
  await expectNoSheet(page);

  await expect(block(page, "Kestrel standup", day())).toBeVisible();
  await showDay(page, busy.offset);
  await expect(
    page.locator("main").getByRole("button", { name: `${busy.booking} 6h` }),
  ).toBeVisible();
});
