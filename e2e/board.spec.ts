import { expect, test } from "@playwright/test";
import { archived, cards, carry, go, lane, openApp } from "./helpers";

const IDEA = "Retire the old icon set from the Kestrel repo";
const TODO = "Ship the corporate site redirect map";
const LATE = "Send the Ember data-sharing agreement to Sanne";
const WAITING = "Sanne on the staging approval";

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await go(page, "Board");
});

test("shows every open item in the column of its kind", async ({ page }) => {
  await expect(cards(page, "idea", IDEA)).toBeVisible();
  await expect(cards(page, "todo", TODO)).toBeVisible();
  await expect(cards(page, "waiting", WAITING)).toBeVisible();
  await expect(cards(page, "done")).toHaveCount(0);

  // A todo far from today is here too — the board does not look at dates.
  await expect(cards(page, "todo", "Draft the Ember migration cut-over plan")).toBeVisible();
  // Late ones lead their column.
  await expect(cards(page, "todo").first()).toContainText("past");
});

test("a click opens the item; Done closes it and sends it to the archive", async ({ page }) => {
  await cards(page, "todo", TODO).click();
  const sheet = page.locator(".fixed.inset-0").last();
  await expect(sheet).toContainText(TODO);
  await sheet.getByRole("button", { name: "Done", exact: true }).last().click();

  await expect(cards(page, "todo", TODO)).toHaveCount(0);
  await go(page, "Archive");
  await expect(archived(page, TODO)).toContainText("done");
});

test("escape closes the item without changing it", async ({ page }) => {
  await cards(page, "waiting", WAITING).click();
  await expect(page.getByRole("button", { name: "Chase", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Chase", exact: true })).toHaveCount(0);
  await expect(cards(page, "waiting", WAITING)).toBeVisible();
});

test("an idea carried to Todos is picked up for today", async ({ page }) => {
  await carry(page, cards(page, "idea", IDEA), lane(page, "todo"));

  await expect(cards(page, "idea", IDEA)).toHaveCount(0);
  await expect(cards(page, "todo", IDEA)).toContainText("picked up");

  await go(page, "Today");
  await expect(page.locator("main").getByText(IDEA, { exact: true })).toBeVisible();
});

test("a todo carried to Ideas keeps its date, and has the same one carried back", async ({ page }) => {
  const fact = cards(page, "todo", LATE).locator("span.fact").last();
  const before = (await fact.textContent()) ?? "";
  expect(before).toMatch(/days? past/);

  await carry(page, cards(page, "todo", LATE), lane(page, "idea"));

  await expect(cards(page, "todo", LATE)).toHaveCount(0);
  const asIdea = cards(page, "idea", LATE);
  await expect(asIdea).toContainText(before);
  await expect(asIdea).not.toContainText("noted");
  // Still late, so still the red card, and first in its column.
  await expect(cards(page, "idea").first()).toContainText(LATE);
  await expect(asIdea.locator("span.fact").last()).toHaveClass(/text-red/);

  await carry(page, cards(page, "idea", LATE), lane(page, "todo"));

  await expect(cards(page, "idea", LATE)).toHaveCount(0);
  await expect(cards(page, "todo", LATE)).toContainText(before);
  await expect(cards(page, "todo", LATE)).not.toContainText("picked up");
});

test("a todo due today carried to Ideas and back is still due today", async ({ page }) => {
  await expect(cards(page, "todo", TODO)).toContainText("today");
  await carry(page, cards(page, "todo", TODO), lane(page, "idea"));
  await expect(cards(page, "idea", TODO)).toContainText("today");

  await carry(page, cards(page, "idea", TODO), lane(page, "todo"));
  await expect(cards(page, "todo", TODO)).toContainText("today");
  await expect(cards(page, "todo", TODO)).not.toContainText("picked up");
});

test("an idea is given a date from its sheet, and has it taken off again", async ({ page }) => {
  await cards(page, "idea", IDEA).click();
  const sheet = page.locator(".fixed.inset-0").last();
  await sheet.getByRole("button", { name: "Give it a date", exact: true }).click();
  await sheet.getByRole("button", { name: /^Tomorrow/ }).click();

  await expect(cards(page, "idea", IDEA)).not.toContainText("noted");
  await cards(page, "idea", IDEA).click();
  await page.locator(".fixed.inset-0").last().getByRole("button", { name: "Reschedule", exact: true }).click();
  await page.getByRole("button", { name: "No date", exact: true }).click();

  await expect(cards(page, "idea", IDEA)).toContainText("noted");
});

test("a waiting-on carried to Todos needs a deadline first", async ({ page }) => {
  await carry(page, cards(page, "waiting", WAITING), lane(page, "todo"));
  await expect(page.getByText("Deadline · required")).toBeVisible();

  // Backing out leaves the card where it was.
  await page.keyboard.press("Escape");
  await expect(page.getByText("Deadline · required")).toHaveCount(0);
  await expect(cards(page, "waiting", WAITING)).toBeVisible();

  await carry(page, cards(page, "waiting", WAITING), lane(page, "todo"));
  await expect(page.getByPlaceholder("mon · fri 15:00 · 12 sep")).toBeFocused();
  await page.keyboard.type("in 3 days");
  await page.keyboard.press("Enter");

  await expect(cards(page, "waiting", WAITING)).toHaveCount(0);
  await expect(cards(page, "todo", WAITING)).toBeVisible();
});

test("a todo carried to Waiting can go without a check-in", async ({ page }) => {
  await carry(page, cards(page, "todo", TODO), lane(page, "waiting"));
  await expect(page.getByText("Check in when?")).toBeVisible();
  await page.getByRole("button", { name: "No check-in", exact: true }).click();

  await expect(cards(page, "todo", TODO)).toHaveCount(0);
  await expect(cards(page, "waiting", TODO)).toContainText("no check-in");
});

test("a todo carried to Waiting takes a check-in along", async ({ page }) => {
  await carry(page, cards(page, "todo", TODO), lane(page, "waiting"));
  await expect(page.getByPlaceholder("mon · fri 15:00 · 12 sep")).toBeFocused();
  await page.keyboard.type("in 4 days");
  await page.keyboard.press("Enter");

  await expect(cards(page, "waiting", TODO)).toContainText("check in");
});

test("the Done lane closes what is dropped on it and keeps nothing", async ({ page }) => {
  await carry(page, cards(page, "todo", TODO), lane(page, "done"));
  await expect(cards(page, "todo", TODO)).toHaveCount(0);

  await carry(page, cards(page, "waiting", WAITING), lane(page, "done"));
  await expect(cards(page, "waiting", WAITING)).toHaveCount(0);
  await expect(cards(page, "done")).toHaveCount(0);

  await go(page, "Archive");
  await expect(archived(page, TODO)).toContainText("done");
  await expect(archived(page, WAITING)).toContainText("replied");
});

test("a card let go over its own column stays put", async ({ page }) => {
  const before = await cards(page, "idea").count();
  await carry(page, cards(page, "idea", IDEA), lane(page, "idea"));
  await expect(cards(page, "idea")).toHaveCount(before);
  // And it was a drag, not a click: no sheet opened.
  await expect(page.getByRole("button", { name: "Do it today" })).toHaveCount(0);
});

test("carrying a card selects no text", async ({ page }) => {
  const from = await cards(page, "todo", TODO).boundingBox();
  const to = await lane(page, "idea").boundingBox();
  if (!from || !to) throw new Error("board not laid out");

  await page.mouse.move(from.x + 30, from.y + 15);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 300, { steps: 12 });
  await page.waitForTimeout(60);
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");

  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  // Escape gave the card back.
  await expect(cards(page, "todo", TODO)).toBeVisible();
});

test("the filter narrows the board to one client", async ({ page }) => {
  const all = await cards(page, "todo").count();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Kestrel", exact: true }).click();

  await expect(page.getByRole("button", { name: "Filter · Kestrel" })).toBeVisible();
  await expect(cards(page, "todo", TODO)).toHaveCount(0);
  expect(await cards(page, "todo").count()).toBeLessThan(all);
  // The client is no longer repeated on each card.
  await expect(cards(page, "idea", IDEA)).not.toContainText("Kestrel ·");

  await page.getByRole("button", { name: "Filter · Kestrel" }).click();
  await page.getByRole("menuitemradio", { name: "All clients" }).click();
  await expect(cards(page, "todo")).toHaveCount(all);
});

test("a narrow window scrolls sideways instead of squeezing the cards", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  for (const name of ["idea", "todo", "waiting"] as const) {
    expect((await lane(page, name).boundingBox())?.width).toBe(280);
  }
  const main = page.locator("main");
  expect(await main.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

  // The Done lane stays in view however far the columns scroll.
  await main.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(lane(page, "done")).toBeInViewport();
  await main.evaluate((el) => el.scrollTo({ left: 0 }));
  await expect(lane(page, "done")).toBeInViewport();
});
