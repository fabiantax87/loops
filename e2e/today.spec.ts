import { expect, test, type Page } from "@playwright/test";
import { archived, cards, carry, go, lane, openApp, row } from "./helpers";
import {
  BRAM,
  DAY_FIELD,
  DECK,
  DUE_PR,
  ICONS,
  LATE,
  LATE_PR,
  LATE_REVIEW,
  LEGAL,
  SANNE,
  SHIP,
  band,
  choose,
  clientNav,
  daysToMonday,
  formatDay,
  main,
  menuOf,
  niceDay,
  noteDay,
  openClient,
  opened,
  panel,
  recordOpens,
  rowsOf,
  sheet,
  tab,
  weekday,
} from "./today.helpers";

const CRITICAL = "Past its deadline";
const DUE = "Due today";
const CHASE = "Their move — time to chase";

function title(page: Page, text: string) {
  return main(page).getByText(text, { exact: true });
}

/** Tick a todo off and wait for the write to land before the next one. */
async function tick(page: Page, text: string) {
  await row(page, text).getByRole("button", { name: "Done", exact: true }).click();
  await expect(title(page, text)).toHaveCount(0);
}

/** Close or push away everything dated, so the day has nothing left to ask. */
async function clearTheDay(page: Page) {
  for (const late of [LATE_PR, LATE, LATE_REVIEW]) {
    await choose(row(page, late), "It's done");
    await expect(title(page, late)).toHaveCount(0);
  }
  for (const due of [SHIP, BRAM, DECK, DUE_PR]) await tick(page, due);
  for (const waiting of [SANNE, LEGAL]) {
    await row(page, waiting).getByRole("button", { name: "Chase", exact: true }).click();
    await expect(title(page, waiting)).toHaveCount(0);
  }
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test.describe("the bands", () => {
  test("the header is the date, and the bands run critical, due today, chase", async ({ page }) => {
    const date = await formatDay(page, 0, { weekday: "long", day: "numeric", month: "long" });
    await expect(main(page).locator("header")).toHaveText(date);

    await expect(main(page).locator("section > span:first-child")).toHaveText([
      CRITICAL,
      DUE,
      CHASE,
    ]);
    // Ideas wait for a day with nothing dated on it.
    await expect(page.getByRole("button", { name: "Do it today" })).toHaveCount(0);
  });

  test("late todos lead, the most overdue first, each saying how late", async ({ page }) => {
    const cards = rowsOf(band(page, CRITICAL));
    await expect(cards).toContainText([LATE_PR, LATE, LATE_REVIEW]);

    await expect(cards.nth(0)).toContainText(`due ${await weekday(page, -5)} · 5 days ago`);
    await expect(cards.nth(1)).toContainText(`due ${await weekday(page, -3)} · 3 days ago`);
    await expect(cards.nth(1)).toContainText("Eastmoor · Eastmoor Ember · Sanne de Vries");
    await expect(cards.nth(2)).toContainText(`due ${await weekday(page, -2)} · 2 days ago`);
    await expect(cards.nth(2)).toContainText("Kestrel · Kestrel Frontend");
  });

  test("today's todos follow in the order they were written, with a time when they have one", async ({
    page,
  }) => {
    const rows = rowsOf(band(page, DUE));
    await expect(rows).toContainText([SHIP, BRAM, DECK, DUE_PR]);

    await expect(rows.nth(0)).toContainText("Eastmoor · Eastmoor Corporate");
    await expect(rows.nth(0).getByText("today", { exact: true })).toBeVisible();
    await expect(rows.nth(1)).toContainText("Kestrel · Kestrel Frontend · Bram Hendriks");
    await expect(rows.nth(2)).toContainText("today · 15:30");
    // Every one carries its check on the row.
    await expect(band(page, DUE).getByRole("button", { name: "Done", exact: true })).toHaveCount(4);
  });

  test("answers that are due sit last, the longest overdue first", async ({ page }) => {
    const rows = rowsOf(band(page, CHASE));
    await expect(rows).toContainText([SANNE, LEGAL]);

    await expect(rows.nth(0)).toContainText(`check-in was ${await weekday(page, -1)}`);
    await expect(rows.nth(0)).toContainText(
      `Eastmoor · Eastmoor Ember · Sanne de Vries · chased on ${await noteDay(page, -5)}`,
    );
    await expect(rows.nth(0)).not.toContainText("times");
    await expect(rows.nth(1).getByText("check-in today", { exact: true })).toBeVisible();
    await expect(rows.nth(1)).toContainText(
      `Kestrel · Kestrel Projects · chased on ${await noteDay(page, -4)} · chased two times`,
    );
    // Waiting-ons whose check-in is still ahead, or that have none, stay away.
    await expect(title(page, "Wende on the subprocessor list")).toHaveCount(0);
    await expect(title(page, "Ida on the retainer renewal")).toHaveCount(0);
  });

  test("a todo that is not due yet is not on the page", async ({ page }) => {
    await expect(title(page, "Draft the Ember migration cut-over plan")).toHaveCount(0);
    await expect(title(page, "Prepare the Q4 estimate for the portal")).toHaveCount(0);
  });

  test("a band goes with its last row", async ({ page }) => {
    for (const waiting of [SANNE, LEGAL]) {
      await row(page, waiting).getByRole("button", { name: "Chase", exact: true }).click();
      await expect(title(page, waiting)).toHaveCount(0);
    }
    await expect(main(page).locator("section > span:first-child")).toHaveText([CRITICAL, DUE]);
  });

  test("a title opens the page of its client", async ({ page }) => {
    await title(page, BRAM).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kestrel");
  });
});

test.describe("a day with nothing dated", () => {
  test("surfaces three ideas, a once-started one first", async ({ page }) => {
    await clearTheDay(page);

    await expect(main(page).locator("section > span:first-child")).toHaveText([
      "Ideas, oldest first",
    ]);
    const ideas = rowsOf(main(page).locator("section"));
    await expect(ideas).toContainText([
      ICONS,
      "Improve how Eastmoor hears from me — right now only when something breaks",
      "Ask Studio Ravel how the handover landed",
    ]);
    await expect(ideas.nth(0)).toContainText("was in progress");
    await expect(ideas.nth(0)).toContainText(
      `Kestrel · Kestrel Frontend · noted ${await noteDay(page, -81)} · you started this on ${await noteDay(page, -6)}`,
    );
    await expect(ideas.nth(1)).not.toContainText("was in progress");
    await expect(ideas.nth(1)).toContainText(`Eastmoor · noted ${await noteDay(page, -63)}`);
    await expect(main(page).getByRole("button", { name: "Do it today" })).toHaveCount(3);
    await expect(main(page).getByRole("button", { name: "Not relevant" })).toHaveCount(3);
  });

  test("picking one idea up keeps the morning's other two", async ({ page }) => {
    await clearTheDay(page);
    await row(page, ICONS).getByRole("button", { name: "Do it today" }).click();

    await expect(main(page).locator("section > span:first-child")).toHaveText([
      DUE,
      "Today's ideas — chosen this morning",
    ]);
    await expect(rowsOf(band(page, DUE))).toContainText([ICONS]);
    await expect(row(page, ICONS)).toContainText("picked up today");
    await expect(rowsOf(band(page, "Today's ideas — chosen this morning"))).toHaveCount(2);

    // Put back down, it rejoins the same three.
    await row(page, ICONS).getByRole("button", { name: "Back to an idea" }).click();
    await expect(main(page).locator("section > span:first-child")).toHaveText([
      "Ideas, oldest first",
    ]);
    await expect(rowsOf(main(page).locator("section"))).toHaveCount(3);
  });

  test("letting the last idea go leaves the quiet screen", async ({ page }) => {
    await clearTheDay(page);
    for (const idea of [
      ICONS,
      "Improve how Eastmoor hears from me — right now only when something breaks",
      "Ask Studio Ravel how the handover landed",
    ]) {
      await row(page, idea).getByRole("button", { name: "Not relevant" }).click();
      await expect(title(page, idea)).toHaveCount(0);
    }

    await expect(
      main(page).getByText("Nothing due, nobody waiting, no loose thoughts left."),
    ).toBeVisible();
    await expect(main(page).locator("section")).toHaveCount(0);
    // The day's choice was made; younger ideas do not fill the gap.
    await expect(page.getByRole("button", { name: "Do it today" })).toHaveCount(0);

    await go(page, "Archive");
    await expect(archived(page, ICONS)).toContainText("dropped");
  });
});

test.describe("finishing a todo", () => {
  test("the check closes it as done", async ({ page }) => {
    await tick(page, SHIP);
    await expect(rowsOf(band(page, DUE))).toContainText([BRAM, DECK, DUE_PR]);

    await go(page, "Archive");
    await expect(archived(page, SHIP)).toContainText("done");
  });

  test("a critical card has no check of its own", async ({ page }) => {
    await expect(band(page, CRITICAL).getByRole("button", { name: "Done", exact: true })).toHaveCount(0);
    await expect(band(page, CRITICAL).getByRole("button", { name: "Reschedule" })).toHaveCount(3);
  });
});

test.describe("rescheduling", () => {
  async function openPopover(page: Page) {
    await row(page, LATE).getByRole("button", { name: "Reschedule", exact: true }).click();
    await expect(row(page, LATE).getByRole("button", { name: /^Today/ })).toBeVisible();
  }

  /** The fact the todo carries on its client's page. */
  async function factOnEastmoor(page: Page, text: string) {
    await openClient(page, "Eastmoor");
    await expect(row(page, LATE)).toContainText(text);
  }

  test("offers the near days with their dates, a free date, and two ways out", async ({ page }) => {
    await openPopover(page);
    const card = row(page, LATE);
    const monday = await daysToMonday(page);

    await expect(card.getByRole("button", { name: /^Today/ })).toContainText(
      (await niceDay(page, 0)).slice(4),
    );
    await expect(card.getByRole("button", { name: /^Tomorrow/ })).toContainText(
      (await niceDay(page, 1)).slice(4),
    );
    await expect(card.getByRole("button", { name: /^Monday/ })).toContainText(
      (await niceDay(page, monday)).slice(4),
    );
    await expect(card.getByRole("button", { name: "Pick a date…" })).toBeVisible();
    await expect(card.getByRole("button", { name: /^It's done/ })).toBeVisible();
    await expect(card.getByRole("button", { name: "Turn it into an idea" })).toBeVisible();
  });

  test("Today takes a late todo out of critical and into today's work", async ({ page }) => {
    await openPopover(page);
    await row(page, LATE).getByRole("button", { name: /^Today/ }).click();

    await expect(rowsOf(band(page, CRITICAL))).toContainText([LATE_PR, LATE_REVIEW]);
    await expect(band(page, DUE).getByText(LATE, { exact: true })).toBeVisible();
    await expect(row(page, LATE).getByText("today", { exact: true })).toBeVisible();
    await expect(row(page, LATE).getByRole("button", { name: "Done", exact: true })).toBeVisible();
  });

  test("Tomorrow takes it off the page", async ({ page }) => {
    await openPopover(page);
    await row(page, LATE).getByRole("button", { name: /^Tomorrow/ }).click();

    await expect(title(page, LATE)).toHaveCount(0);
    await factOnEastmoor(page, await niceDay(page, 1));
  });

  test("Monday means the next one, never today", async ({ page }) => {
    await openPopover(page);
    await row(page, LATE).getByRole("button", { name: /^Monday/ }).click();

    await expect(title(page, LATE)).toHaveCount(0);
    const monday = await daysToMonday(page);
    expect(monday).toBeGreaterThan(0);
    await factOnEastmoor(page, await niceDay(page, monday));
  });

  test("a typed date shows the day it resolves to before it is taken", async ({ page }) => {
    await openPopover(page);
    const card = row(page, LATE);
    await card.getByRole("button", { name: "Pick a date…" }).click();
    const field = card.getByPlaceholder(DAY_FIELD);
    await expect(field).toBeFocused();

    // Something that is no date gets a shrug, and ⏎ does nothing with it.
    await page.keyboard.type("whenever");
    await expect(card.getByText("?", { exact: true })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(field).toBeVisible();

    await field.fill("in 3 days");
    await expect(card.getByRole("button", { name: `${await niceDay(page, 3)} ⏎` })).toBeVisible();
    await page.keyboard.press("Enter");

    await expect(title(page, LATE)).toHaveCount(0);
    await factOnEastmoor(page, await niceDay(page, 3));
  });

  test("the resolved day is a button that takes it too", async ({ page }) => {
    await openPopover(page);
    const card = row(page, LATE);
    await card.getByRole("button", { name: "Pick a date…" }).click();
    await expect(card.getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("in 2 weeks");
    await card.getByRole("button", { name: `${await niceDay(page, 14)} ⏎` }).click();

    await expect(title(page, LATE)).toHaveCount(0);
    await factOnEastmoor(page, await niceDay(page, 14));
  });

  test("a time typed with the day comes along", async ({ page }) => {
    await openPopover(page);
    const card = row(page, LATE);
    await card.getByRole("button", { name: "Pick a date…" }).click();
    await expect(card.getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("today 16:15");
    await expect(card.getByRole("button", { name: /· 16:15 ⏎$/ })).toBeVisible();
    await page.keyboard.press("Enter");

    await expect(band(page, DUE).getByText(LATE, { exact: true })).toBeVisible();
    await expect(row(page, LATE)).toContainText("today · 16:15");
  });

  test("a quick pick keeps the time a todo had; a typed time replaces it", async ({ page }) => {
    await choose(row(page, DECK), "Reschedule…");
    await row(page, DECK).getByRole("button", { name: /^Today/ }).click();
    await expect(row(page, DECK).getByRole("button", { name: /^Today/ })).toHaveCount(0);
    await expect(row(page, DECK)).toContainText("today · 15:30");

    await choose(row(page, DECK), "Reschedule…");
    await row(page, DECK).getByRole("button", { name: "Pick a date…" }).click();
    await expect(row(page, DECK).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("today 9:05");
    await page.keyboard.press("Enter");
    await expect(row(page, DECK)).toContainText("today · 09:05");
  });

  test("It's done closes the todo from the popover", async ({ page }) => {
    await openPopover(page);
    await row(page, LATE).getByRole("button", { name: /^It's done/ }).click();
    await expect(title(page, LATE)).toHaveCount(0);

    await go(page, "Archive");
    await expect(archived(page, LATE)).toContainText("done");
  });

  test("Turn it into an idea keeps the date, so it stays critical", async ({ page }) => {
    const before = await row(page, LATE).textContent();
    await openPopover(page);
    await row(page, LATE).getByRole("button", { name: "Turn it into an idea" }).click();

    // Still late, so still here, reading exactly as it did.
    await expect(rowsOf(band(page, CRITICAL))).toContainText([LATE]);
    expect(await row(page, LATE).textContent()).toBe(before);
    // It is an idea now: there is nothing to turn it into, and its date can come off.
    await openPopover(page);
    await expect(row(page, LATE).getByRole("button", { name: "Turn it into an idea" })).toHaveCount(0);
    await expect(row(page, LATE).getByRole("button", { name: "No date" })).toBeVisible();
    await page.keyboard.press("Escape");

    await openClient(page, "Eastmoor");
    await expect(panel(page).getByText(LATE, { exact: true })).toHaveCount(0);
    await tab(page, "Ideas").click();
    await expect(panel(page).getByText(LATE, { exact: true })).toBeVisible();
    await expect(row(page, LATE)).toContainText("past");
  });

  test("No date takes an idea's date off, and it leaves Today", async ({ page }) => {
    await openPopover(page);
    await row(page, LATE).getByRole("button", { name: "Turn it into an idea" }).click();
    await openPopover(page);
    await row(page, LATE).getByRole("button", { name: "No date" }).click();
    await expect(title(page, LATE)).toHaveCount(0);

    await openClient(page, "Eastmoor");
    await tab(page, "Ideas").click();
    await expect(row(page, LATE)).not.toContainText("past");
    await expect(row(page, LATE).getByRole("button", { name: "Do it today" })).toBeVisible();
  });

  test("escape or a click elsewhere closes the popover and changes nothing", async ({ page }) => {
    await openPopover(page);
    await page.keyboard.press("Escape");
    await expect(row(page, LATE).getByRole("button", { name: /^Today/ })).toHaveCount(0);

    await openPopover(page);
    await main(page).locator("header").click();
    await expect(row(page, LATE).getByRole("button", { name: /^Today/ })).toHaveCount(0);

    await expect(rowsOf(band(page, CRITICAL))).toContainText([LATE_PR, LATE, LATE_REVIEW]);
  });

  test("the date field is put away when the popover closes", async ({ page }) => {
    await openPopover(page);
    await row(page, LATE).getByRole("button", { name: "Pick a date…" }).click();
    await expect(row(page, LATE).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.press("Escape");

    await openPopover(page);
    await expect(row(page, LATE).getByRole("button", { name: "Pick a date…" })).toBeVisible();
    await expect(row(page, LATE).getByPlaceholder(DAY_FIELD)).toHaveCount(0);
  });
});

test.describe("the ⋯ menus", () => {
  test("a todo's menu holds what is rare, with dropping set apart", async ({ page }) => {
    await row(page, SHIP).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(row(page, SHIP))).toHaveText([
      "Edit…",
      "Move…",
      "Reschedule…",
      "Turn it into an idea",
      "Drop it — not happening",
    ]);
  });

  test("a critical card's menu can finish it, and leaves the date to Reschedule", async ({ page }) => {
    await row(page, LATE).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(row(page, LATE))).toHaveText([
      "Edit…",
      "Move…",
      "It's done",
      "Turn it into an idea",
      "Drop it — not happening",
    ]);
  });

  test("a waiting-on's menu sets a check-in or gives up", async ({ page }) => {
    await row(page, SANNE).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(row(page, SANNE))).toHaveText([
      "Edit…",
      "Move…",
      "Set a check-in…",
      "Drop it — it won't come",
    ]);
  });

  test("the menu closes on escape, on a second click, and on a click elsewhere", async ({ page }) => {
    const more = row(page, SHIP).getByRole("button", { name: "More", exact: true });

    await more.click();
    await expect(menuOf(row(page, SHIP))).toHaveCount(5);
    await page.keyboard.press("Escape");
    await expect(menuOf(row(page, SHIP))).toHaveCount(0);

    await more.click();
    await more.click();
    await expect(menuOf(row(page, SHIP))).toHaveCount(0);

    await more.click();
    await main(page).locator("header").click();
    await expect(menuOf(row(page, SHIP))).toHaveCount(0);
    await expect(title(page, SHIP)).toBeVisible();
  });

  test("Reschedule… opens the same popover on the row", async ({ page }) => {
    await choose(row(page, SHIP), "Reschedule…");
    await row(page, SHIP).getByRole("button", { name: /^Tomorrow/ }).click();
    await expect(title(page, SHIP)).toHaveCount(0);

    await openClient(page, "Eastmoor");
    await expect(row(page, SHIP)).toContainText(await niceDay(page, 1));
  });

  test("Turn it into an idea files a todo under its client's ideas, still due today", async ({ page }) => {
    await choose(row(page, BRAM), "Turn it into an idea");
    // Its date came along, so today still has it.
    await expect(rowsOf(band(page, DUE))).toContainText([BRAM]);
    await row(page, BRAM).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(row(page, BRAM))).toHaveText([
      "Edit…",
      "Move…",
      "Reschedule…",
      "Drop it — not happening",
    ]);
    await page.keyboard.press("Escape");

    await openClient(page, "Kestrel");
    await tab(page, "Ideas").click();
    await expect(panel(page).getByText(BRAM, { exact: true })).toBeVisible();
    await expect(row(page, BRAM)).toContainText("today");
    await expect(row(page, BRAM).getByRole("button", { name: "Do it today" })).toBeVisible();
    // It was never picked up from an idea, so it does not claim to have been.
    await expect(row(page, BRAM)).not.toContainText("was in progress");
  });

  test("Drop it archives a todo as dropped", async ({ page }) => {
    await choose(row(page, SHIP), "Drop it — not happening");
    await expect(title(page, SHIP)).toHaveCount(0);

    await go(page, "Archive");
    await expect(archived(page, SHIP)).toContainText("dropped");
  });

  test("a critical card can be finished, shelved or dropped from its menu", async ({ page }) => {
    await choose(row(page, LATE), "It's done");
    await expect(title(page, LATE)).toHaveCount(0);
    await choose(row(page, LATE_PR), "Drop it — not happening");
    await expect(title(page, LATE_PR)).toHaveCount(0);
    await choose(row(page, LATE_REVIEW), "Turn it into an idea");

    // Shelved with its date, it is still late: the red band keeps it, alone.
    await expect(rowsOf(band(page, CRITICAL))).toContainText([LATE_REVIEW]);
    await expect(rowsOf(band(page, CRITICAL))).toHaveCount(1);

    await go(page, "Archive");
    await expect(archived(page, LATE)).toContainText("done");
    await expect(archived(page, LATE_PR)).toContainText("dropped");
    await expect(main(page).getByText(LATE_REVIEW, { exact: true })).toHaveCount(0);
  });
});

test.describe("waiting on them", () => {
  test("Chase buys another wait as long as the first", async ({ page }) => {
    await row(page, SANNE).getByRole("button", { name: "Chase", exact: true }).click();
    await expect(title(page, SANNE)).toHaveCount(0);
    await expect(rowsOf(band(page, CHASE))).toContainText([LEGAL]);

    // Chased five days ago with a check-in four days later: the next is in four days.
    await openClient(page, "Eastmoor");
    await tab(page, "Waiting on them").click();
    await expect(row(page, SANNE)).toContainText(`check in ${await niceDay(page, 4)}`);
    await expect(row(page, SANNE)).toContainText("chased two times");
  });

  test("a third chase waits the same window, not the time since it was asked", async ({ page }) => {
    await row(page, LEGAL).getByRole("button", { name: "Chase", exact: true }).click();
    await expect(title(page, LEGAL)).toHaveCount(0);

    // Asked twelve days ago, last chased four days ago for a check-in today.
    await openClient(page, "Kestrel");
    await tab(page, "Waiting on them").click();
    await expect(row(page, LEGAL)).toContainText(`check in ${await niceDay(page, 4)}`);
    await expect(row(page, LEGAL)).toContainText("chased three times");
  });

  test("They replied asks what they said", async ({ page }) => {
    await row(page, SANNE).getByRole("button", { name: "They replied" }).click();
    await expect(row(page, SANNE).getByText("What did they say?")).toBeVisible();
    await expect(row(page, SANNE).getByRole("button", { name: "That settles it" })).toBeVisible();
    await expect(row(page, SANNE).getByRole("button", { name: "Now it's my move" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(row(page, SANNE).getByText("What did they say?")).toHaveCount(0);
    await expect(title(page, SANNE)).toBeVisible();
  });

  test("That settles it archives the waiting-on as replied", async ({ page }) => {
    await row(page, SANNE).getByRole("button", { name: "They replied" }).click();
    await row(page, SANNE).getByRole("button", { name: "That settles it" }).click();
    await expect(title(page, SANNE)).toHaveCount(0);

    await go(page, "Archive");
    await expect(archived(page, SANNE)).toContainText("replied");
  });

  test("Now it's my move will not make a todo without a deadline", async ({ page }) => {
    const waiting = row(page, SANNE);
    await waiting.getByRole("button", { name: "They replied" }).click();
    await waiting.getByRole("button", { name: "Now it's my move" }).click();

    await expect(waiting.getByText("Deadline · required")).toBeVisible();
    await expect(waiting.getByText("⏎ make it a todo · esc keep waiting")).toBeVisible();
    await expect(waiting.getByPlaceholder(DAY_FIELD)).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(waiting.getByText("Deadline · required")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(waiting.getByText("Deadline · required")).toHaveCount(0);
    await expect(band(page, CHASE).getByText(SANNE, { exact: true })).toBeVisible();

    // Opened again, it starts from the question, not from where it was left.
    await waiting.getByRole("button", { name: "They replied" }).click();
    await expect(waiting.getByText("What did they say?")).toBeVisible();
  });

  test("Now it's my move turns the waiting-on into a todo on the day given", async ({ page }) => {
    await row(page, SANNE).getByRole("button", { name: "They replied" }).click();
    await row(page, SANNE).getByRole("button", { name: "Now it's my move" }).click();
    await expect(row(page, SANNE).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("today 17:45");
    await page.keyboard.press("Enter");

    await expect(band(page, DUE).getByText(SANNE, { exact: true })).toBeVisible();
    await expect(band(page, CHASE).getByText(SANNE, { exact: true })).toHaveCount(0);
    await expect(row(page, SANNE)).toContainText("today · 17:45");
    await expect(row(page, SANNE).getByRole("button", { name: "Done", exact: true })).toBeVisible();
    await expect(row(page, SANNE).getByRole("button", { name: "Chase" })).toHaveCount(0);
  });

  test("a todo made for a later day leaves Today", async ({ page }) => {
    await row(page, LEGAL).getByRole("button", { name: "They replied" }).click();
    await row(page, LEGAL).getByRole("button", { name: "Now it's my move" }).click();
    await expect(row(page, LEGAL).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("in 5 days");
    await page.keyboard.press("Enter");
    await expect(title(page, LEGAL)).toHaveCount(0);

    await openClient(page, "Kestrel");
    await expect(tab(page, "Todos")).toHaveAttribute("aria-selected", "true");
    await expect(row(page, LEGAL)).toContainText(await niceDay(page, 5));
  });

  test("a later check-in takes the waiting-on off the page", async ({ page }) => {
    await choose(row(page, SANNE), "Set a check-in…");
    await expect(row(page, SANNE).getByText("Check in when?")).toBeVisible();
    await expect(row(page, SANNE).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("in 4 days");
    await page.keyboard.press("Enter");
    await expect(title(page, SANNE)).toHaveCount(0);

    await openClient(page, "Eastmoor");
    await tab(page, "Waiting on them").click();
    await expect(row(page, SANNE)).toContainText(`check in ${await niceDay(page, 4)}`);
    // Setting a check-in is not a chase.
    await expect(row(page, SANNE)).toContainText("chased once");
  });

  test("a check-in set for today reads as today's", async ({ page }) => {
    await choose(row(page, SANNE), "Set a check-in…");
    await expect(row(page, SANNE).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("today");
    await page.keyboard.press("Enter");

    await expect(row(page, SANNE).getByText("check-in today", { exact: true })).toBeVisible();
    await expect(row(page, SANNE)).not.toContainText("check-in was");
  });

  test("a check-in with a time that has passed shows the time", async ({ page }) => {
    await choose(row(page, SANNE), "Set a check-in…");
    await expect(row(page, SANNE).getByPlaceholder(DAY_FIELD)).toBeFocused();
    // Midnight has always passed, whatever the hour the test runs at.
    await page.keyboard.type("today 00:00");
    await page.keyboard.press("Enter");

    await expect(row(page, SANNE)).toContainText("check-in today · 00:00");
  });

  test("escape puts the check-in question away", async ({ page }) => {
    await choose(row(page, SANNE), "Set a check-in…");
    await expect(row(page, SANNE).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(row(page, SANNE).getByText("Check in when?")).toHaveCount(0);
    await expect(row(page, SANNE)).toContainText(`check-in was ${await weekday(page, -1)}`);
  });

  test("Drop it archives a waiting-on as dropped", async ({ page }) => {
    await choose(row(page, LEGAL), "Drop it — it won't come");
    await expect(title(page, LEGAL)).toHaveCount(0);

    await go(page, "Archive");
    await expect(archived(page, LEGAL)).toContainText("dropped");
  });
});

test.describe("an idea picked up", () => {
  test.beforeEach(async ({ page }) => {
    await openClient(page, "Kestrel");
    await tab(page, "Ideas").click();
    await row(page, ICONS).getByRole("button", { name: "Do it today" }).click();
    await expect(panel(page).getByText(ICONS, { exact: true })).toHaveCount(0);
    await go(page, "Today");
  });

  test("leads today's work, says where it came from, and has no date to miss", async ({ page }) => {
    const rows = rowsOf(band(page, DUE));
    await expect(rows).toContainText([ICONS, SHIP, BRAM, DECK, DUE_PR]);

    await expect(rows.nth(0).getByText("picked up today", { exact: true })).toBeVisible();
    await expect(rows.nth(0)).toContainText(
      `Kestrel · Kestrel Frontend · was an idea since ${await noteDay(page, -81)}`,
    );
    await expect(rows.nth(0).getByRole("button", { name: "Done", exact: true })).toBeVisible();
    await expect(rows.nth(0).getByRole("button", { name: "Back to an idea" })).toBeVisible();
    // Only the picked-up one wears the badge.
    await expect(main(page).getByText("picked up today", { exact: true })).toHaveCount(1);
  });

  test("Back to an idea puts it down, remembering it was started", async ({ page }) => {
    await row(page, ICONS).getByRole("button", { name: "Back to an idea" }).click();
    await expect(title(page, ICONS)).toHaveCount(0);

    await openClient(page, "Kestrel");
    await tab(page, "Ideas").click();
    await expect(row(page, ICONS)).toContainText("was in progress");
  });

  test("its menu offers a deadline, and with one it is an ordinary todo", async ({ page }) => {
    await row(page, ICONS).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(row(page, ICONS))).toHaveText([
      "Edit…",
      "Move…",
      "Give it a deadline…",
      "Turn it into an idea",
      "Drop it — not happening",
    ]);
    await row(page, ICONS).getByRole("button", { name: "Give it a deadline…" }).click();
    await row(page, ICONS).getByRole("button", { name: /^Today/ }).click();

    await expect(row(page, ICONS).getByText("today", { exact: true })).toBeVisible();
    await expect(main(page).getByText("picked up today", { exact: true })).toHaveCount(0);
    await expect(row(page, ICONS).getByRole("button", { name: "Back to an idea" })).toHaveCount(0);
    await expect(row(page, ICONS)).not.toContainText("was an idea since");
  });

  test("ticked off, it is archived as done", async ({ page }) => {
    await tick(page, ICONS);
    await go(page, "Archive");
    await expect(archived(page, ICONS)).toContainText("done");
  });
});

test.describe("the edit sheet", () => {
  async function openEdit(page: Page, text: string) {
    await choose(row(page, text), "Edit…");
    await expect(sheet(page).getByPlaceholder("Title", { exact: true })).toBeFocused();
  }

  test("opens on the title, with what the item already says", async ({ page }) => {
    await openEdit(page, SHIP);
    await expect(sheet(page).getByText("Edit", { exact: true })).toBeVisible();
    await expect(sheet(page).getByPlaceholder("Title", { exact: true })).toHaveValue(SHIP);
    await expect(sheet(page).getByPlaceholder(/^Notes/)).toHaveValue("");
    await expect(sheet(page).getByText("⌘⏎ save · esc dismiss")).toBeVisible();
  });

  test("⏎ in the title saves it", async ({ page }) => {
    await openEdit(page, SHIP);
    await sheet(page).getByPlaceholder("Title", { exact: true }).fill("Ship the redirect map, finally");
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(title(page, "Ship the redirect map, finally")).toBeVisible();
    await expect(title(page, SHIP)).toHaveCount(0);
  });

  test("notes are saved from the keyboard and shown under the title", async ({ page }) => {
    await openEdit(page, SHIP);
    const notes = sheet(page).getByPlaceholder(/^Notes/);
    await notes.fill("Ask Joost which paths moved.\nThe old list is stale.");
    // ⏎ alone is a new line here; the chord saves.
    await notes.press("Enter");
    await expect(sheet(page)).toBeVisible();
    await notes.press("Control+Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, SHIP)).toContainText("Ask Joost which paths moved.");
    await expect(row(page, SHIP)).toContainText("The old list is stale.");

    // And they are there to edit next time.
    await openEdit(page, SHIP);
    await expect(sheet(page).getByPlaceholder(/^Notes/)).toHaveValue(
      "Ask Joost which paths moved.\nThe old list is stale.",
    );
  });

  test("the Save button saves, and emptied notes disappear from the row", async ({ page }) => {
    await openEdit(page, LATE_PR);
    await expect(sheet(page).getByPlaceholder(/^Notes/)).toHaveValue(/github\.com/);
    await sheet(page).getByPlaceholder(/^Notes/).fill("   ");
    await sheet(page).getByRole("button", { name: "Save", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, LATE_PR).getByRole("link")).toHaveCount(0);
    await expect(row(page, LATE_PR)).not.toContainText("Your pull request");
  });

  test("a title cannot be saved empty", async ({ page }) => {
    await openEdit(page, SHIP);
    await sheet(page).getByPlaceholder("Title", { exact: true }).fill("   ");
    await page.keyboard.press("Enter");
    await sheet(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet(page)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(title(page, SHIP)).toBeVisible();
  });

  test("escape, the corner X and a click outside all discard the edit", async ({ page }) => {
    await openEdit(page, SHIP);
    await sheet(page).getByPlaceholder("Title", { exact: true }).fill("Never saved");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);

    await openEdit(page, SHIP);
    await sheet(page).getByPlaceholder("Title", { exact: true }).fill("Never saved");
    await sheet(page).getByRole("button", { name: "Close" }).click();
    await expect(sheet(page)).toHaveCount(0);

    await openEdit(page, SHIP);
    await sheet(page).getByPlaceholder("Title", { exact: true }).fill("Never saved");
    await sheet(page).click({ position: { x: 8, y: 8 } });
    await expect(sheet(page)).toHaveCount(0);

    await expect(title(page, SHIP)).toBeVisible();
    await expect(title(page, "Never saved")).toHaveCount(0);
  });

  test("a critical card and a waiting-on are edited the same way", async ({ page }) => {
    await openEdit(page, LATE);
    await sheet(page).getByPlaceholder("Title", { exact: true }).fill("Send Sanne the agreement");
    await page.keyboard.press("Enter");
    await expect(band(page, CRITICAL).getByText("Send Sanne the agreement", { exact: true })).toBeVisible();

    await openEdit(page, SANNE);
    await sheet(page).getByPlaceholder("Title", { exact: true }).fill("Sanne on staging");
    await page.keyboard.press("Enter");
    await expect(band(page, CHASE).getByText("Sanne on staging", { exact: true })).toBeVisible();
  });
});

test.describe("notes on a row", () => {
  test("a pull request's todo shows its link and whose move it is", async ({ page }) => {
    const card = row(page, LATE_PR);
    const url = "https://github.com/acme/eastmoor-corporate/pull/214";
    await expect(card.getByRole("link", { name: url })).toHaveAttribute("href", url);
    await expect(card).toContainText("Your pull request in acme/eastmoor-corporate.");

    await expect(row(page, LATE_REVIEW)).toContainText("bram-h asked for your review in kestrel/frontend.");
    await expect(row(page, DUE_PR)).toContainText(
      "Assigned to you in acme/ember-portal, opened by sanne-dv.",
    );
    // An item without notes shows no paragraph at all.
    await expect(row(page, SHIP).getByRole("link")).toHaveCount(0);
  });

  test("addresses become links, without the punctuation that follows them", async ({ page }) => {
    await choose(row(page, SHIP), "Edit…");
    await expect(sheet(page).getByPlaceholder("Title", { exact: true })).toBeFocused();
    await sheet(page)
      .getByPlaceholder(/^Notes/)
      .fill("The map is at https://example.com/map. Old one: (www.example.org/old), gone.");
    await sheet(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);

    const links = row(page, SHIP).getByRole("link");
    await expect(links).toHaveText(["https://example.com/map", "www.example.org/old"]);
    await expect(links.nth(0)).toHaveAttribute("href", "https://example.com/map");
    await expect(links.nth(1)).toHaveAttribute("href", "https://www.example.org/old");
    await expect(row(page, SHIP)).toContainText(
      "The map is at https://example.com/map. Old one: (www.example.org/old), gone.",
    );
  });

  test("a link opens in the browser and leaves the app where it is", async ({ page }) => {
    await recordOpens(page);
    const url = "https://github.com/acme/eastmoor-corporate/pull/214";
    await row(page, LATE_PR).getByRole("link", { name: url }).click();

    expect(await opened(page)).toEqual([url]);
    await expect(page).toHaveURL("/");
    await expect(band(page, CRITICAL)).toBeVisible();
  });
});

test.describe("the move sheet", () => {
  async function openMove(page: Page, text: string) {
    await choose(row(page, text), "Move…");
    await expect(sheet(page).getByRole("button", { name: "Move", exact: true })).toBeVisible();
  }

  test("says where the item is now and offers nothing until something changes", async ({ page }) => {
    await openMove(page, LATE);
    await expect(sheet(page).getByText(LATE, { exact: true })).toBeVisible();
    await expect(sheet(page).getByText("now under Eastmoor · Eastmoor Ember · Sanne de Vries")).toBeVisible();
    await expect(sheet(page).getByLabel("Client").locator("option:checked")).toHaveText("Eastmoor");
    await expect(sheet(page).getByLabel("Project").locator("option:checked")).toHaveText("Eastmoor Ember");
    await expect(sheet(page).getByLabel("Client").locator("option")).toHaveText([
      "Eastmoor",
      "Kestrel",
      "Meridian Health",
      "Northlight",
      "Studio Ravel",
    ]);
    await expect(sheet(page).getByRole("button", { name: "Move", exact: true })).toBeDisabled();
    await expect(sheet(page).getByText("⏎ move · esc dismiss")).toBeVisible();
  });

  test("another project of the same client keeps the contact", async ({ page }) => {
    await openMove(page, LATE);
    await sheet(page).getByLabel("Project").selectOption({ label: "Eastmoor Corporate" });
    await sheet(page).getByRole("button", { name: "Move", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, LATE)).toContainText("Eastmoor · Eastmoor Corporate · Sanne de Vries");
  });

  test("no project at all is a place too", async ({ page }) => {
    await openMove(page, SHIP);
    await sheet(page).getByLabel("Project").selectOption({ label: "No project" });
    await sheet(page).getByRole("button", { name: "Move", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, SHIP)).not.toContainText("Eastmoor Corporate");
    await expect(row(page, SHIP).getByText("Eastmoor", { exact: true })).toBeVisible();
  });

  test("another client starts without a project and leaves the contact behind", async ({ page }) => {
    await openMove(page, LATE);
    await sheet(page).getByLabel("Client").selectOption({ label: "Kestrel" });

    await expect(sheet(page).getByLabel("Project").locator("option:checked")).toHaveText("No project");
    await expect(sheet(page).getByLabel("Project").locator("option")).toHaveText([
      "No project",
      "Kestrel Frontend",
      "Kestrel Projects",
    ]);
    await expect(
      sheet(page).getByText("its contact stays behind — they belong to the old client"),
    ).toBeVisible();

    await sheet(page).getByLabel("Project").selectOption({ label: "Kestrel Projects" });
    await sheet(page).getByRole("button", { name: "Move", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, LATE)).toContainText("Kestrel · Kestrel Projects");
    await expect(row(page, LATE)).not.toContainText("Sanne de Vries");
    // Still late, still where late things are.
    await expect(band(page, CRITICAL).getByText(LATE, { exact: true })).toBeVisible();
  });

  test("a client without projects has none to choose", async ({ page }) => {
    await openMove(page, SHIP);
    await sheet(page).getByLabel("Client").selectOption({ label: "Northlight" });

    await expect(sheet(page).getByLabel("Project")).toBeDisabled();
    await expect(sheet(page).getByLabel("Project").locator("option:checked")).toHaveText("No projects");
    // No contact on this one, so nothing is said about leaving one behind.
    await expect(sheet(page).getByText("⏎ move · esc dismiss")).toBeVisible();

    await sheet(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, SHIP).getByText("Northlight", { exact: true })).toBeVisible();
  });

  test("⏎ moves it", async ({ page }) => {
    await openMove(page, SHIP);
    const client = sheet(page).getByLabel("Client");
    await client.selectOption({ label: "Studio Ravel" });
    await client.focus();
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, SHIP).getByText("Studio Ravel", { exact: true })).toBeVisible();
  });

  test("escape leaves it where it was", async ({ page }) => {
    await openMove(page, SHIP);
    const client = sheet(page).getByLabel("Client");
    await client.selectOption({ label: "Kestrel" });
    await client.focus();
    await page.keyboard.press("Escape");

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, SHIP)).toContainText("Eastmoor · Eastmoor Corporate");
  });

  test("a waiting-on moves like anything else", async ({ page }) => {
    await openMove(page, LEGAL);
    await sheet(page).getByLabel("Project").selectOption({ label: "Kestrel Frontend" });
    await sheet(page).getByRole("button", { name: "Move", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, LEGAL)).toContainText("Kestrel · Kestrel Frontend");
  });
});

test.describe("an idea with a date", () => {
  test("a late todo carried to Ideas on the board is still in the critical band", async ({ page }) => {
    const before = await row(page, LATE).textContent();
    await go(page, "Board");
    await carry(page, cards(page, "todo", LATE), lane(page, "idea"));
    await expect(cards(page, "idea", LATE)).toBeVisible();

    await go(page, "Today");
    await expect(band(page, CRITICAL)).toContainText(LATE);
    // The same card it was as a todo: the same words, the same red.
    expect(await row(page, LATE).textContent()).toBe(before);
    await expect(clientNav(page, "Eastmoor")).toContainText("late");
  });

  test("an idea given a date from its sheet shows on Today", async ({ page }) => {
    await expect(title(page, ICONS)).toHaveCount(0);
    await go(page, "Board");
    await cards(page, "idea", ICONS).click();
    await sheet(page).getByRole("button", { name: "Give it a date", exact: true }).click();
    await sheet(page).getByRole("button", { name: /^Today/ }).click();
    await expect(cards(page, "idea", ICONS)).toContainText("today");

    await go(page, "Today");
    await expect(rowsOf(band(page, DUE))).toContainText([ICONS]);
    await expect(row(page, ICONS)).toContainText("today");
    await expect(row(page, ICONS)).not.toContainText("picked up");

    // Ticked off there, it is done like any other.
    await tick(page, ICONS);
    await expect(title(page, ICONS)).toHaveCount(0);
  });
});
