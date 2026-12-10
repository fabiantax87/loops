import { expect, test, type Locator, type Page } from "@playwright/test";
import { archived, go, openApp, rail, row } from "./helpers";
import {
  BRAM,
  DAY_FIELD,
  DUE_PR,
  ICONS,
  LATE,
  LATE_PR,
  LATE_REVIEW,
  LEGAL,
  SANNE,
  SHIP,
  choose,
  clientNav,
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
} from "./today.helpers";

const DRAFT = "Draft the Ember migration cut-over plan";
const PR_97 = "Get PR #97 merged: Paginate /matches so the portal stops timing out";
const PR_221 = "Review PR #221: Cookie banner: remember the choice across subdomains";
const WENDE = "Wende on the subprocessor list";
const IDA = "Ida on the retainer renewal";
const HEARS = "Improve how Eastmoor hears from me — right now only when something breaks";
const REVIEW = "Suggest a quarterly architecture review with Joost";
const PITCH = "Pitch Northlight the monitoring add-on";

const EMPTY_TODOS = "Nothing you owe them. ⌘⇧L when there is.";
const EMPTY_WAITING = "Nobody here owes you an answer.";
const EMPTY_IDEAS = "No loose thoughts for this client.";
const EMPTY_PULLS = "No open pull requests are waiting on you here.";

/** The Projects or Contacts half of the page's upper part. */
function column(page: Page, label: "Projects" | "Contacts"): Locator {
  return main(page).getByText(label, { exact: true }).first().locator("xpath=../..");
}

function projectLine(page: Page, name: string): Locator {
  return column(page, "Projects").getByText(name, { exact: true }).locator("xpath=..");
}

function contacts(page: Page): Locator {
  return column(page, "Contacts").locator("button[aria-expanded]");
}

function contact(page: Page, name: string): Locator {
  return contacts(page).filter({ hasText: name });
}

/** The popover hanging off a contact's name. */
function card(page: Page, name: string): Locator {
  return contact(page, name).locator("xpath=following-sibling::div");
}

function count(page: Page, label: string): Locator {
  return tab(page, label).locator("span");
}

function header(page: Page): Locator {
  return main(page).locator("header");
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test.describe("the upper half", () => {
  test("the header is the client's name and nothing more", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await expect(header(page)).toHaveText("Eastmoor⋯");
  });

  test("projects are listed by name with what is open in each", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await expect(column(page, "Projects").getByText(/^Eastmoor \w+$/)).toHaveText([
      "Eastmoor Corporate",
      "Eastmoor Ember",
    ]);
    await expect(projectLine(page, "Eastmoor Corporate")).toContainText("3 open");
    await expect(projectLine(page, "Eastmoor Ember")).toContainText("5 open");
  });

  test("a project's dot is red for something late, amber for someone to chase, and quiet otherwise", async ({
    page,
  }) => {
    await openClient(page, "Kestrel");
    await expect(projectLine(page, "Kestrel Frontend").locator("span").first()).toHaveClass(/bg-red/);
    await expect(projectLine(page, "Kestrel Projects").locator("span").first()).toHaveClass(/bg-amber/);
    await expect(projectLine(page, "Kestrel Projects")).toContainText("1 open");

    await openClient(page, "Meridian Health");
    await expect(projectLine(page, "Portal rebuild").locator("span").first()).toHaveClass(
      /bg-quiet-dot/,
    );
    await expect(projectLine(page, "Portal rebuild")).toContainText("4 open");
  });

  test("a client with no projects says so", async ({ page }) => {
    await openClient(page, "Northlight");
    await expect(column(page, "Projects").getByText("No projects yet.")).toBeVisible();
  });

  test("contacts are only names, in alphabetical order", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await expect(contacts(page)).toHaveText(["Joost Bakker", "Sanne de Vries", "Wende Prins"]);
    await expect(main(page).getByText("sanne.devries@eastmoor.example")).toHaveCount(0);
  });

  test("a name opens a card with the project, role and address", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await contact(page, "Sanne de Vries").click();

    await expect(contact(page, "Sanne de Vries")).toHaveAttribute("aria-expanded", "true");
    await expect(card(page, "Sanne de Vries")).toContainText("Sanne de Vries");
    await expect(card(page, "Sanne de Vries").getByText("Ember · lead", { exact: true })).toBeVisible();
    await expect(
      card(page, "Sanne de Vries").getByRole("button", { name: "sanne.devries@eastmoor.example" }),
    ).toBeVisible();
    await expect(card(page, "Sanne de Vries").getByRole("button", { name: "Edit" })).toBeVisible();
    await expect(card(page, "Sanne de Vries").getByRole("button", { name: "Remove" })).toBeVisible();
  });

  test("the card shows only what is known about someone", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await contact(page, "Wende Prins").click();
    await expect(card(page, "Wende Prins").getByText("legal", { exact: true })).toBeVisible();
    await expect(card(page, "Wende Prins").getByRole("button")).toHaveText(["Edit", "Remove"]);

    await contact(page, "Joost Bakker").click();
    await expect(card(page, "Wende Prins")).toHaveCount(0);
    await expect(card(page, "Joost Bakker").getByText("Corporate", { exact: true })).toBeVisible();

    await openClient(page, "Northlight");
    await contact(page, "Ida Sørensen").click();
    await expect(card(page, "Ida Sørensen").getByRole("button")).toHaveText([
      "ida@northlight.example",
      "Edit",
      "Remove",
    ]);
  });

  test("the card closes on the name again, on escape, and on a click elsewhere", async ({ page }) => {
    await openClient(page, "Eastmoor");
    const name = contact(page, "Sanne de Vries");

    await name.click();
    await expect(card(page, "Sanne de Vries")).toBeVisible();
    await name.click();
    await expect(card(page, "Sanne de Vries")).toHaveCount(0);

    await name.click();
    await page.keyboard.press("Escape");
    await expect(card(page, "Sanne de Vries")).toHaveCount(0);

    await name.click();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(card(page, "Sanne de Vries")).toHaveCount(0);
    await expect(name).toHaveAttribute("aria-expanded", "false");
  });

  test("an address opens a message to them in the browser", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await recordOpens(page);
    await contact(page, "Sanne de Vries").click();
    await card(page, "Sanne de Vries")
      .getByRole("button", { name: "sanne.devries@eastmoor.example" })
      .click();

    expect(await opened(page)).toEqual([
      "https://mail.google.com/mail/?view=cm&fs=1&to=sanne.devries%40eastmoor.example",
    ]);
  });
});

test.describe("the tabs", () => {
  test("count what is open of each kind, and open on the first with anything in it", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await expect(page.getByRole("tab")).toHaveText([
      /^Todos\s*7$/,
      /^Waiting on them\s*2$/,
      /^Ideas\s*2$/,
      /^Pull requests\s*4$/,
    ]);
    await expect(tab(page, "Todos")).toHaveAttribute("aria-selected", "true");
    await expect(tab(page, "Ideas")).toHaveAttribute("aria-selected", "false");

    await openClient(page, "Northlight");
    await expect(page.getByRole("tab")).toHaveText([
      /^Todos\s*0$/,
      /^Waiting on them\s*1$/,
      /^Ideas\s*1$/,
    ]);
    await expect(tab(page, "Waiting on them")).toHaveAttribute("aria-selected", "true");
    await expect(panel(page).getByText(IDA, { exact: true })).toBeVisible();
  });

  test("a count takes the colour of the worst thing behind it", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await expect(count(page, "Todos")).toHaveClass(/text-red/);
    await expect(count(page, "Waiting on them")).toHaveClass(/text-amber/);
    await expect(count(page, "Ideas")).not.toHaveClass(/text-(red|amber)/);
    await expect(count(page, "Pull requests")).toHaveClass(/text-red/);

    await openClient(page, "Meridian Health");
    for (const label of ["Todos", "Waiting on them", "Ideas", "Pull requests"]) {
      await expect(count(page, label)).not.toHaveClass(/text-(red|amber)/);
    }
  });

  test("todos run late first, then by deadline", async ({ page }) => {
    await openClient(page, "Eastmoor");
    const rows = rowsOf(panel(page));
    await expect(rows).toContainText([LATE_PR, LATE, SHIP, DUE_PR, PR_97, PR_221, DRAFT]);

    await expect(rows.nth(0)).toContainText("5 days past");
    await expect(rows.nth(1)).toContainText("3 days past");
    // The page says whose these are, so neither row repeats it.
    await expect(rows.nth(1).getByText("Ember · Sanne de Vries", { exact: true })).toBeVisible();
    await expect(rows.nth(2).getByText("today", { exact: true })).toBeVisible();
    await expect(rows.nth(2).getByText("Corporate", { exact: true })).toBeVisible();
    await expect(rows.nth(4)).toContainText(await niceDay(page, 4));
    await expect(rows.nth(5)).toContainText(await niceDay(page, 5));
    await expect(rows.nth(6)).toContainText(await niceDay(page, 9));

    // Late ones are the critical card; the rest carry their check.
    await expect(panel(page).getByRole("button", { name: "Reschedule", exact: true })).toHaveCount(2);
    await expect(panel(page).getByRole("button", { name: "Done", exact: true })).toHaveCount(5);
  });

  test("waiting-ons put the ones to chase first and say when they were asked", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Waiting on them").click();
    await expect(tab(page, "Waiting on them")).toHaveAttribute("aria-selected", "true");
    await expect(tab(page, "Todos")).toHaveAttribute("aria-selected", "false");

    const rows = rowsOf(panel(page));
    await expect(rows).toContainText([SANNE, WENDE]);
    await expect(rows.nth(0)).toContainText("check-in passed");
    await expect(rows.nth(0)).toContainText(
      `Ember · Sanne de Vries · asked ${await noteDay(page, -8)} · chased once`,
    );
    await expect(rows.nth(1)).toContainText(`check in ${await niceDay(page, 12)}`);
    await expect(rows.nth(1)).toContainText(`Wende Prins · asked ${await noteDay(page, -2)}`);
    await expect(rows.nth(1)).not.toContainText("chased");
    await expect(panel(page).getByRole("button", { name: "Chase", exact: true })).toHaveCount(2);
  });

  test("a waiting-on with no check-in says so", async ({ page }) => {
    await openClient(page, "Northlight");
    await expect(row(page, IDA)).toContainText("no check-in");
    await expect(row(page, IDA)).toContainText(`Ida Sørensen · asked ${await noteDay(page, -3)}`);
  });

  test("ideas run oldest first, and one once started says so", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Ideas").click();
    const rows = rowsOf(panel(page));
    await expect(rows).toContainText([HEARS, REVIEW]);
    await expect(rows.nth(1).getByText("Joost Bakker", { exact: true })).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Do it today" })).toHaveCount(2);
    await expect(panel(page).getByRole("button", { name: "Not relevant" })).toHaveCount(2);
    await expect(panel(page)).not.toContainText("was in progress");

    await openClient(page, "Kestrel");
    await expect(tab(page, "Ideas")).toHaveAttribute("aria-selected", "true");
    await expect(row(page, ICONS)).toContainText("was in progress");
  });

  test("pull requests are grouped by project, oldest first, with whose move each is", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Pull requests").click();

    const groups = rowsOf(panel(page));
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0).locator("> span")).toHaveText("Corporate");
    await expect(groups.nth(1).locator("> span")).toHaveText("Ember");

    const corporate = groups.nth(0).getByRole("button");
    await expect(corporate).toContainText([
      "Redirect map for the retired /donor pages",
      "Cookie banner: remember the choice across subdomains",
    ]);
    await expect(corporate.nth(0)).toContainText("acme/eastmoor-corporate #214 · yours");
    await expect(corporate.nth(0)).toContainText("open 12 days");
    await expect(corporate.nth(1)).toContainText(
      "acme/eastmoor-corporate #221 · joost-bakker asked for your review",
    );
    await expect(corporate.nth(1)).toContainText("open 2 days");

    const ember = groups.nth(1).getByRole("button");
    await expect(ember).toContainText([
      "Fix date picker overflow on the allocation form",
      "Paginate /matches so the portal stops timing out",
    ]);
    await expect(ember.nth(0)).toContainText("acme/ember-portal #482 · assigned to you");
    await expect(ember.nth(0)).toContainText("open 7 days");
  });

  test("a pull request is red only while the todo it made is late", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Pull requests").click();
    const late = panel(page).getByRole("button", { name: /Redirect map/ });
    await expect(late.getByText("open 12 days")).toHaveClass(/text-red/);
    await expect(
      panel(page).getByRole("button", { name: /Cookie banner/ }).getByText("open 2 days"),
    ).not.toHaveClass(/text-red/);

    await tab(page, "Todos").click();
    await row(page, LATE_PR).getByRole("button", { name: "Reschedule", exact: true }).click();
    await row(page, LATE_PR).getByRole("button", { name: /^Tomorrow/ }).click();
    await expect(row(page, LATE_PR)).toContainText(await niceDay(page, 1));

    await tab(page, "Pull requests").click();
    await expect(late.getByText("open 12 days")).not.toHaveClass(/text-red/);
    await expect(count(page, "Pull requests")).not.toHaveClass(/text-red/);
  });

  test("a draft says so, and a single project is not named twice", async ({ page }) => {
    await openClient(page, "Kestrel");
    await tab(page, "Pull requests").click();
    await expect(panel(page).getByRole("button", { name: /Token pipeline/ })).toContainText(
      "kestrel/frontend #1051 · yours · draft",
    );
    await expect(panel(page).getByRole("button", { name: /Token pipeline/ })).toContainText("open 1 day");
    await expect(panel(page).getByRole("button", { name: /Token pipeline/ })).not.toContainText("1 days");
    // Two projects, so the one with pull requests is named.
    await expect(rowsOf(panel(page)).locator("> span")).toHaveText("Frontend");

    await openClient(page, "Meridian Health");
    await expect(tab(page, "Pull requests")).toHaveAttribute("aria-selected", "true");
    await expect(panel(page).getByRole("button")).toHaveCount(1);
    await expect(rowsOf(panel(page)).locator("> span")).toHaveCount(0);
  });

  test("a pull request opens on GitHub", async ({ page }) => {
    await openClient(page, "Meridian Health");
    await tab(page, "Pull requests").click();
    await recordOpens(page);
    await panel(page).getByRole("button", { name: /Appointment list/ }).click();

    expect(await opened(page)).toEqual(["https://github.com/meridian-health/portal/pull/63"]);
  });

  test("a client with no repository has no pull requests tab", async ({ page }) => {
    await openClient(page, "Studio Ravel");
    await expect(page.getByRole("tab")).toHaveCount(3);
    await expect(tab(page, "Pull requests")).toHaveCount(0);
  });

  test("the tab picked carries over to the next client, when it has one", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Pull requests").click();

    await openClient(page, "Kestrel");
    await expect(tab(page, "Pull requests")).toHaveAttribute("aria-selected", "true");

    // Northlight has no such tab, and falls back to its first with content.
    await openClient(page, "Northlight");
    await expect(tab(page, "Waiting on them")).toHaveAttribute("aria-selected", "true");
  });

  test("an empty tab says so in a sentence", async ({ page }) => {
    await openClient(page, "Northlight");
    await tab(page, "Todos").click();
    await expect(panel(page)).toHaveText(EMPTY_TODOS);

    await tab(page, "Ideas").click();
    await expect(panel(page)).not.toContainText(EMPTY_IDEAS);
    await row(page, PITCH).getByRole("button", { name: "Not relevant" }).click();
    await expect(panel(page)).toHaveText(EMPTY_IDEAS);

    await tab(page, "Waiting on them").click();
    await row(page, IDA).getByRole("button", { name: "They replied" }).click();
    await row(page, IDA).getByRole("button", { name: "That settles it" }).click();
    await expect(panel(page)).toHaveText(EMPTY_WAITING);

    await expect(page.getByRole("tab")).toHaveText([
      /^Todos\s*0$/,
      /^Waiting on them\s*0$/,
      /^Ideas\s*0$/,
    ]);
  });
});

test.describe("acting on a row", () => {
  test("ticking a todo off takes it from the count and into the archive", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await row(page, SHIP).getByRole("button", { name: "Done", exact: true }).click();

    await expect(panel(page).getByText(SHIP, { exact: true })).toHaveCount(0);
    await expect(count(page, "Todos")).toHaveText("6");
    await expect(projectLine(page, "Eastmoor Corporate")).toContainText("2 open");

    await go(page, "Archive");
    await expect(archived(page, SHIP)).toContainText("done");
  });

  test("rescheduling a client's only late todo takes the red off the page and the rail", async ({
    page,
  }) => {
    await openClient(page, "Kestrel");
    await tab(page, "Todos").click();
    await expect(clientNav(page, "Kestrel")).toContainText("1 late");

    await row(page, LATE_REVIEW).getByRole("button", { name: "Reschedule", exact: true }).click();
    await row(page, LATE_REVIEW).getByRole("button", { name: /^Tomorrow/ }).click();

    await expect(row(page, LATE_REVIEW)).toContainText(await niceDay(page, 1));
    await expect(row(page, LATE_REVIEW).getByRole("button", { name: "Done", exact: true })).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Reschedule", exact: true })).toHaveCount(0);
    await expect(count(page, "Todos")).not.toHaveClass(/text-red/);
    await expect(projectLine(page, "Kestrel Frontend").locator("span").first()).not.toHaveClass(
      /bg-red/,
    );
    await expect(clientNav(page, "Kestrel")).not.toContainText("late");
  });

  test("the todo menu works here as it does on Today", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await row(page, DRAFT).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(row(page, DRAFT))).toHaveText([
      "Edit…",
      "Move…",
      "Reschedule…",
      "Turn it into an idea",
      "Drop it — not happening",
    ]);
    await row(page, DRAFT).getByRole("button", { name: "Turn it into an idea" }).click();

    await expect(panel(page).getByText(DRAFT, { exact: true })).toHaveCount(0);
    await expect(count(page, "Todos")).toHaveText("6");
    await expect(count(page, "Ideas")).toHaveText("3");
    await tab(page, "Ideas").click();
    // It takes the day it was written as its age, which makes it the youngest.
    await expect(rowsOf(panel(page))).toContainText([HEARS, REVIEW, DRAFT]);
  });

  test("a chase re-arms the check-in and takes the amber away", async ({ page }) => {
    await openClient(page, "Kestrel");
    await tab(page, "Waiting on them").click();
    await expect(row(page, LEGAL)).toContainText("check-in passed");
    await expect(count(page, "Waiting on them")).toHaveClass(/text-amber/);

    await row(page, LEGAL).getByRole("button", { name: "Chase", exact: true }).click();

    await expect(row(page, LEGAL)).toContainText(`check in ${await niceDay(page, 4)}`);
    await expect(row(page, LEGAL)).toContainText("chased three times");
    await expect(count(page, "Waiting on them")).toHaveText("1");
    await expect(count(page, "Waiting on them")).not.toHaveClass(/text-amber/);
    await expect(projectLine(page, "Kestrel Projects").locator("span").first()).not.toHaveClass(
      /bg-amber/,
    );
  });

  test("a waiting-on with no window to repeat gets five days", async ({ page }) => {
    await openClient(page, "Northlight");
    await row(page, IDA).getByRole("button", { name: "Chase", exact: true }).click();
    await expect(row(page, IDA)).toContainText(`check in ${await niceDay(page, 5)}`);
    await expect(row(page, IDA)).toContainText("chased once");
  });

  test("a reply that makes it my move turns the waiting-on into a todo", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Waiting on them").click();
    await row(page, WENDE).getByRole("button", { name: "They replied" }).click();
    await row(page, WENDE).getByRole("button", { name: "Now it's my move" }).click();
    await expect(row(page, WENDE).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("in 3 days");
    await page.keyboard.press("Enter");

    await expect(panel(page).getByText(WENDE, { exact: true })).toHaveCount(0);
    await expect(count(page, "Waiting on them")).toHaveText("1");
    await expect(count(page, "Todos")).toHaveText("8");

    await tab(page, "Todos").click();
    await expect(row(page, WENDE)).toContainText(await niceDay(page, 3));
    await expect(row(page, WENDE).getByRole("button", { name: "Done", exact: true })).toBeVisible();
  });

  test("a check-in can be set from the row", async ({ page }) => {
    await openClient(page, "Northlight");
    await choose(row(page, IDA), "Set a check-in…");
    await expect(row(page, IDA).getByPlaceholder(DAY_FIELD)).toBeFocused();
    await page.keyboard.type("in 6 days");
    await page.keyboard.press("Enter");

    await expect(row(page, IDA)).toContainText(`check in ${await niceDay(page, 6)}`);
    await expect(row(page, IDA)).not.toContainText("chased");
  });

  test("an idea done today becomes a picked-up todo, and can be put back", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Ideas").click();
    await row(page, REVIEW).getByRole("button", { name: "Do it today" }).click();

    await expect(panel(page).getByText(REVIEW, { exact: true })).toHaveCount(0);
    await expect(count(page, "Ideas")).toHaveText("1");
    await expect(count(page, "Todos")).toHaveText("8");

    await tab(page, "Todos").click();
    await expect(row(page, REVIEW)).toContainText("picked up today");
    await expect(row(page, REVIEW).getByRole("button", { name: "Done", exact: true })).toBeVisible();
    // Late things still lead; the undated one comes straight after them.
    await expect(rowsOf(panel(page)).nth(2)).toContainText(REVIEW);

    await row(page, REVIEW).getByRole("button", { name: "Back to an idea" }).click();
    await expect(count(page, "Todos")).toHaveText("7");
    await tab(page, "Ideas").click();
    await expect(row(page, REVIEW)).toContainText("was in progress");
  });

  test("an idea that is not relevant is dropped into the archive", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Ideas").click();
    await row(page, HEARS).getByRole("button", { name: "Not relevant" }).click();
    await expect(rowsOf(panel(page))).toContainText([REVIEW]);

    await go(page, "Archive");
    await expect(archived(page, HEARS)).toContainText("dropped");
  });

  test("an idea's menu edits, moves, and offers it a date", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Ideas").click();
    await row(page, HEARS).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(row(page, HEARS))).toHaveText(["Edit…", "Move…", "Give it a date…"]);
  });

  test("an idea given a date says so on its row, and can lose it again", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Ideas").click();
    await expect(count(page, "Ideas")).not.toHaveClass(/text-red/);

    await choose(row(page, HEARS), "Give it a date…");
    await row(page, HEARS).getByRole("button", { name: /^Tomorrow/ }).click();
    await expect(row(page, HEARS)).toContainText(await niceDay(page, 1));
    await expect(row(page, HEARS).getByRole("button", { name: "Do it today" })).toBeVisible();
    await expect(count(page, "Ideas")).not.toHaveClass(/text-red/);

    await choose(row(page, HEARS), "Reschedule…");
    await row(page, HEARS).getByRole("button", { name: "No date" }).click();
    await expect(row(page, HEARS)).not.toContainText(await niceDay(page, 1));
  });

  test("a late todo turned into an idea is the red card on the ideas tab", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await choose(row(page, LATE), "Turn it into an idea");

    await expect(panel(page).getByText(LATE, { exact: true })).toHaveCount(0);
    await expect(count(page, "Ideas")).toHaveClass(/text-red/);
    await tab(page, "Ideas").click();
    // Late, so it leads the tab, with the way out a late todo has.
    await expect(rowsOf(panel(page)).first()).toContainText(LATE);
    await expect(row(page, LATE)).toContainText("past");
    await expect(row(page, LATE).getByRole("button", { name: "Reschedule", exact: true })).toBeVisible();
    await expect(projectLine(page, "Eastmoor Ember").locator("span").first()).toHaveClass(/bg-red/);
  });

  test("an item moved to another client leaves this page for that one", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await tab(page, "Ideas").click();
    await choose(row(page, REVIEW), "Move…");
    await sheet(page).getByLabel("Client").selectOption({ label: "Northlight" });
    await sheet(page).getByRole("button", { name: "Move", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(panel(page).getByText(REVIEW, { exact: true })).toHaveCount(0);
    await expect(count(page, "Ideas")).toHaveText("1");

    await openClient(page, "Northlight");
    await expect(count(page, "Ideas")).toHaveText("2");
    await tab(page, "Ideas").click();
    await expect(panel(page).getByText(REVIEW, { exact: true })).toBeVisible();
    // Joost belongs to Eastmoor, and stayed there.
    await expect(row(page, REVIEW)).not.toContainText("Joost Bakker");
  });

  test("an edited title shows on the row", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await choose(row(page, SHIP), "Edit…");
    const field = sheet(page).getByPlaceholder("Title", { exact: true });
    await expect(field).toBeFocused();
    await field.fill("Ship the redirects");
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(panel(page).getByText("Ship the redirects", { exact: true })).toBeVisible();
  });
});

test.describe("the add button", () => {
  const TITLE = "Something you owe…";

  test("names what the open tab holds, and is absent on pull requests", async ({ page }) => {
    await openClient(page, "Eastmoor");
    const list = page.getByRole("tablist");
    await expect(list.getByRole("button", { name: "New todo" })).toBeVisible();

    await tab(page, "Waiting on them").click();
    await expect(list.getByRole("button", { name: "New waiting-on" })).toBeVisible();
    await expect(list.getByRole("button", { name: "New todo" })).toHaveCount(0);

    await tab(page, "Ideas").click();
    await expect(list.getByRole("button", { name: "New idea" })).toBeVisible();

    await tab(page, "Pull requests").click();
    await expect(list.getByRole("button", { name: /^New/ })).toHaveCount(0);
  });

  test("opens capture as a todo already routed to this client", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await page.getByRole("button", { name: "New todo" }).click();
    await expect(sheet(page).getByPlaceholder(TITLE)).toBeFocused();
    await page.keyboard.type("Order zinc brackets");

    await expect(sheet(page).getByLabel("Client").locator("option:checked")).toHaveText("Eastmoor");
    await expect(sheet(page).getByText("from this page")).toBeVisible();
    // Two projects, so none is assumed.
    await expect(sheet(page).getByLabel("Project").locator("option:checked")).toHaveText(
      "— no project —",
    );
  });

  test("a todo captured here needs its deadline, then joins the list", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await page.getByRole("button", { name: "New todo" }).click();
    await expect(sheet(page).getByPlaceholder(TITLE)).toBeFocused();
    await page.keyboard.type("Order zinc brackets");
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByText("a todo needs a deadline")).toBeVisible();

    const deadline = sheet(page).getByPlaceholder("mon · fri 15:00 · in 3 days");
    await deadline.click();
    await expect(deadline).toBeFocused();
    await page.keyboard.type("in 2 days");
    await expect(sheet(page).getByText(await niceDay(page, 2), { exact: true })).toBeVisible();
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(count(page, "Todos")).toHaveText("8");
    await expect(row(page, "Order zinc brackets")).toContainText(await niceDay(page, 2));
  });

  test("a client's only project is filled in", async ({ page }) => {
    await openClient(page, "Studio Ravel");
    await tab(page, "Ideas").click();
    await page.getByRole("button", { name: "New idea" }).click();
    const field = sheet(page).getByPlaceholder("Something worth doing one day…");
    await expect(field).toBeFocused();
    await page.keyboard.type("Sketch a zinc monogram");

    await expect(sheet(page).getByLabel("Client").locator("option:checked")).toHaveText("Studio Ravel");
    await expect(sheet(page).getByLabel("Project").locator("option:checked")).toHaveText(
      "Ravel Rebrand",
    );
    // An idea has no date to ask for.
    await expect(sheet(page).getByText("no date — it waits for a quiet day")).toBeVisible();
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(count(page, "Ideas")).toHaveText("2");
    await expect(row(page, "Sketch a zinc monogram").getByText("Ravel Rebrand", { exact: true })).toBeVisible();
  });

  test("a waiting-on captured here may go without a check-in", async ({ page }) => {
    await openClient(page, "Northlight");
    await page.getByRole("button", { name: "New waiting-on" }).click();
    await expect(sheet(page).getByPlaceholder("What you're waiting on, and who has it…")).toBeFocused();
    await page.keyboard.type("Zinc supplier quote");
    await expect(sheet(page).getByText("or leave it open")).toBeVisible();
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(count(page, "Waiting on them")).toHaveText("2");
    await expect(row(page, "Zinc supplier quote")).toContainText("no check-in");
    await expect(row(page, "Zinc supplier quote")).toContainText(`asked ${await noteDay(page, 0)}`);
  });

  test("naming someone else's contact routes away from this page", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await page.getByRole("button", { name: "New todo" }).click();
    await expect(sheet(page).getByPlaceholder(TITLE)).toBeFocused();
    await page.keyboard.type("Ping Bram about zinc");

    await expect(sheet(page).getByLabel("Client").locator("option:checked")).toHaveText("Kestrel");
    await expect(sheet(page).getByText("routed from “Bram Hendriks”")).toBeVisible();
    await expect(sheet(page).getByText("from this page")).toHaveCount(0);
  });

  test("escape puts capture away and adds nothing", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await page.getByRole("button", { name: "New todo" }).click();
    await expect(sheet(page).getByPlaceholder(TITLE)).toBeFocused();
    await page.keyboard.type("Order zinc brackets");
    await page.keyboard.press("Escape");

    await expect(sheet(page)).toHaveCount(0);
    await expect(count(page, "Todos")).toHaveText("7");
  });
});

test.describe("the client's own menu", () => {
  test("offers editing, the leading toggle and archiving", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await header(page).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(header(page))).toHaveText(["Edit…", "I'm not leading this", "Archive client"]);
    await page.keyboard.press("Escape");

    await openClient(page, "Kestrel");
    await header(page).getByRole("button", { name: "More", exact: true }).click();
    await expect(menuOf(header(page))).toHaveText(["Edit…", "I'm leading this", "Archive client"]);
  });

  test("leading a client moves it to the rail's Leading band, and back", async ({ page }) => {
    const leading = page.locator("nav").getByText("Leading", { exact: true }).locator("xpath=..");
    const rest = page.locator("nav").getByText("Clients", { exact: true }).locator("xpath=..");
    await expect(leading.getByRole("button")).toHaveText([/^Eastmoor/, /^Meridian Health/]);

    await openClient(page, "Kestrel");
    await choose(header(page), "I'm leading this");
    await expect(leading.getByRole("button")).toHaveText([
      /^Eastmoor/,
      /^Kestrel/,
      /^Meridian Health/,
    ]);
    await expect(rest.getByRole("button")).toHaveText([/^Northlight/, /^Studio Ravel/]);

    await choose(header(page), "I'm not leading this");
    await expect(leading.getByRole("button")).toHaveText([/^Eastmoor/, /^Meridian Health/]);
    await expect(rest.getByRole("button")).toHaveText([/^Kestrel/, /^Northlight/, /^Studio Ravel/]);
  });

  test("Edit… renames the client everywhere", async ({ page }) => {
    await openClient(page, "Northlight");
    await choose(header(page), "Edit…");
    await expect(sheet(page).getByText("Edit client")).toBeVisible();
    const field = sheet(page).getByPlaceholder("Client name");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("Northlight");
    await expect(sheet(page).getByText("⏎ save · esc dismiss")).toBeVisible();

    await field.fill("Northlight Studio");
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Northlight Studio");
    await expect(rail(page, "Northlight Studio")).toBeVisible();
    await go(page, "Board");
    await expect(main(page).getByText("Northlight Studio").first()).toBeVisible();
  });

  test("a client cannot take another's name, or none", async ({ page }) => {
    await openClient(page, "Northlight");
    await choose(header(page), "Edit…");
    const field = sheet(page).getByPlaceholder("Client name");
    await expect(field).toBeFocused();
    const save = sheet(page).getByRole("button", { name: "Save", exact: true });

    await field.fill("kestrel");
    await expect(sheet(page).getByText("there is already a client by that name")).toBeVisible();
    await expect(save).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toBeVisible();

    await field.fill("  ");
    await expect(save).toBeDisabled();

    // Its own name, in other capitals, is no clash.
    await field.fill("NORTHLIGHT");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("NORTHLIGHT");
  });

  test("escape leaves the name alone", async ({ page }) => {
    await openClient(page, "Northlight");
    await choose(header(page), "Edit…");
    const field = sheet(page).getByPlaceholder("Client name");
    await expect(field).toBeFocused();
    await field.fill("Somebody else");
    await page.keyboard.press("Escape");

    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Northlight");
  });

  test("Archive client takes it off the rail and returns to Today", async ({ page }) => {
    await openClient(page, "Northlight");
    await choose(header(page), "Archive client");

    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
    await expect(main(page).getByText("Due today", { exact: true })).toBeVisible();
    await expect(clientNav(page, "Northlight")).toHaveCount(0);
    await expect(clientNav(page, "Kestrel")).toBeVisible();
  });
});

test.describe("the project sheet", () => {
  const NAME = "Project name";
  const REPOS = /^GitHub repositories/;

  function edit(page: Page, name: string) {
    return projectLine(page, name).getByRole("button", { name: "edit", exact: true }).click();
  }

  test("adds a project with nothing open in it", async ({ page }) => {
    await openClient(page, "Northlight");
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(sheet(page).getByText("New project")).toBeVisible();
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    await expect(sheet(page).getByText("⏎ add · esc dismiss")).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Add project" })).toBeDisabled();

    await page.keyboard.type("Design system");
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(projectLine(page, "Design system")).toContainText("0 open");
    await expect(column(page, "Projects").getByText("No projects yet.")).toHaveCount(0);
  });

  test("the button adds it too, and escape adds nothing", async ({ page }) => {
    await openClient(page, "Northlight");
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    await page.keyboard.type("Never made");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(column(page, "Projects").getByText("No projects yet.")).toBeVisible();

    await page.getByRole("button", { name: "Add project" }).click();
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    await page.keyboard.type("Retainer");
    await sheet(page).getByRole("button", { name: "Add project" }).click();
    await expect(projectLine(page, "Retainer")).toBeVisible();
  });

  test("a client cannot have two projects of one name", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    await page.keyboard.type("eastmoor ember");

    await expect(
      sheet(page).getByText("this client already has a project by that name"),
    ).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Add project" })).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toBeVisible();
  });

  test("editing shows the name and its repositories, and a rename reaches the rows", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await edit(page, "Eastmoor Ember");
    await expect(sheet(page).getByText("Edit project")).toBeVisible();
    const name = sheet(page).getByPlaceholder(NAME);
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("Eastmoor Ember");
    await expect(sheet(page).getByPlaceholder(REPOS)).toHaveValue("acme/ember-api, acme/ember-portal");
    await expect(sheet(page).getByText("⏎ save · esc dismiss")).toBeVisible();

    await name.fill("Eastmoor Blaze");
    await sheet(page).getByRole("button", { name: "Save", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(projectLine(page, "Eastmoor Blaze")).toContainText("5 open");
    await expect(row(page, LATE).getByText("Blaze · Sanne de Vries", { exact: true })).toBeVisible();
  });

  test("a repository has to read as owner/name", async ({ page }) => {
    await openClient(page, "Studio Ravel");
    await edit(page, "Ravel Rebrand");
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    await sheet(page).getByPlaceholder(REPOS).fill("ravel/site, nonsense");

    await expect(sheet(page).getByText("“nonsense” doesn't read as owner/name")).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  });

  test("a repository with nothing open gives the client an empty pull requests tab", async ({ page }) => {
    await openClient(page, "Studio Ravel");
    await edit(page, "Ravel Rebrand");
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    // Pasted as a link, it is still read as owner/name.
    await sheet(page).getByPlaceholder(REPOS).fill("https://github.com/ravel/site/pull/3");
    await sheet(page).getByPlaceholder(REPOS).press("Enter");
    await expect(sheet(page)).toHaveCount(0);

    await expect(tab(page, "Pull requests")).toHaveText(/0$/);
    await tab(page, "Pull requests").click();
    await expect(panel(page)).toHaveText(EMPTY_PULLS);

    await edit(page, "Ravel Rebrand");
    await expect(sheet(page).getByPlaceholder(REPOS)).toHaveValue("ravel/site");
  });

  test("an unclaimed repository is one click away, and brings its pull request and a todo", async ({
    page,
  }) => {
    await openClient(page, "Studio Ravel");
    await edit(page, "Ravel Rebrand");
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    await expect(sheet(page).getByText("open pull requests, no project yet")).toBeVisible();
    await sheet(page).getByRole("button", { name: "+ acme/internal-tools" }).click();

    await expect(sheet(page).getByPlaceholder(REPOS)).toHaveValue("acme/internal-tools");
    await expect(sheet(page).getByRole("button", { name: "+ acme/internal-tools" })).toHaveCount(0);
    await sheet(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);

    // Opened five days ago, so its week runs out in two.
    const todo = "Review PR #12: Bump the deploy action to node 24";
    await expect(row(page, todo)).toContainText(await niceDay(page, 2));
    await expect(row(page, todo)).toContainText("dependabot[bot] asked for your review in acme/internal-tools.");

    await tab(page, "Pull requests").click();
    const pull = panel(page).getByRole("button", { name: /Bump the deploy action/ });
    await expect(pull).toContainText("acme/internal-tools #12 · dependabot[bot] asked for your review");
    await expect(pull).toContainText("open 5 days");
  });

  test("naming another project's repository moves it, and says so first", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await edit(page, "Eastmoor Corporate");
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    await sheet(page).getByPlaceholder(REPOS).fill("acme/eastmoor-corporate, acme/ember-api");
    await expect(sheet(page).getByText("acme/ember-api moves here from Eastmoor Ember")).toBeVisible();
    await sheet(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet(page)).toHaveCount(0);

    await tab(page, "Pull requests").click();
    const groups = rowsOf(panel(page));
    await expect(groups.nth(0).getByRole("button")).toHaveCount(3);
    await expect(groups.nth(1).getByRole("button")).toHaveCount(1);
    await expect(groups.nth(0)).toContainText("Paginate /matches so the portal stops timing out");
  });

  test("removing a project keeps its items, without the project", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await projectLine(page, "Eastmoor Corporate").getByRole("button", { name: "remove" }).click();

    await expect(column(page, "Projects").getByText("Eastmoor Corporate")).toHaveCount(0);
    await expect(projectLine(page, "Eastmoor Ember")).toContainText("5 open");
    await expect(count(page, "Todos")).toHaveText("7");
    await expect(row(page, SHIP)).not.toContainText("Corporate");
    // Its repositories went with it, so their pull requests are no longer listed.
    await expect(count(page, "Pull requests")).toHaveText("2");
  });
});

test.describe("the contact sheet", () => {
  const WHAT = /^What they do/;
  const EMAIL = "someone@client.nl (optional)";

  async function openNew(page: Page) {
    await page.getByRole("button", { name: "Add contact" }).click();
    await expect(sheet(page).getByText("New contact")).toBeVisible();
    await expect(sheet(page).getByPlaceholder("Name", { exact: true })).toBeFocused();
  }

  test("adds someone with a role, an address and a project", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await openNew(page);
    await expect(sheet(page).getByText("⏎ add · esc dismiss")).toBeVisible();
    await expect(sheet(page).getByText("their project, if only one")).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Add contact" })).toBeDisabled();

    await page.keyboard.type("Anouk Visser");
    await sheet(page).getByPlaceholder(WHAT).fill("ops");
    await sheet(page).getByPlaceholder(EMAIL).fill("anouk@eastmoor.example");
    await sheet(page).getByRole("button", { name: "Eastmoor Corporate" }).click();
    await sheet(page).getByRole("button", { name: "Add contact" }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(contacts(page)).toHaveText([
      "Anouk Visser",
      "Joost Bakker",
      "Sanne de Vries",
      "Wende Prins",
    ]);
    await contact(page, "Anouk Visser").click();
    await expect(card(page, "Anouk Visser").getByText("Corporate · ops", { exact: true })).toBeVisible();
    await expect(
      card(page, "Anouk Visser").getByRole("button", { name: "anouk@eastmoor.example" }),
    ).toBeVisible();
  });

  test("a name alone is enough, and ⏎ adds it", async ({ page }) => {
    await openClient(page, "Northlight");
    await openNew(page);
    // No projects here, so none are offered.
    await expect(sheet(page).getByText("their project, if only one")).toHaveCount(0);
    await page.keyboard.type("Lars Holm");
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(contacts(page)).toHaveText(["Ida Sørensen", "Lars Holm"]);
    await contact(page, "Lars Holm").click();
    await expect(card(page, "Lars Holm").getByRole("button")).toHaveText(["Edit", "Remove"]);
  });

  test("an address that is not one holds the save back", async ({ page }) => {
    await openClient(page, "Northlight");
    await openNew(page);
    await page.keyboard.type("Lars Holm");
    await sheet(page).getByPlaceholder(EMAIL).fill("lars at northlight");

    await expect(sheet(page).getByText("that doesn't read as an address")).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Add contact" })).toBeDisabled();
    await sheet(page).getByPlaceholder(EMAIL).press("Enter");
    await expect(sheet(page)).toBeVisible();

    await sheet(page).getByPlaceholder(EMAIL).fill("lars@northlight.example");
    await expect(sheet(page).getByText("⏎ add · esc dismiss")).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Add contact" })).toBeEnabled();
  });

  test("a chosen project can be unchosen", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await openNew(page);
    await page.keyboard.type("Anouk Visser");
    const chip = sheet(page).getByRole("button", { name: "Eastmoor Ember" });
    await chip.click();
    await chip.click();
    await sheet(page).getByRole("button", { name: "Add contact" }).click();

    await contact(page, "Anouk Visser").click();
    await expect(card(page, "Anouk Visser")).not.toContainText("Ember");
  });

  test("the card's Edit opens the sheet with everything filled in", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await contact(page, "Sanne de Vries").click();
    await card(page, "Sanne de Vries").getByRole("button", { name: "Edit" }).click();

    await expect(sheet(page).getByText("Edit contact")).toBeVisible();
    const name = sheet(page).getByPlaceholder("Name", { exact: true });
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("Sanne de Vries");
    await expect(sheet(page).getByPlaceholder(WHAT)).toHaveValue("lead");
    await expect(sheet(page).getByPlaceholder(EMAIL)).toHaveValue("sanne.devries@eastmoor.example");
    await expect(sheet(page).getByText("⏎ save · esc dismiss")).toBeVisible();
    // The card got out of the way.
    await expect(card(page, "Sanne de Vries")).toHaveCount(0);

    await name.fill("Sanne Visser");
    await sheet(page).getByPlaceholder(WHAT).fill("");
    await sheet(page).getByPlaceholder(EMAIL).fill("");
    await sheet(page).getByRole("button", { name: "Eastmoor Corporate" }).click();
    await sheet(page).getByRole("button", { name: "Save", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(contacts(page)).toHaveText(["Joost Bakker", "Sanne Visser", "Wende Prins"]);
    // Rows that named her follow the correction.
    await expect(row(page, LATE)).toContainText("Ember · Sanne Visser");
    await contact(page, "Sanne Visser").click();
    await expect(card(page, "Sanne Visser").getByText("Corporate", { exact: true })).toBeVisible();
    await expect(card(page, "Sanne Visser").getByRole("button")).toHaveText(["Edit", "Remove"]);
  });

  test("escape leaves a contact as they were", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await contact(page, "Wende Prins").click();
    await card(page, "Wende Prins").getByRole("button", { name: "Edit" }).click();
    const name = sheet(page).getByPlaceholder("Name", { exact: true });
    await expect(name).toBeFocused();
    await name.fill("Nobody");
    await page.keyboard.press("Escape");

    await expect(sheet(page)).toHaveCount(0);
    await expect(contacts(page)).toHaveText(["Joost Bakker", "Sanne de Vries", "Wende Prins"]);
  });

  test("Remove takes the name off the page and off the rows that carried it", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await contact(page, "Sanne de Vries").click();
    await card(page, "Sanne de Vries").getByRole("button", { name: "Remove" }).click();

    await expect(contacts(page)).toHaveText(["Joost Bakker", "Wende Prins"]);
    await expect(row(page, LATE).getByText("Ember", { exact: true })).toBeVisible();
    await expect(count(page, "Todos")).toHaveText("7");
  });

  test("removing the last contact says nobody is written down", async ({ page }) => {
    await openClient(page, "Northlight");
    await contact(page, "Ida Sørensen").click();
    await card(page, "Ida Sørensen").getByRole("button", { name: "Remove" }).click();

    await expect(column(page, "Contacts").getByText("Nobody written down yet.")).toBeVisible();
    await expect(row(page, IDA)).not.toContainText("Ida Sørensen");
  });

  test("a client cannot have two contacts of one name", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await openNew(page);
    await page.keyboard.type("sanne de vries");

    await expect(sheet(page).getByRole("button", { name: "Add contact" })).toBeDisabled();
  });

  test("a taken name says so, and ⏎ does not add it", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await openNew(page);
    await page.keyboard.type(" Sanne de Vries ");
    await expect(
      sheet(page).getByText("this client already has a contact by that name"),
    ).toHaveClass(/text-amber/);
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toBeVisible();

    // Another client's contact is nobody's business here.
    await sheet(page).getByPlaceholder("Name", { exact: true }).fill("Ida Sørensen");
    await expect(sheet(page).getByText("⏎ add · esc dismiss")).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Add contact" })).toBeEnabled();
  });

  test("editing a contact without changing the name still saves", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await contact(page, "Sanne de Vries").click();
    await card(page, "Sanne de Vries").getByRole("button", { name: "Edit" }).click();
    await expect(sheet(page).getByText("⏎ save · esc dismiss")).toBeVisible();

    await sheet(page).getByPlaceholder(WHAT).fill("counsel");
    await sheet(page).getByRole("button", { name: "Save", exact: true }).click();

    await expect(sheet(page)).toHaveCount(0);
    await contact(page, "Sanne de Vries").click();
    await expect(card(page, "Sanne de Vries")).toContainText("counsel");
  });

  test("a contact cannot be renamed to a colleague's name", async ({ page }) => {
    await openClient(page, "Eastmoor");
    await contact(page, "Wende Prins").click();
    await card(page, "Wende Prins").getByRole("button", { name: "Edit" }).click();
    await sheet(page).getByPlaceholder("Name", { exact: true }).fill("joost bakker");

    await expect(
      sheet(page).getByText("this client already has a contact by that name"),
    ).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  });
});

test("a todo ticked off on Today is gone from its client's page", async ({ page }) => {
  await row(page, BRAM).getByRole("button", { name: "Done", exact: true }).click();
  await expect(main(page).getByText(BRAM, { exact: true })).toHaveCount(0);

  await openClient(page, "Kestrel");
  await tab(page, "Todos").click();
  await expect(rowsOf(panel(page))).toContainText([LATE_REVIEW, /Token pipeline/]);
});
