import { expect, test, type Locator, type Page } from "@playwright/test";
import { cards, go, row } from "./helpers";
import { block, day, expectNoSheet, next, niceDay, open, sheet, showDay } from "./calendar.helpers";

const PLACEHOLDER = {
  todo: "Something you owe…",
  idea: "Something worth doing one day…",
  waiting: "What you're waiting on, and who has it…",
};
const NO_CLIENT = "which client is this? name them, or pick below";
const NO_DEADLINE = "a todo needs a deadline";
const WHEN = "mon · fri 15:00 · in 3 days";

/** The capture bar and the parts of it a test reaches for. */
function bar(page: Page) {
  const panel = sheet(page);
  return {
    panel,
    text: panel.locator("input").first(),
    notes: panel.getByPlaceholder("Notes — context, links, whatever the title can't carry"),
    client: panel.getByLabel("Client"),
    project: panel.getByLabel("Project"),
    /** The deadline of a todo, the check-in of a waiting-on. */
    when: panel.locator("input").nth(1),
    save: panel.getByRole("button", { name: "Save", exact: true }),
    kind: (name: "Todo" | "Idea" | "Waiting-on") =>
      panel.getByRole("button", { name: new RegExp(`^${name}`) }),
  };
}

async function openBar(page: Page) {
  await page.getByRole("button", { name: /^Capture/ }).click();
  const capture = bar(page);
  await expect(capture.text).toBeFocused();
  return capture;
}

/** What a select is showing, in words. */
function chosen(select: Locator): Locator {
  return select.locator("option:checked");
}

async function openClient(page: Page, name: string, tab?: RegExp): Promise<void> {
  // Not `rail`: a client with something late carries a badge in its name.
  await page.locator("nav").getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("tablist")).toBeVisible();
  if (tab) await page.getByRole("tab", { name: tab }).click();
}

test.beforeEach(async ({ page }) => {
  await open(page);
});

test.describe("opening and closing", () => {
  test("the title-bar button opens the bar, ready for a todo", async ({ page }) => {
    const capture = await openBar(page);
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.todo);
    await expect(capture.text).toHaveValue("");
    // Until something is typed the fields are folded away and out of reach.
    await expect(capture.panel.locator("[inert]")).toContainText("esc dismiss");
    await expect(capture.panel.locator("[inert]")).not.toContainText("naming a person routes it");
  });

  test("⌘⇧L opens it from anywhere", async ({ page }) => {
    await page.keyboard.press("Meta+Shift+KeyL");
    await expect(bar(page).text).toBeFocused();
    await page.keyboard.press("Escape");
    await expectNoSheet(page);

    await go(page, "Board");
    await page.keyboard.press("Meta+Shift+KeyL");
    await expect(bar(page).text).toBeFocused();
    await expect(bar(page).text).toHaveAttribute("placeholder", PLACEHOLDER.todo);
  });

  test("typing unfolds the fields", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Something");
    await expect(capture.panel.locator("[inert]")).toContainText("naming a person routes it");
    await expect(capture.panel.locator("[inert]")).not.toContainText("esc dismiss");
    await expect(capture.save).toBeVisible();
    await expect(capture.client).toBeVisible();
  });

  test("Escape dismisses it and saves nothing", async ({ page }) => {
    await openBar(page);
    await page.keyboard.type("Send Sanne the unsaved thing tomorrow");
    await page.keyboard.press("Escape");
    await expectNoSheet(page);

    await go(page, "Board");
    await expect(cards(page, "todo").first()).toBeVisible();
    await expect(page.locator("main")).not.toContainText("unsaved thing");
  });

  test("Escape dismisses it from the other fields too", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Send Sanne the unsaved thing tomorrow");
    await capture.notes.click();
    await page.keyboard.press("Escape");
    await expectNoSheet(page);
  });

  test("a click outside dismisses it, a click inside does not", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Send Sanne the unsaved thing tomorrow");
    await capture.panel.getByText("⌥1/2/3 switches type").click();
    await expect(capture.text).toHaveValue("Send Sanne the unsaved thing tomorrow");

    await page.mouse.click(15, 500);
    await expectNoSheet(page);
    await go(page, "Board");
    await expect(page.locator("main")).not.toContainText("unsaved thing");
  });

  test("it opens empty again after being dismissed", async ({ page }) => {
    const first = await openBar(page);
    await first.kind("Idea").click();
    await page.keyboard.type("Half a thought");
    await page.keyboard.press("Escape");
    await expectNoSheet(page);

    const second = await openBar(page);
    await expect(second.text).toHaveValue("");
    await expect(second.text).toHaveAttribute("placeholder", PLACEHOLDER.todo);
  });

  test("⏎ on an empty bar does nothing", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.press("Enter");
    await page.keyboard.type("   ");
    await page.keyboard.press("Enter");
    await expect(capture.text).toBeFocused();
    await expect(capture.panel).not.toContainText(NO_CLIENT);
  });
});

test.describe("the type toggle", () => {
  test("a click on a type switches to it and keeps the cursor in the bar", async ({ page }) => {
    const capture = await openBar(page);
    await capture.kind("Idea").click();
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.idea);
    await expect(capture.text).toBeFocused();

    await capture.kind("Waiting-on").click();
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.waiting);
    await expect(capture.text).toBeFocused();

    await capture.kind("Todo").click();
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.todo);
  });

  test("⌥1/2/3 switch type without typing anything", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.press("Alt+Digit2");
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.idea);
    await page.keyboard.press("Alt+Digit3");
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.waiting);
    await page.keyboard.press("Alt+Digit1");
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.todo);
    await expect(capture.text).toHaveValue("");
  });

  test("the fields follow the type", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Tidy the Northlight handbook");
    const label = (text: string) => capture.panel.getByText(text, { exact: true });

    await expect(label("Deadline")).toBeVisible();
    await expect(capture.panel).toContainText("required · type “mon”, “in 3 days”");
    await expect(capture.when).toHaveAttribute("placeholder", WHEN);

    await page.keyboard.press("Alt+Digit2");
    await expect(label("Deadline")).toHaveCount(0);
    await expect(label("Check in")).toHaveCount(0);
    await expect(capture.panel).toContainText("no date — it waits for a quiet day");

    await page.keyboard.press("Alt+Digit3");
    await expect(label("Check in")).toBeVisible();
    await expect(capture.panel).toContainText("or leave it open");
    // Switching type keeps what was typed.
    await expect(capture.text).toHaveValue("Tidy the Northlight handbook");
  });
});

test.describe("routing", () => {
  test("a sentence naming a contact and a day files itself", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("send Sanne the agreement by fri");

    await expect(chosen(capture.client)).toHaveText("Eastmoor");
    await expect(chosen(capture.project)).toHaveText("Eastmoor Ember");
    await expect(capture.panel.getByText("Sanne de Vries", { exact: true })).toBeVisible();
    await expect(capture.panel).toContainText("routed from “Sanne de Vries”");
    // The deadline is the sentence's own, shown as the day it resolved to.
    await expect(capture.when).toHaveValue("");
    await expect(capture.when).toHaveAttribute("placeholder", "fri");
    await expect(capture.panel).toContainText(await niceDay(page, next(5)));

    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Board");
    const card = cards(page, "todo", "Send Sanne the agreement");
    await expect(card).toContainText("Eastmoor · Ember · Sanne de Vries");
    await expect(card).not.toContainText("fri");
  });

  test("the saved todo is on its client's page", async ({ page }) => {
    await openBar(page);
    await page.keyboard.type("send Sanne the agreement by fri");
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await openClient(page, "Eastmoor", /^Todos/);
    await expect(row(page, "Send Sanne the agreement")).toContainText("Ember · Sanne de Vries");
  });

  test("a todo due today lands on Today", async ({ page }) => {
    await openBar(page);
    await page.keyboard.type("Ping Joost about hosting today");
    const capture = bar(page);
    await expect(chosen(capture.client)).toHaveText("Eastmoor");
    await expect(chosen(capture.project)).toHaveText("Eastmoor Corporate");
    await expect(capture.panel).toContainText(await niceDay(page, day()));
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    const saved = row(page, "Ping Joost about hosting");
    await expect(saved).toContainText("Eastmoor · Eastmoor Corporate · Joost Bakker");
    await expect(saved).toContainText("today");
    await expect(
      page.locator("section").filter({ hasText: "Due today" }).getByText("Ping Joost about hosting"),
    ).toBeVisible();
  });

  test("a time in the sentence rides along and puts the todo on the calendar", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Demo the tokens to Bram tomorrow at 15:00");
    await expect(chosen(capture.client)).toHaveText("Kestrel");
    await expect(chosen(capture.project)).toHaveText("Kestrel Frontend");
    await expect(capture.panel).toContainText(`${await niceDay(page, day(1))} · 15:00`);
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Calendar");
    const tomorrow = await showDay(page, 1);
    await expect(block(page, "Demo the tokens to Bram", tomorrow)).toBeVisible();
  });

  test("a client named outright is enough", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Renew the Northlight contract in 3 days");
    await expect(chosen(capture.client)).toHaveText("Northlight");
    await expect(chosen(capture.project)).toHaveText("— no project —");
    await expect(capture.panel).not.toContainText("routed from");
    await expect(capture.panel).toContainText(await niceDay(page, day(3)));
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Board");
    await expect(cards(page, "todo", "Renew the Northlight contract")).toContainText("Northlight");
  });

  test("a word only ever used with one client routes to it", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("tidy the ember dashboard tomorrow");
    await expect(chosen(capture.client)).toHaveText("Eastmoor");
    await expect(chosen(capture.project)).toHaveText("Eastmoor Ember");
    await expect(capture.panel).toContainText("routed from “ember”");
  });

  test("the cue words are stripped from the title", async ({ page }) => {
    await openBar(page);
    await page.keyboard.type("remember to send Wende the final list by tomorrow");
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Board");
    await expect(
      cards(page, "todo").getByText("Send Wende the final list", { exact: true }),
    ).toBeVisible();
  });
});

test.describe("what a save needs", () => {
  test("a sentence that names no one is asked for its client", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Buy a new keyboard tomorrow");
    await expect(chosen(capture.client)).toHaveText("— pick a client —");
    await expect(capture.project).toBeDisabled();

    await page.keyboard.press("Enter");
    const reproach = capture.panel.getByText(NO_CLIENT);
    await expect(reproach).toBeVisible();
    await expect(reproach).toHaveClass(/text-amber/);
    await expect(capture.text).toHaveValue("Buy a new keyboard tomorrow");

    // Typing on takes the reproach away again.
    await capture.text.press("End");
    await page.keyboard.type("!");
    await expect(reproach).toHaveCount(0);
  });

  test("picking the client by hand lets it save", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Buy a new keyboard tomorrow");
    await page.keyboard.press("Enter");
    await expect(capture.panel.getByText(NO_CLIENT)).toBeVisible();

    await capture.client.selectOption({ label: "Northlight" });
    await expect(capture.project).toBeEnabled();
    await capture.save.click();
    await expectNoSheet(page);

    await openClient(page, "Northlight", /^Todos/);
    await expect(row(page, "Buy a new keyboard")).toBeVisible();
  });

  test("a todo without a deadline is refused", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Renew the Northlight contract");
    await page.keyboard.press("Enter");

    const reproach = capture.panel.getByText(NO_DEADLINE);
    await expect(reproach).toBeVisible();
    await expect(reproach).toHaveClass(/text-amber/);

    // Still open, the sentence untouched.
    await expect(capture.text).toHaveValue("Renew the Northlight contract");
  });

  test("the Save button asks the same questions as ⏎", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Renew the Northlight contract");
    await capture.save.click();
    await expect(capture.panel.getByText(NO_DEADLINE)).toBeVisible();
  });

  test("a deadline typed in its own field satisfies it", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Renew the Northlight contract");
    await page.keyboard.press("Enter");
    await expect(capture.panel.getByText(NO_DEADLINE)).toBeVisible();

    await capture.when.click();
    await page.keyboard.type("in 3 days");
    await expect(capture.panel).toContainText(await niceDay(page, day(3)));
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await openClient(page, "Northlight", /^Todos/);
    await expect(row(page, "Renew the Northlight contract")).toBeVisible();
  });

  test("a deadline that cannot be read is still no deadline", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Renew the Northlight contract");
    await capture.when.click();
    await page.keyboard.type("whenever");
    await expect(capture.panel.getByText("?", { exact: true })).toBeVisible();

    await page.keyboard.press("Enter");
    await expect(capture.panel.getByText(NO_DEADLINE)).toBeVisible();
  });

  test("the deadline field wins over a day in the sentence", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("send Sanne the agreement tomorrow");
    await expect(capture.panel).toContainText(await niceDay(page, day(1)));

    await capture.when.click();
    await page.keyboard.type("in 10 days 9:30");
    await expect(capture.panel).toContainText(`${await niceDay(page, day(10))} · 09:30`);
    await expect(capture.panel).not.toContainText(await niceDay(page, day(1)));
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Calendar");
    const due = await showDay(page, 10);
    await expect(block(page, "Send Sanne the agreement", due)).toBeVisible();
  });
});

test.describe("two clients with a John", () => {
  test("a bare first name asks which one", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("ask John about the brief tomorrow");

    await expect(capture.panel.getByText("which john?")).toBeVisible();
    await expect(capture.panel.getByRole("button", { name: /^Kestrel/ })).toBeVisible();
    await expect(capture.panel.getByRole("button", { name: /^Studio Ravel/ })).toBeVisible();
    await expect(chosen(capture.client)).toHaveText("— pick a client —");

    await page.keyboard.press("Enter");
    const reproach = capture.panel.getByText("pick a client to save");
    await expect(reproach).toBeVisible();
    await expect(reproach).toHaveClass(/text-amber/);
  });

  test("picking one settles the client, project and person", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("ask John about the brief tomorrow");
    await capture.panel.getByRole("button", { name: /^Studio Ravel/ }).click();

    await expect(capture.panel.getByText("which john?")).toHaveCount(0);
    await expect(chosen(capture.client)).toHaveText("Studio Ravel");
    await expect(chosen(capture.project)).toHaveText("Ravel Rebrand");
    await expect(capture.panel.getByText("John Aalders", { exact: true })).toBeVisible();
    await expect(capture.panel).toContainText("routed from “John Aalders”");
    // The sentence stayed put while the question was answered.
    await expect(capture.text).toHaveValue("ask John about the brief tomorrow");

    await capture.save.click();
    await expectNoSheet(page);
    await go(page, "Board");
    await expect(cards(page, "todo", "Ask John about the brief")).toContainText(
      "Studio Ravel · Ravel Rebrand · John Aalders",
    );
  });

  test("⌥ and a digit answer the question instead of switching type", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.press("Alt+Digit3");
    await page.keyboard.type("John on the signed brief");
    await expect(capture.panel.getByText("which john?")).toBeVisible();

    // Each answer carries its own key; ⌥2 is the second one offered.
    await expect(capture.panel.getByRole("button", { name: /^Kestrel/ })).toContainText("⌥2");
    await page.keyboard.press("Alt+Digit2");
    await expect(capture.panel.getByText("which john?")).toHaveCount(0);
    await expect(chosen(capture.client)).toHaveText("Kestrel");
    await expect(chosen(capture.project)).toHaveText("Kestrel Projects");
    await expect(capture.panel.getByText("John Verhoeven", { exact: true })).toBeVisible();
    // Still a waiting-on, and nothing was typed into the sentence.
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.waiting);
    await expect(capture.text).toHaveValue("John on the signed brief");
  });

  test("naming the company as well is no question", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("ask John at Kestrel about the brief tomorrow");
    await expect(chosen(capture.client)).toHaveText("Kestrel");
    await expect(capture.panel.getByText("John Verhoeven", { exact: true })).toBeVisible();
    await expect(capture.panel.getByText("which john?")).toHaveCount(0);
  });

  test("a full name is no question", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("ask John Aalders about the brief tomorrow");
    await expect(chosen(capture.client)).toHaveText("Studio Ravel");
    await expect(capture.panel.getByText("John Aalders", { exact: true })).toBeVisible();
    await expect(capture.panel.getByText("which john?")).toHaveCount(0);
  });
});

test.describe("client and project by hand", () => {
  test("the project list follows the client", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Book the venue");
    await expect(capture.project).toBeDisabled();

    await capture.client.selectOption({ label: "Kestrel" });
    await expect(capture.project.locator("option")).toHaveText([
      "— no project —",
      "Kestrel Frontend",
      "Kestrel Projects",
    ]);

    await capture.client.selectOption({ label: "Northlight" });
    await expect(capture.project.locator("option")).toHaveText(["— no project —"]);
  });

  test("a hand-picked client and project are what gets saved", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Book the venue");
    await capture.client.selectOption({ label: "Kestrel" });
    await capture.project.selectOption({ label: "Kestrel Frontend" });
    await capture.when.click();
    await page.keyboard.type("in 2 days");
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Board");
    await expect(cards(page, "todo", "Book the venue")).toContainText("Kestrel · Frontend");
  });

  test("a pick survives typing on, until the sentence names someone else", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Book the venue");
    await capture.client.selectOption({ label: "Kestrel" });
    await capture.project.selectOption({ label: "Kestrel Frontend" });

    await capture.text.click();
    await capture.text.press("End");
    await page.keyboard.type(" for the party");
    await expect(chosen(capture.client)).toHaveText("Kestrel");
    await expect(chosen(capture.project)).toHaveText("Kestrel Frontend");

    await page.keyboard.type(" with Sanne");
    await expect(chosen(capture.client)).toHaveText("Eastmoor");
    await expect(chosen(capture.project)).toHaveText("Eastmoor Ember");
  });

  test("a pick overrides where the sentence pointed", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("send Sanne the agreement tomorrow");
    await expect(chosen(capture.client)).toHaveText("Eastmoor");

    await capture.client.selectOption({ label: "Meridian Health" });
    await expect(chosen(capture.project)).toHaveText("— no project —");
    await expect(capture.panel).not.toContainText("routed from");
    await capture.save.click();
    await expectNoSheet(page);

    await go(page, "Board");
    await expect(cards(page, "todo", "Send Sanne the agreement")).toContainText("Meridian Health");
  });
});

test.describe("notes", () => {
  test("notes are saved with the item and shown on its row", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Send Marco the migration checklist tomorrow");
    await capture.notes.click();
    await page.keyboard.type("He wants the short version");
    await capture.save.click();
    await expectNoSheet(page);

    await openClient(page, "Meridian Health", /^Todos/);
    await expect(row(page, "Send Marco the migration checklist")).toContainText(
      "He wants the short version",
    );
  });

  test("⏎ in the notes is a new line and ⌘⏎ saves", async ({ page }) => {
    const capture = await openBar(page);
    await page.keyboard.type("Send Marco the migration checklist tomorrow");
    await capture.notes.click();
    await page.keyboard.type("First line");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Second line");
    await expect(capture.notes).toHaveValue("First line\nSecond line");

    await page.keyboard.press("ControlOrMeta+Enter");
    await expectNoSheet(page);
    await openClient(page, "Meridian Health", /^Todos/);
    await expect(row(page, "Send Marco the migration checklist")).toContainText("Second line");
  });
});

test.describe("ideas and waiting-ons", () => {
  test("an idea needs no date and lands among the ideas", async ({ page }) => {
    const capture = await openBar(page);
    await capture.kind("Idea").click();
    await page.keyboard.type("Sketch a status page for Northlight");
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Board");
    await expect(cards(page, "idea", "Sketch a status page for Northlight")).toContainText(
      "Northlight",
    );
    await openClient(page, "Northlight", /^Ideas/);
    await expect(row(page, "Sketch a status page for Northlight")).toBeVisible();
  });

  test("an idea still needs a client", async ({ page }) => {
    const capture = await openBar(page);
    await capture.kind("Idea").click();
    await page.keyboard.type("Learn to juggle");
    await page.keyboard.press("Enter");
    await expect(capture.panel.getByText(NO_CLIENT)).toBeVisible();
  });

  test("a waiting-on saves without a check-in", async ({ page }) => {
    const capture = await openBar(page);
    await capture.kind("Waiting-on").click();
    await page.keyboard.type("waiting on Marco for the copy deck");
    await expect(chosen(capture.client)).toHaveText("Meridian Health");
    await expect(chosen(capture.project)).toHaveText("Portal rebuild");
    await expect(capture.panel).not.toContainText("only resurfaces if nothing comes in");
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Board");
    const card = cards(page, "waiting", "Marco for the copy deck");
    await expect(card).toContainText("no check-in");
    await expect(card).toContainText("Meridian Health · Portal rebuild · Marco Ricci");
    await openClient(page, "Meridian Health", /^Waiting on them/);
    await expect(row(page, "Marco for the copy deck")).toBeVisible();
  });

  test("a waiting-on takes a check-in from its field", async ({ page }) => {
    const capture = await openBar(page);
    await capture.kind("Waiting-on").click();
    await page.keyboard.type("Ida on the signed renewal");
    await capture.when.click();
    await page.keyboard.type("in 4 days");
    await expect(capture.panel).toContainText(await niceDay(page, day(4)));
    await expect(capture.panel).toContainText("only resurfaces if nothing comes in");
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Board");
    await expect(cards(page, "waiting", "Ida on the signed renewal")).toContainText("check in");
  });

  test("a waiting-on takes a check-in from the sentence", async ({ page }) => {
    const capture = await openBar(page);
    await capture.kind("Waiting-on").click();
    await page.keyboard.type("Ida on the signed renewal in 4 days");
    await expect(capture.when).toHaveAttribute("placeholder", "in 4 days");
    await expect(capture.panel).toContainText(await niceDay(page, day(4)));
    await page.keyboard.press("Enter");
    await expectNoSheet(page);

    await go(page, "Board");
    await expect(cards(page, "waiting", "Ida on the signed renewal")).toContainText("check in");
  });
});

test.describe("from a client's page", () => {
  test("New todo opens the bar already routed to that client", async ({ page }) => {
    await openClient(page, "Studio Ravel", /^Todos/);
    await page.getByRole("button", { name: "New todo", exact: true }).click();
    const capture = bar(page);
    await expect(capture.text).toBeFocused();
    await expect(capture.text).toHaveAttribute("placeholder", PLACEHOLDER.todo);

    await page.keyboard.type("Order the print proofs tomorrow");
    await expect(chosen(capture.client)).toHaveText("Studio Ravel");
    // Its only project comes along.
    await expect(chosen(capture.project)).toHaveText("Ravel Rebrand");
    await expect(capture.panel).toContainText("from this page");

    await page.keyboard.press("Enter");
    await expectNoSheet(page);
    await expect(row(page, "Order the print proofs")).toContainText("Ravel Rebrand");
  });

  test("a client with several projects leaves the project open", async ({ page }) => {
    await openClient(page, "Kestrel", /^Todos/);
    await page.getByRole("button", { name: "New todo", exact: true }).click();
    const capture = bar(page);
    await expect(capture.text).toBeFocused();
    await page.keyboard.type("Order the print proofs tomorrow");
    await expect(chosen(capture.client)).toHaveText("Kestrel");
    await expect(chosen(capture.project)).toHaveText("— no project —");
  });

  test("the add button follows the open tab", async ({ page }) => {
    await openClient(page, "Eastmoor", /^Waiting on them/);
    await page.getByRole("button", { name: "New waiting-on", exact: true }).click();
    await expect(bar(page).text).toBeFocused();
    await expect(bar(page).text).toHaveAttribute("placeholder", PLACEHOLDER.waiting);
    await page.keyboard.press("Escape");
    await expectNoSheet(page);

    await page.getByRole("tab", { name: /^Ideas/ }).click();
    await page.getByRole("button", { name: "New idea", exact: true }).click();
    await expect(bar(page).text).toBeFocused();
    await expect(bar(page).text).toHaveAttribute("placeholder", PLACEHOLDER.idea);

    await page.keyboard.type("Offer a yearly review");
    await page.keyboard.press("Enter");
    await expectNoSheet(page);
    await expect(row(page, "Offer a yearly review")).toBeVisible();
  });

  test("a sentence naming someone elsewhere overrules the page", async ({ page }) => {
    await openClient(page, "Studio Ravel", /^Todos/);
    await page.getByRole("button", { name: "New todo", exact: true }).click();
    const capture = bar(page);
    await expect(capture.text).toBeFocused();
    await page.keyboard.type("ask Marco for the logo files tomorrow");
    await expect(chosen(capture.client)).toHaveText("Meridian Health");
    await expect(capture.panel).not.toContainText("from this page");
  });
});
