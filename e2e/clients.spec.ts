import { expect, test, type Locator, type Page } from "@playwright/test";
import { go, openApp, rail, row } from "./helpers";
import {
  BRAM,
  LATE,
  LATE_REVIEW,
  LEGAL,
  choose,
  clientNav,
  main,
  openClient,
  panel,
  sheet,
  tab,
} from "./today.helpers";

/** The buttons of one of the rail's two client bands. */
function bandOf(page: Page, label: "Leading" | "Clients"): Locator {
  return page
    .locator("nav")
    .getByText(label, { exact: true })
    .locator("xpath=..")
    .getByRole("button");
}

function dot(page: Page, name: string): Locator {
  return clientNav(page, name).locator("span").first();
}

function badge(page: Page, name: string): Locator {
  return clientNav(page, name).locator("span").nth(2);
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test.describe("the rail", () => {
  test("lists the screens, then the clients you lead, then the rest", async ({ page }) => {
    await expect(page.locator("nav > div").first().getByRole("button")).toHaveText([
      "Today",
      "Calendar",
      "Board",
      "Archive",
    ]);
    await expect(bandOf(page, "Leading")).toHaveText([/^Eastmoor/, /^Meridian Health/]);
    await expect(bandOf(page, "Clients")).toHaveText([/^Kestrel/, /^Northlight/, /^Studio Ravel/]);
    await expect(page.locator("nav").getByRole("button", { name: "New client" })).toBeVisible();
    await expect(page.locator("nav").getByRole("button", { name: "Settings" })).toBeVisible();
  });

  test("only a client with something wrong gets a word", async ({ page }) => {
    await expect(clientNav(page, "Eastmoor")).toHaveText("Eastmoor2 late");
    await expect(clientNav(page, "Kestrel")).toHaveText("Kestrel1 late");
    await expect(clientNav(page, "Meridian Health")).toHaveText("Meridian Health");
    await expect(clientNav(page, "Northlight")).toHaveText("Northlight");
    await expect(clientNav(page, "Studio Ravel")).toHaveText("Studio Ravel");
  });

  test("red is for late, green for something today, and the rest stay quiet", async ({ page }) => {
    await expect(dot(page, "Eastmoor")).toHaveClass(/bg-red/);
    await expect(badge(page, "Eastmoor")).toHaveClass(/text-red/);
    await expect(dot(page, "Kestrel")).toHaveClass(/bg-red/);

    // Studio Ravel has a todo due today: a green dot, and no word.
    await expect(dot(page, "Studio Ravel")).toHaveClass(/bg-green/);
    await expect(dot(page, "Meridian Health")).toHaveClass(/bg-quiet-dot/);
    await expect(dot(page, "Northlight")).toHaveClass(/bg-quiet-dot/);
  });

  test("a badge steps down from late to waiting to nothing as things are dealt with", async ({
    page,
  }) => {
    await choose(row(page, LATE_REVIEW), "It's done");
    await expect(clientNav(page, "Kestrel")).toHaveText("Kestrelwaiting");
    await expect(badge(page, "Kestrel")).toHaveClass(/text-amber/);
    await expect(dot(page, "Kestrel")).toHaveClass(/bg-amber/);

    await row(page, LEGAL).getByRole("button", { name: "Chase", exact: true }).click();
    await expect(clientNav(page, "Kestrel")).toHaveText("Kestrel");
    // One todo is still due today.
    await expect(dot(page, "Kestrel")).toHaveClass(/bg-green/);

    await row(page, BRAM).getByRole("button", { name: "Done", exact: true }).click();
    await expect(dot(page, "Kestrel")).toHaveClass(/bg-quiet-dot/);
  });

  test("the late count follows what is still late", async ({ page }) => {
    await choose(row(page, LATE), "It's done");
    await expect(clientNav(page, "Eastmoor")).toHaveText("Eastmoor1 late");
  });

  test("an idea picked up counts as something today", async ({ page }) => {
    await openClient(page, "Northlight");
    await tab(page, "Ideas").click();
    await row(page, "Pitch Northlight the monitoring add-on")
      .getByRole("button", { name: "Do it today" })
      .click();

    await expect(dot(page, "Northlight")).toHaveClass(/bg-green/);
    await expect(clientNav(page, "Northlight")).toHaveText("Northlight");
  });

  test("clients that want something come before those that don't", async ({ page }) => {
    await openClient(page, "Studio Ravel");
    await tab(page, "Waiting on them").click();
    await page.getByRole("button", { name: "New waiting-on" }).click();
    await expect(sheet(page).getByPlaceholder("What you're waiting on, and who has it…")).toBeFocused();
    await page.keyboard.type("Zinc proofs");
    const checkin = sheet(page).getByPlaceholder("mon · fri 15:00 · in 3 days");
    await checkin.click();
    await expect(checkin).toBeFocused();
    await page.keyboard.type("today");
    await page.keyboard.press("Enter");
    await expect(sheet(page)).toHaveCount(0);

    await expect(clientNav(page, "Studio Ravel")).toHaveText("Studio Ravelwaiting");
    await expect(bandOf(page, "Clients")).toHaveText([/^Kestrel/, /^Studio Ravel/, /^Northlight/]);
  });

  test("a client's name opens its page, and a screen's name leaves it", async ({ page }) => {
    await clientNav(page, "Meridian Health").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Meridian Health");

    await clientNav(page, "Kestrel").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kestrel");

    await go(page, "Today");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
    await expect(main(page).getByText("Due today", { exact: true })).toBeVisible();
  });

  test("with nobody led, the Leading band is not drawn", async ({ page }) => {
    for (const name of ["Eastmoor", "Meridian Health"]) {
      await openClient(page, name);
      await choose(main(page).locator("header"), "I'm not leading this");
      await expect(bandOf(page, "Clients").filter({ hasText: name })).toHaveCount(1);
    }

    await expect(page.locator("nav").getByText("Leading", { exact: true })).toHaveCount(0);
    await expect(bandOf(page, "Clients")).toHaveText([
      /^Eastmoor/,
      /^Kestrel/,
      /^Meridian Health/,
      /^Northlight/,
      /^Studio Ravel/,
    ]);
  });
});

test.describe("the new client sheet", () => {
  const NAME = "Who are you working with?";
  const PROJECT = "Add a project";
  const DETAIL = "which project, and what they do";

  function person(page: Page) {
    return sheet(page).getByPlaceholder("Name", { exact: true });
  }

  async function open(page: Page) {
    await page.locator("nav").getByRole("button", { name: "New client" }).click();
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
  }

  /** Name the client and move on to the part that grows. */
  async function name(page: Page, text: string) {
    await open(page);
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByPlaceholder(PROJECT)).toBeFocused();
  }

  test("asks for the name first, and for nothing else", async ({ page }) => {
    await open(page);
    await expect(sheet(page).getByText("Client", { exact: true })).toBeVisible();
    await expect(sheet(page).getByText("⏎ continue")).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Save client" })).toHaveCount(0);
    await expect(sheet(page).getByPlaceholder(PROJECT)).toHaveCount(0);

    // No name, no next step.
    await page.keyboard.press("Enter");
    await page.keyboard.type("   ");
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByPlaceholder(NAME)).toBeVisible();
    await expect(sheet(page).getByPlaceholder(PROJECT)).toHaveCount(0);
  });

  test("with a name it grows rows for projects and contacts", async ({ page }) => {
    await name(page, "Harbour & Co");
    await expect(sheet(page).getByText("Harbour & Co", { exact: true })).toBeVisible();
    await expect(sheet(page).getByPlaceholder(NAME)).toHaveCount(0);
    await expect(sheet(page).getByText("Projects", { exact: true })).toBeVisible();
    await expect(sheet(page).getByText("⏎ adds another")).toBeVisible();
    await expect(sheet(page).getByText("Contacts", { exact: true })).toBeVisible();
    await expect(person(page)).toBeVisible();
    await expect(sheet(page).getByPlaceholder(DETAIL)).toBeVisible();
    await expect(sheet(page).getByText("optional", { exact: true })).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Save client" })).toBeVisible();
  });

  test("a name alone makes a client and lands on its empty page", async ({ page }) => {
    await name(page, "Harbour & Co");
    await sheet(page).getByRole("button", { name: "Save client" }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour & Co");
    await expect(main(page).getByText("No projects yet.")).toBeVisible();
    await expect(main(page).getByText("Nobody written down yet.")).toBeVisible();
    await expect(page.getByRole("tab")).toHaveText([
      /^Todos\s*0$/,
      /^Waiting on them\s*0$/,
      /^Ideas\s*0$/,
    ]);
    await expect(tab(page, "Todos")).toHaveAttribute("aria-selected", "true");
    await expect(panel(page)).toHaveText("Nothing you owe them. ⌘⇧L when there is.");

    // It joins the rail among the clients with nothing to say.
    await expect(rail(page, "Harbour & Co")).toBeVisible();
    await expect(bandOf(page, "Clients")).toHaveText([
      /^Kestrel/,
      /^Harbour & Co$/,
      /^Northlight/,
      /^Studio Ravel/,
    ]);
  });

  test("⏎ adds a project and leaves the field ready for the next", async ({ page }) => {
    await name(page, "Harbour & Co");
    const field = sheet(page).getByPlaceholder(PROJECT);

    // An empty ⏎ adds nothing.
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByRole("button", { name: "Remove" })).toHaveCount(0);

    await page.keyboard.type("Webshop");
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    await page.keyboard.type("Brand refresh");
    await page.keyboard.press("Enter");

    await expect(sheet(page).getByText("Webshop", { exact: true })).toBeVisible();
    await expect(sheet(page).getByText("Brand refresh", { exact: true })).toBeVisible();
    await expect(sheet(page).getByRole("button", { name: "Remove" })).toHaveCount(2);
  });

  test("one save writes the client, its projects and its contacts", async ({ page }) => {
    await name(page, "Harbour & Co");
    await page.keyboard.type("Webshop");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Brand refresh");
    await page.keyboard.press("Enter");

    await person(page).click();
    await expect(person(page)).toBeFocused();
    await page.keyboard.type("Mila Koster");
    await sheet(page).getByPlaceholder(DETAIL).fill("webshop · lead");
    await sheet(page).getByPlaceholder(DETAIL).press("Enter");
    await expect(person(page)).toHaveValue("");
    await expect(sheet(page).getByPlaceholder(DETAIL)).toHaveValue("");
    await expect(sheet(page).getByText("Mila Koster", { exact: true })).toBeVisible();
    await expect(sheet(page).getByText("webshop · lead", { exact: true })).toBeVisible();

    await person(page).fill("Daan Smit");
    await sheet(page).getByPlaceholder(DETAIL).fill("finance");
    await person(page).press("Enter");
    await person(page).fill("Roos Vos");
    await person(page).press("Enter");
    await expect(sheet(page).getByRole("button", { name: "Remove" })).toHaveCount(5);

    await sheet(page).getByRole("button", { name: "Save client" }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour & Co");
    const projects = main(page).getByText("Projects", { exact: true }).locator("xpath=../..");
    await expect(projects.getByText("Brand refresh", { exact: true })).toBeVisible();
    await expect(projects.getByText("Webshop", { exact: true })).toBeVisible();
    await expect(projects.getByText("0 open")).toHaveCount(2);

    const people = main(page).locator("button[aria-expanded]");
    await expect(people).toHaveText(["Daan Smit", "Mila Koster", "Roos Vos"]);

    // "webshop · lead" named a project, whatever its capitals; "finance" did not.
    const card = (who: string) =>
      people.filter({ hasText: who }).locator("xpath=following-sibling::div");
    await people.filter({ hasText: "Mila Koster" }).click();
    await expect(card("Mila Koster").getByText("Webshop · lead", { exact: true })).toBeVisible();
    // An open card hangs over the names below it, so each is put away first.
    await page.keyboard.press("Escape");
    await people.filter({ hasText: "Daan Smit" }).click();
    await expect(card("Daan Smit").getByText("finance", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await people.filter({ hasText: "Roos Vos" }).click();
    await expect(card("Roos Vos").getByRole("button")).toHaveText(["Edit", "Remove"]);
    await expect(card("Roos Vos").locator("span")).toHaveText(["Roos Vos"]);
  });

  test("a row added by mistake can be removed before saving", async ({ page }) => {
    await name(page, "Harbour & Co");
    await page.keyboard.type("Webshop");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Mistake");
    await page.keyboard.press("Enter");
    await person(page).fill("Mila Koster");
    await person(page).press("Enter");
    await person(page).fill("Wrong Person");
    await person(page).press("Enter");

    const removes = sheet(page).getByRole("button", { name: "Remove" });
    await expect(removes).toHaveCount(4);
    await removes.nth(3).click();
    await removes.nth(1).click();
    await expect(sheet(page).getByText("Mistake", { exact: true })).toHaveCount(0);
    await expect(sheet(page).getByText("Wrong Person", { exact: true })).toHaveCount(0);

    await sheet(page).getByRole("button", { name: "Save client" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour & Co");
    await expect(main(page).getByText("Webshop", { exact: true })).toBeVisible();
    await expect(main(page).getByText("Mistake", { exact: true })).toHaveCount(0);
    await expect(main(page).locator("button[aria-expanded]")).toHaveText(["Mila Koster"]);
  });

  test("a row still being typed counts when the client is saved", async ({ page }) => {
    await name(page, "Harbour & Co");
    await page.keyboard.type("Webshop");
    await person(page).fill("Mila Koster");
    await sheet(page).getByPlaceholder(DETAIL).fill("Webshop");
    await sheet(page).getByRole("button", { name: "Save client" }).click();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour & Co");
    await expect(main(page).getByText("Webshop", { exact: true })).toBeVisible();
    const mila = main(page).locator("button[aria-expanded]", { hasText: "Mila Koster" });
    await mila.click();
    // A detail that is only a project's name files them there, with no role.
    await expect(mila.locator("xpath=following-sibling::div").locator("span")).toHaveText([
      "Mila Koster",
      "Webshop",
    ]);
  });

  test("the name is saved without the spaces around it", async ({ page }) => {
    await name(page, "  Harbour  ");
    await sheet(page).getByRole("button", { name: "Save client" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour");
    await expect(rail(page, "Harbour")).toBeVisible();
  });

  test("escape, the corner X and a click outside all leave without a client", async ({ page }) => {
    await name(page, "Never Made");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);

    await name(page, "Never Made");
    await sheet(page).getByRole("button", { name: "Close" }).click();
    await expect(sheet(page)).toHaveCount(0);

    await name(page, "Never Made");
    await sheet(page).click({ position: { x: 8, y: 8 } });
    await expect(sheet(page)).toHaveCount(0);

    await expect(clientNav(page, "Never Made")).toHaveCount(0);
    await expect(main(page).getByText("Due today", { exact: true })).toBeVisible();
    // Opened again, it starts from an empty name.
    await open(page);
    await expect(sheet(page).getByPlaceholder(NAME)).toHaveValue("");
  });

  test("a new client can be captured to straight away", async ({ page }) => {
    await name(page, "Harbour & Co");
    await page.keyboard.type("Webshop");
    await sheet(page).getByRole("button", { name: "Save client" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour & Co");

    await page.getByRole("button", { name: "New todo" }).click();
    await expect(sheet(page).getByPlaceholder("Something you owe…")).toBeFocused();
    await page.keyboard.type("Order zinc brackets today");
    await expect(sheet(page).getByLabel("Client").locator("option:checked")).toHaveText("Harbour & Co");
    await expect(sheet(page).getByLabel("Project").locator("option:checked")).toHaveText("Webshop");
    await page.keyboard.press("Enter");

    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, "Order zinc brackets")).toContainText("today");
    await expect(clientNav(page, "Harbour & Co").locator("span").first()).toHaveClass(/bg-green/);
  });

  test("a name that is already a client's is refused with a reason", async ({ page }) => {
    await open(page);
    await page.keyboard.type(" kestrel ");
    await expect(sheet(page).getByText("there is already a client by that name")).toHaveClass(
      /text-amber/,
    );
    await expect(sheet(page).getByText("⏎ continue")).toHaveCount(0);

    // ⏎ does not move on, so there is no save to reach.
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByPlaceholder(NAME)).toBeFocused();
    await expect(sheet(page).getByRole("button", { name: "Save client" })).toHaveCount(0);

    // A name of its own goes through as before.
    await page.keyboard.type("Two");
    await expect(sheet(page).getByText(/already/)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(sheet(page).getByPlaceholder(PROJECT)).toBeFocused();
  });

  test("an archived client's name is taken too", async ({ page }) => {
    await openClient(page, "Northlight");
    await choose(main(page).locator("header"), "Archive client");
    await expect(clientNav(page, "Northlight")).toHaveCount(0);

    await open(page);
    await page.keyboard.type("northlight");
    await expect(sheet(page).getByText("there is already a client by that name")).toBeVisible();
  });

  test("the same project typed twice does not leave a half-made client", async ({ page }) => {
    await name(page, "Harbour & Co");
    await page.keyboard.type("Webshop");
    await page.keyboard.press("Enter");
    await page.keyboard.type("webshop");
    await page.keyboard.press("Enter");

    // The repeat is named and the save held back: nothing is written.
    const save = sheet(page).getByRole("button", { name: "Save client" });
    await expect(save).toBeDisabled();
    await expect(sheet(page).getByText("“webshop” is listed twice as a project")).toHaveClass(
      /text-amber/,
    );
    await expect(clientNav(page, "Harbour & Co")).toHaveCount(0);

    await sheet(page).getByRole("button", { name: "Remove" }).nth(1).click();
    await expect(sheet(page).getByText(/listed twice/)).toHaveCount(0);
    await save.click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour & Co");
    await expect(main(page).getByText("0 open")).toHaveCount(1);
  });

  test("the same contact typed twice does not leave a half-made client", async ({ page }) => {
    await name(page, "Harbour & Co");
    await person(page).fill("Mila Koster");
    await person(page).press("Enter");
    // The second one is still in its row, never entered: it counts all the same.
    await person(page).fill("mila koster");

    const save = sheet(page).getByRole("button", { name: "Save client" });
    await expect(save).toBeDisabled();
    await expect(sheet(page).getByText("“mila koster” is listed twice as a contact")).toHaveClass(
      /text-amber/,
    );
    await expect(clientNav(page, "Harbour & Co")).toHaveCount(0);

    await person(page).fill("Mila Kosters");
    await save.click();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Harbour & Co");
    await expect(main(page).locator("button[aria-expanded]")).toHaveText([
      "Mila Koster",
      "Mila Kosters",
    ]);
  });
});
