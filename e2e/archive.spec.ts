import { expect, test, type Locator, type Page } from "@playwright/test";
import { archived, go, openApp, row } from "./helpers";
import {
  ICONS,
  LEGAL,
  SANNE,
  SHIP,
  choose,
  formatDay,
  main,
  openClient,
  rowsOf,
  tab,
} from "./today.helpers";

const EMPTY = "Nothing put down yet. Finished and dropped items collect here.";

/** What the seed closed, newest first: how long ago, how, and where it lived. */
const SEEDED = [
  {
    title: "Get PR #476 merged: Allocation form: validate the donor id as you type",
    verb: "done",
    daysAgo: 1,
    where: "Eastmoor · Eastmoor Ember",
  },
  {
    title: "Fix the cookie banner on the corporate site",
    verb: "done",
    daysAgo: 2,
    where: "Eastmoor · Eastmoor Corporate",
  },
  { title: "Send the August invoice", verb: "done", daysAgo: 9, where: "Northlight" },
  {
    title: "Migration dry-run signed off",
    verb: "done",
    daysAgo: 13,
    where: "Kestrel · Kestrel Projects",
  },
  {
    title: "Try the token pipeline Bram keeps mentioning",
    verb: "dropped",
    daysAgo: 16,
    where: "Kestrel · Kestrel Frontend · Bram Hendriks",
  },
  {
    title: "Ravel on the handover checklist",
    verb: "replied",
    daysAgo: 22,
    where: "Studio Ravel · Ravel Rebrand · John Aalders",
  },
];

function groups(page: Page): Locator {
  return main(page).locator("section");
}

function labels(page: Page): Locator {
  return main(page).locator("section > span:first-child");
}

function lines(page: Page): Locator {
  return main(page).locator("section > div");
}

function chip(page: Page, name: string): Locator {
  return main(page).locator("header").getByRole("button", { name, exact: true });
}

/** The heading a day that many days back files under, as the page would write it. */
async function groupLabel(page: Page, daysAgo: number): Promise<string> {
  if (daysAgo < 7) return "This week";
  const year = { year: "numeric" } as const;
  const sameYear = (await formatDay(page, -daysAgo, year)) === (await formatDay(page, 0, year));
  return formatDay(page, -daysAgo, { month: "long", ...(sameYear ? {} : year) });
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test.describe("the diary", () => {
  test.beforeEach(async ({ page }) => {
    await go(page, "Archive");
  });

  test("the header is a label and a filter per client", async ({ page }) => {
    await expect(main(page).locator("header > span")).toHaveText("Archive");
    await expect(main(page).locator("header").getByRole("button")).toHaveText([
      "All clients",
      "Eastmoor",
      "Kestrel",
      "Meridian",
      "Northlight",
      "Studio",
    ]);
  });

  test("everything closed is listed newest first, and nothing open is", async ({ page }) => {
    await expect(lines(page)).toContainText(SEEDED.map((item) => item.title));
    await expect(main(page).getByText(SHIP, { exact: true })).toHaveCount(0);
    await expect(main(page).getByText(SANNE, { exact: true })).toHaveCount(0);
    await expect(main(page).getByText(ICONS, { exact: true })).toHaveCount(0);
  });

  test("the last seven days are This week, older ones go under their month", async ({ page }) => {
    const expected: { label: string; titles: string[] }[] = [];
    for (const item of SEEDED) {
      const label = await groupLabel(page, item.daysAgo);
      const last = expected[expected.length - 1];
      if (last && last.label === label) last.titles.push(item.title);
      else expected.push({ label, titles: [item.title] });
    }

    await expect(labels(page)).toHaveText(expected.map((group) => group.label));
    for (const [index, group] of expected.entries()) {
      await expect(rowsOf(groups(page).nth(index))).toContainText(group.titles);
    }
  });

  test("each line says how it ended, where it lived and when", async ({ page }) => {
    for (const item of SEEDED) {
      const when = await formatDay(page, -item.daysAgo, { day: "numeric", month: "short" });
      await expect(archived(page, item.title).locator("span")).toHaveText([
        item.verb,
        item.title,
        item.where,
        when,
      ]);
    }
  });

  test("the archive only shows; nothing in it can be acted on", async ({ page }) => {
    await expect(lines(page)).toHaveCount(SEEDED.length);
    await expect(groups(page).getByRole("button")).toHaveCount(0);
  });

  test("a client's filter narrows the list to what was theirs", async ({ page }) => {
    await chip(page, "Kestrel").click();
    await expect(lines(page)).toContainText([
      "Migration dry-run signed off",
      "Try the token pipeline Bram keeps mentioning",
    ]);

    await chip(page, "Eastmoor").click();
    await expect(lines(page)).toContainText([SEEDED[0].title, SEEDED[1].title]);
    // Both closed this week, so the older groups are gone, not empty.
    await expect(labels(page)).toHaveText(["This week"]);

    await chip(page, "Studio").click();
    await expect(lines(page)).toContainText(["Ravel on the handover checklist"]);

    await chip(page, "Northlight").click();
    await expect(lines(page)).toContainText(["Send the August invoice"]);

    await chip(page, "All clients").click();
    await expect(lines(page)).toHaveCount(SEEDED.length);
  });

  test("the chosen filter is the bright one", async ({ page }) => {
    await expect(chip(page, "All clients")).toHaveClass(/text-text/);
    await expect(chip(page, "Kestrel")).not.toHaveClass(/(^| )text-text/);

    await chip(page, "Kestrel").click();
    await expect(chip(page, "Kestrel")).toHaveClass(/(^| )text-text/);
    await expect(chip(page, "All clients")).not.toHaveClass(/(^| )text-text/);
  });

  test("a client with nothing closed gets the empty sentence", async ({ page }) => {
    await chip(page, "Meridian").click();
    await expect(main(page).getByText(EMPTY)).toBeVisible();
    await expect(groups(page)).toHaveCount(0);

    await chip(page, "All clients").click();
    await expect(main(page).getByText(EMPTY)).toHaveCount(0);
  });
});

test.describe("closing things elsewhere", () => {
  test("done, replied and dropped all land on top of This week, each with its verb", async ({ page }) => {
    await row(page, SHIP).getByRole("button", { name: "Done", exact: true }).click();
    await expect(main(page).getByText(SHIP, { exact: true })).toHaveCount(0);

    await row(page, SANNE).getByRole("button", { name: "They replied" }).click();
    await row(page, SANNE).getByRole("button", { name: "That settles it" }).click();
    await expect(main(page).getByText(SANNE, { exact: true })).toHaveCount(0);

    await choose(row(page, LEGAL), "Drop it — it won't come");
    await expect(main(page).getByText(LEGAL, { exact: true })).toHaveCount(0);

    await go(page, "Archive");
    const today = await formatDay(page, 0, { day: "numeric", month: "short" });
    await expect(labels(page).first()).toHaveText("This week");
    await expect(rowsOf(groups(page).first())).toContainText([
      LEGAL,
      SANNE,
      SHIP,
      SEEDED[0].title,
      SEEDED[1].title,
    ]);
    await expect(archived(page, LEGAL).locator("span")).toHaveText([
      "dropped",
      LEGAL,
      "Kestrel · Kestrel Projects",
      today,
    ]);
    await expect(archived(page, SANNE).locator("span")).toHaveText([
      "replied",
      SANNE,
      "Eastmoor · Eastmoor Ember · Sanne de Vries",
      today,
    ]);
    await expect(archived(page, SHIP).locator("span")).toHaveText([
      "done",
      SHIP,
      "Eastmoor · Eastmoor Corporate",
      today,
    ]);
  });

  test("an idea let go from its client's page is archived as dropped", async ({ page }) => {
    await openClient(page, "Kestrel");
    await tab(page, "Ideas").click();
    await row(page, ICONS).getByRole("button", { name: "Not relevant" }).click();
    await expect(main(page).getByText(ICONS, { exact: true })).toHaveCount(0);

    await go(page, "Archive");
    await expect(archived(page, ICONS)).toContainText("dropped");
    await expect(lines(page).first()).toContainText(ICONS);
  });

  test("something closed for a client shows under that client's filter", async ({ page }) => {
    await openClient(page, "Meridian Health");
    await tab(page, "Todos").click();
    const todo = "Prepare the Q4 estimate for the portal";
    await row(page, todo).getByRole("button", { name: "Done", exact: true }).click();
    await expect(main(page).getByText(todo, { exact: true })).toHaveCount(0);

    await go(page, "Archive");
    await chip(page, "Meridian").click();
    await expect(main(page).getByText(EMPTY)).toHaveCount(0);
    await expect(lines(page)).toContainText([todo]);
    await expect(archived(page, todo)).toContainText("done");
  });

  test("an archived client loses its filter but keeps its lines", async ({ page }) => {
    await openClient(page, "Northlight");
    await choose(main(page).locator("header"), "Archive client");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);

    await go(page, "Archive");
    await expect(main(page).locator("header").getByRole("button")).toHaveText([
      "All clients",
      "Eastmoor",
      "Kestrel",
      "Meridian",
      "Studio",
    ]);
    await expect(archived(page, "Send the August invoice")).toContainText("Northlight");
  });

  test("with one client left there is nothing to filter by", async ({ page }) => {
    for (const name of ["Kestrel", "Meridian Health", "Northlight", "Studio Ravel"]) {
      await openClient(page, name);
      await choose(main(page).locator("header"), "Archive client");
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
    }

    await go(page, "Archive");
    await expect(main(page).locator("header > span")).toHaveText("Archive");
    await expect(main(page).locator("header").getByRole("button")).toHaveCount(0);
    await expect(lines(page)).toHaveCount(SEEDED.length);
  });
});
