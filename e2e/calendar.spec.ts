import { expect, test, type Page } from "@playwright/test";
import { archived, cards, go } from "./helpers";
import {
  DECK,
  ESTIMATE,
  addDays,
  block,
  busyDay,
  column,
  control,
  day,
  drag,
  edit,
  expectNoSheet,
  firstWeekday,
  heading,
  hours,
  isWeekend,
  longDay,
  mondayOf,
  monthCell,
  monthName,
  niceDay,
  open,
  openFromShelf,
  pill,
  sheet,
  shelfLine,
  show,
  showDay,
  showMonthOf,
  showWeekOf,
  weekHeader,
  weekTask,
} from "./calendar.helpers";

const STANDUP = "Kestrel standup";
const STEERING = "Eastmoor Ember steering";
const NORTHLIGHT = "Northlight design-system check-in";
const LATE = "Send the Ember data-sharing agreement to Sanne";
const REDIRECTS = "Ship the corporate site redirect map";
const CHECKIN = "Kestrel legal on the processing addendum";
const LONE = "Draft the Ember migration cut-over plan";

/** The day view's shelf pill on the day the seed calls today. */
const TODAY_PILL = "4 late · 4 tasks due today";

/** The day view draws an hour as 64px, the week view as 52. */
const DAY_HOUR = 64;
const WEEK_HOUR = 52;

async function openTask(page: Page, title: string, of?: string) {
  await block(page, title, of).click();
  await expect(sheet(page)).toContainText(title);
  return sheet(page);
}

test.beforeEach(async ({ page }) => {
  await open(page);
  await go(page, "Calendar");
  await expect(column(page, day())).toBeVisible();
});

test.describe("views", () => {
  test("opens on today, in the day view", async ({ page }) => {
    await expect(heading(page)).toHaveText(await longDay(page, day()));
    await expect(page.locator("[data-calendar-day]")).toHaveCount(1);
    await expect(control(page, "Today")).toBeVisible();
  });

  test("Back and Forward step a day at a time, and Today comes home", async ({ page }) => {
    await control(page, "Forward").click();
    await expect(heading(page)).toHaveText(await longDay(page, day(1)));
    await expect(column(page, day(1))).toBeVisible();

    await control(page, "Back").click();
    await control(page, "Back").click();
    await expect(heading(page)).toHaveText(await longDay(page, day(-1)));

    await control(page, "Today").click();
    await expect(heading(page)).toHaveText(await longDay(page, day()));
  });

  test("the arrow keys step and T comes home", async ({ page }) => {
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(heading(page)).toHaveText(await longDay(page, day(2)));
    await page.keyboard.press("ArrowLeft");
    await expect(heading(page)).toHaveText(await longDay(page, day(1)));
    await page.keyboard.press("t");
    await expect(heading(page)).toHaveText(await longDay(page, day()));
  });

  test("the arrow keys leave the calendar alone while a sheet is open", async ({ page }) => {
    await block(page, STEERING).click();
    await expect(sheet(page)).toContainText("Meeting · Google Calendar");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expectNoSheet(page);
    await expect(heading(page)).toHaveText(await longDay(page, day()));
  });

  test("the week view shows the work week, Monday to Friday", async ({ page }) => {
    await show(page, "week");
    const monday = mondayOf(day());
    const days = await page
      .locator("[data-calendar-day]")
      .evaluateAll((all) => all.map((el) => el.getAttribute("data-calendar-day")));
    expect(days).toEqual([0, 1, 2, 3, 4].map((n) => addDays(monday, n)));
    await expect(control(page, "This week")).toBeVisible();
  });

  test("the week view steps a week at a time", async ({ page }) => {
    await show(page, "week");
    const here = await heading(page).textContent();
    const monday = mondayOf(day());

    await control(page, "Forward").click();
    await expect(column(page, addDays(monday, 7))).toBeVisible();
    await expect(heading(page)).not.toHaveText(here ?? "");

    await control(page, "Back").click();
    await control(page, "Back").click();
    await expect(column(page, addDays(monday, -7))).toBeVisible();

    await control(page, "This week").click();
    await expect(column(page, monday)).toBeVisible();
    await expect(heading(page)).toHaveText(here ?? "");
  });

  test("the month view lays whole weeks out under the month's name", async ({ page }) => {
    await show(page, "month");
    await expect(heading(page)).toHaveText(await monthName(page, day()));
    await expect(control(page, "This month")).toBeVisible();
    await expect(page.locator("[data-calendar-day]")).toHaveCount(0);

    const cells = await page.locator("main .grid-cols-7 > button").count();
    expect(cells).toBeGreaterThanOrEqual(28);
    expect(cells % 7).toBe(0);
    await expect(page.locator("main .grid-cols-7 > span")).toHaveText([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
  });

  test("the month view steps a month at a time", async ({ page }) => {
    await show(page, "month");
    const here = await monthName(page, day());

    await control(page, "Forward").click();
    await expect(heading(page)).not.toHaveText(here);
    await control(page, "Back").click();
    await expect(heading(page)).toHaveText(here);
    await control(page, "Back").click();
    await expect(heading(page)).not.toHaveText(here);

    await control(page, "This month").click();
    await expect(heading(page)).toHaveText(here);
  });

  test("the chosen view is still there after visiting another screen", async ({ page }) => {
    await show(page, "week");
    await expect(page.locator("[data-calendar-day]")).toHaveCount(5);
    await go(page, "Board");
    await go(page, "Calendar");
    await expect(page.locator("[data-calendar-day]")).toHaveCount(5);
    await expect(control(page, "This week")).toBeVisible();
  });

  test("a day's header in the week view opens that day", async ({ page }) => {
    const target = addDays(mondayOf(day()), 2);
    await showWeekOf(page, target);
    await weekHeader(page, target).click();

    await expect(heading(page)).toHaveText(await longDay(page, target));
    await expect(page.locator("[data-calendar-day]")).toHaveCount(1);
    await expect(column(page, target)).toBeVisible();
  });

  test("a cell in the month view opens that day", async ({ page }) => {
    const target = day(9);
    await showMonthOf(page, target);
    await monthCell(page, target).click();

    await expect(heading(page)).toHaveText(await longDay(page, target));
    await expect(column(page, target)).toBeVisible();
    // The one task owed that day is waiting in its shelf.
    await expect(pill(page, LONE)).toBeVisible();
  });

  test("the month view counts a day's tasks and meetings instead of naming them", async ({
    page,
  }) => {
    await show(page, "month");
    const cell = monthCell(page, day());
    await expect(cell).toContainText("5 tasks");
    await expect(cell).toContainText("3 meetings");
    await expect(cell).not.toContainText(STANDUP);

    // An overdue todo stays on the day it was owed.
    const missed = day(-3);
    await showMonthOf(page, missed);
    await expect(monthCell(page, missed)).toContainText("1 late");
  });
});

test.describe("meetings", () => {
  test("today's meetings sit on the hour grid at their times", async ({ page }) => {
    const today = day();
    await expect(block(page, STANDUP, today)).toBeVisible();
    await expect(block(page, STEERING, today)).toContainText(
      "11:00 – 12:00 · Leiden 2.14 · Sanne, Wende",
    );
    await expect(block(page, NORTHLIGHT, today)).toContainText("14:00 – 14:45 · Meet");

    // The grid starts at nine: eleven o'clock is two hours down, and an hour long.
    const grid = await column(page, today).boundingBox();
    const steering = await block(page, STEERING, today).boundingBox();
    if (!grid || !steering) throw new Error("grid not laid out");
    expect(steering.y - grid.y).toBeCloseTo(2 * DAY_HOUR + 2, 0);
    expect(steering.height).toBeCloseTo(DAY_HOUR - 4, 0);
  });

  test("meetings that overlap share the width of the day", async ({ page }) => {
    const tomorrow = await showDay(page, 1);
    const grid = await column(page, tomorrow).boundingBox();
    const standup = await block(page, STANDUP, tomorrow).boundingBox();
    const roadmap = await block(page, "Marieke · roadmap", tomorrow).boundingBox();
    const planning = await block(page, "Weekly planning", tomorrow).boundingBox();
    if (!grid || !standup || !roadmap || !planning) throw new Error("grid not laid out");

    expect(standup.width).toBeLessThanOrEqual(grid.width / 2);
    expect(roadmap.width).toBeLessThanOrEqual(grid.width / 2 + 1);
    expect(roadmap.x).toBeGreaterThan(standup.x + standup.width - 1);
    // One that overlaps nothing keeps the whole width.
    expect(planning.width).toBeCloseTo(grid.width, 0);
  });

  test("a meeting opens read-only, with who is in it and where", async ({ page }) => {
    await block(page, STEERING).click();
    const panel = sheet(page);
    await expect(panel).toContainText("Meeting · Google Calendar");
    await expect(panel).toContainText(STEERING);
    await expect(panel).toContainText(`${await longDay(page, day())} · 11:00 – 12:00`);
    await expect(panel).toContainText("Leiden 2.14");
    await expect(panel).toContainText("Sanne de Vries");
    await expect(panel).toContainText("Wende Prins");
    await expect(panel).toContainText("Quarterly steering — agenda:");
    await expect(
      panel.getByRole("link", { name: "https://docs.example.com/ember-steering" }),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: "Open in Google Calendar" })).toBeVisible();

    // Nothing here changes it: no fields, and none of a task's verbs.
    await expect(panel.locator("input, textarea, select")).toHaveCount(0);
    for (const verb of ["Done", "Edit", "Reschedule", "Drop it"]) {
      await expect(panel.getByRole("button", { name: verb, exact: true })).toHaveCount(0);
    }
  });

  test("only a meeting with a call offers to join it", async ({ page }) => {
    await block(page, STANDUP).click();
    await expect(sheet(page).getByRole("button", { name: "Join the call" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expectNoSheet(page);

    await block(page, STEERING).click();
    await expect(sheet(page)).toContainText(STEERING);
    await expect(sheet(page).getByRole("button", { name: "Join the call" })).toHaveCount(0);
  });

  test("a meeting's sheet closes on its X, on Escape and on a click outside", async ({
    page,
  }) => {
    await block(page, STANDUP).click();
    await sheet(page).getByRole("button", { name: "Close" }).click();
    await expectNoSheet(page);

    await block(page, STANDUP).click();
    await expect(sheet(page)).toContainText(STANDUP);
    await page.keyboard.press("Escape");
    await expectNoSheet(page);

    await block(page, STANDUP).click();
    await expect(sheet(page)).toContainText(STANDUP);
    await page.mouse.click(15, 500);
    await expectNoSheet(page);
  });

  test("an all-day meeting waits in the shelf above the grid", async ({ page }) => {
    const offsite = await showDay(page, 3);
    await expect(column(page, offsite).getByRole("button").filter({ hasText: "Design offsite" }))
      .toHaveCount(0);

    await page.locator("main").getByRole("button", { name: /Design offsite/ }).click();
    const panel = sheet(page);
    await expect(panel).toContainText("Meeting · Google Calendar");
    await expect(panel).toContainText("· all day");
  });

  test("a meeting cannot be dragged to another time", async ({ page }) => {
    await drag(page, block(page, STEERING), { dy: DAY_HOUR });
    await page.keyboard.press("Escape");
    await expect(block(page, STEERING)).toContainText("11:00 – 12:00");
  });
});

test.describe("tasks", () => {
  test("a timed task sits on the grid and the untimed ones gather in the shelf", async ({
    page,
  }) => {
    const today = day();
    await expect(block(page, DECK, today)).toContainText(
      "15:30 – 16:15 · Studio Ravel · Ravel Rebrand",
    );
    const grid = await column(page, today).boundingBox();
    const deck = await block(page, DECK, today).boundingBox();
    if (!grid || !deck) throw new Error("grid not laid out");
    expect(deck.y - grid.y).toBeCloseTo(6.5 * DAY_HOUR + 2, 0);

    await expect(pill(page, TODAY_PILL)).toBeVisible();
    await expect(block(page, REDIRECTS)).toHaveCount(0);
  });

  test("the shelf unfolds into its tasks, late ones and check-ins marked", async ({ page }) => {
    await expect(shelfLine(page, REDIRECTS)).toHaveCount(0);
    await pill(page, TODAY_PILL).click();

    await expect(page.locator("main div.group")).toHaveCount(8);
    await expect(shelfLine(page, REDIRECTS)).toContainText("Eastmoor Corporate");
    await expect(shelfLine(page, REDIRECTS).getByText("late", { exact: true })).toHaveCount(0);
    await expect(shelfLine(page, LATE).getByText("late", { exact: true })).toBeVisible();
    await expect(shelfLine(page, CHECKIN).getByText("check-in", { exact: true })).toBeVisible();
    // Late ones lead.
    await expect(page.locator("main div.group").first()).toContainText("late");

    await pill(page, TODAY_PILL).click();
    await expect(shelfLine(page, REDIRECTS)).toHaveCount(0);
  });

  test("ticking a task in the shelf closes it as done", async ({ page }) => {
    await pill(page, TODAY_PILL).click();
    await shelfLine(page, REDIRECTS).getByRole("button", { name: "Done" }).click();

    await expect(shelfLine(page, REDIRECTS)).toHaveCount(0);
    await expect(pill(page, "4 late · 3 tasks due today")).toBeVisible();
    await go(page, "Archive");
    await expect(archived(page, REDIRECTS)).toContainText("done");
  });

  test("ticking a check-in in the shelf closes it as replied", async ({ page }) => {
    await pill(page, TODAY_PILL).click();
    await shelfLine(page, CHECKIN).getByRole("button", { name: "Done" }).click();

    await expect(shelfLine(page, CHECKIN)).toHaveCount(0);
    await go(page, "Archive");
    await expect(archived(page, CHECKIN)).toContainText("replied");
  });

  test("a double click on a shelf line opens the task", async ({ page }) => {
    await pill(page, TODAY_PILL).click();
    await shelfLine(page, REDIRECTS).getByText(REDIRECTS).dblclick();
    await expect(sheet(page)).toContainText(REDIRECTS);
    await expect(sheet(page)).toContainText("all day");
  });

  test("another day's shelf counts its tasks without calling them due today", async ({
    page,
  }) => {
    await showDay(page, 6);
    await expect(pill(page, /^2 tasks/)).toBeVisible();
    await expect(pill(page, /due today/)).toHaveCount(0);
  });

  test("a day with one task names it in the shelf", async ({ page }) => {
    await showDay(page, 9);
    await pill(page, LONE).click();
    await expect(shelfLine(page, LONE)).toContainText("Eastmoor Ember");
  });

  test("a lone task in the week view's lane opens straight from there", async ({ page }) => {
    // Each of these days owes exactly one untimed todo: a pull request's.
    const titles: Record<string, string> = {
      [day(3)]: "Get PR #63 merged: Appointment list: empty and loading states",
      [day(4)]: "Get PR #97 merged: Paginate /matches so the portal stops timing out",
      [day(5)]: "Review PR #221: Cookie banner: remember the choice across subdomains",
    };
    const target = firstWeekday([3, 4, 5]);
    await showWeekOf(page, target);
    await page.locator("main").getByRole("button", { name: titles[target] }).click();

    const panel = sheet(page);
    await expect(panel).toContainText(titles[target]);
    await expect(panel).toContainText(`${await niceDay(page, target)} · all day`);
  });

  test("a click on a task opens it with its facts and verbs", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await expect(panel.getByText("Task", { exact: true })).toBeVisible();
    await expect(panel).toContainText("Studio Ravel · Ravel Rebrand");
    await expect(panel).toContainText(`${await niceDay(page, day())} · 15:30 · 45 min`);
    for (const verb of ["Done", "Reschedule", "Edit", "Drop it"]) {
      await expect(panel.getByRole("button", { name: verb, exact: true }).last()).toBeVisible();
    }
    // Reading is not editing: no field until the pencil is pressed.
    await expect(panel.locator("input, textarea")).toHaveCount(0);
  });

  test("a task's sheet closes on Escape and leaves the task alone", async ({ page }) => {
    await openTask(page, DECK);
    await page.keyboard.press("Escape");
    await expectNoSheet(page);
    await expect(block(page, DECK)).toContainText("15:30 – 16:15");
  });

  test("Done closes the task and takes it off the grid", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Done", exact: true }).last().click();

    await expectNoSheet(page);
    await expect(block(page, DECK)).toHaveCount(0);
    await go(page, "Archive");
    await expect(archived(page, DECK)).toContainText("done");
  });

  test("the check beside the title closes the task too", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Done", exact: true }).first().click();

    await expect(block(page, DECK)).toHaveCount(0);
    await go(page, "Archive");
    await expect(archived(page, DECK)).toContainText("done");
  });

  test("Drop it sends the task to the archive as dropped", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Drop it", exact: true }).click();

    await expect(block(page, DECK)).toHaveCount(0);
    await go(page, "Archive");
    await expect(archived(page, DECK)).toContainText("dropped");
  });

  test("Reschedule to tomorrow moves the day and keeps the time", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Reschedule", exact: true }).click();
    await panel.getByRole("button", { name: /^Tomorrow/ }).click();

    await expectNoSheet(page);
    await expect(block(page, DECK)).toHaveCount(0);
    const tomorrow = await showDay(page, 1);
    await expect(block(page, DECK, tomorrow)).toContainText("15:30 – 16:15");
  });

  test("Reschedule takes a typed day and time", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Reschedule", exact: true }).click();
    await panel.getByRole("button", { name: "Pick a date…" }).click();
    const field = page.getByPlaceholder("mon · fri 15:00 · 12 sep");
    await expect(field).toBeFocused();
    await page.keyboard.type("in 2 days 12:00");
    await expect(panel).toContainText(`${await niceDay(page, day(2))} · 12:00`);
    await page.keyboard.press("Enter");

    await expectNoSheet(page);
    await expect(block(page, DECK)).toHaveCount(0);
    const then = await showDay(page, 2);
    await expect(block(page, DECK, then)).toContainText("12:00 – 12:45");
  });

  test("Escape closes the reschedule choices before it closes the sheet", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Reschedule", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Pick a date…" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(panel.getByRole("button", { name: "Pick a date…" })).toHaveCount(0);
    await expect(panel).toContainText(DECK);

    await page.keyboard.press("Escape");
    await expectNoSheet(page);
  });

  test("a task turned into an idea keeps its place on the calendar", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Reschedule", exact: true }).click();
    await panel.getByRole("button", { name: "Turn it into an idea" }).click();

    await expectNoSheet(page);
    // Its day and its time came along.
    await expect(block(page, DECK, day())).toContainText("15:30 – 16:15");
    await go(page, "Board");
    await expect(cards(page, "idea", DECK)).toBeVisible();
  });

  test("an idea with a time is dragged to another time like any task", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Reschedule", exact: true }).click();
    await panel.getByRole("button", { name: "Turn it into an idea" }).click();
    await expectNoSheet(page);

    await drag(page, block(page, DECK), { dy: DAY_HOUR });
    await expect(block(page, DECK, day())).toContainText("16:30 – 17:15");
    await go(page, "Board");
    await expect(cards(page, "idea", DECK)).toBeVisible();
  });

  test("an idea on the calendar can have its date taken off from the editor", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Reschedule", exact: true }).click();
    await panel.getByRole("button", { name: "Turn it into an idea" }).click();
    await expectNoSheet(page);

    const again = await openTask(page, DECK);
    await again.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("button", { name: "No date", exact: true }).click();

    await expectNoSheet(page);
    await expect(block(page, DECK)).toHaveCount(0);
    await go(page, "Board");
    await expect(cards(page, "idea", DECK)).toContainText("noted");
  });

  test("a todo's editor offers no way to take its deadline off", async ({ page }) => {
    const panel = await openTask(page, DECK);
    await panel.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByText("Edit task")).toBeVisible();
    await expect(page.getByRole("button", { name: "No date", exact: true })).toHaveCount(0);
  });

  test("an overdue task says so when opened", async ({ page }) => {
    const panel = await openFromShelf(page, LATE);
    await expect(panel).toContainText("Task · overdue");
    await expect(panel).toContainText(`${await niceDay(page, day(-3))} · all day`);
  });

  test("a check-in opens with a waiting-on's verbs", async ({ page }) => {
    const panel = await openFromShelf(page, CHECKIN);
    await expect(panel.getByText("Check-in", { exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Chase", exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "They replied", exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Drop it — it won't come" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Reschedule", exact: true })).toHaveCount(0);
  });

  test("chasing a check-in pushes it off today", async ({ page }) => {
    const panel = await openFromShelf(page, CHECKIN);
    await panel.getByRole("button", { name: "Chase", exact: true }).click();

    await expectNoSheet(page);
    await expect(shelfLine(page, CHECKIN)).toHaveCount(0);
    await expect(pill(page, "4 late · 3 tasks due today")).toBeVisible();
    // Still open, still theirs.
    await go(page, "Board");
    await expect(cards(page, "waiting", CHECKIN)).toContainText("check in");
  });

  test("a reply that settles it closes the check-in as replied", async ({ page }) => {
    const panel = await openFromShelf(page, CHECKIN);
    await panel.getByRole("button", { name: "They replied", exact: true }).click();
    await panel.getByRole("button", { name: "That settles it" }).click();

    await expectNoSheet(page);
    await go(page, "Archive");
    await expect(archived(page, CHECKIN)).toContainText("replied");
  });

  test("a reply that makes it your move asks for a deadline and makes a todo", async ({
    page,
  }) => {
    const panel = await openFromShelf(page, CHECKIN);
    await panel.getByRole("button", { name: "They replied", exact: true }).click();
    await panel.getByRole("button", { name: "Now it's my move" }).click();
    await expect(panel).toContainText("Deadline · required");
    await expect(page.getByPlaceholder("mon · fri 15:00 · 12 sep")).toBeFocused();
    await page.keyboard.type("in 3 days");
    await page.keyboard.press("Enter");

    await expectNoSheet(page);
    await go(page, "Board");
    await expect(cards(page, "waiting", CHECKIN)).toHaveCount(0);
    await expect(cards(page, "todo", CHECKIN)).toBeVisible();
  });

  test("dropping a check-in archives it as dropped", async ({ page }) => {
    const panel = await openFromShelf(page, CHECKIN);
    await panel.getByRole("button", { name: "Drop it — it won't come" }).click();

    await expectNoSheet(page);
    await go(page, "Archive");
    await expect(archived(page, CHECKIN)).toContainText("dropped");
  });
});

test.describe("the task editor", () => {
  test("opens from the pencil with the task as it stands", async ({ page }) => {
    const fields = await edit(page, await openTask(page, DECK));
    await expect(fields.panel).toContainText("Edit task");
    await expect(fields.title).toHaveValue(DECK);
    await expect(fields.day).toHaveValue("");
    await expect(fields.day).toHaveAttribute("placeholder", await niceDay(page, day()));
    await expect(fields.time).toHaveValue("15:30");
    await expect(fields.amount).toHaveValue("45");
    await expect(fields.unit).toHaveValue("min");
  });

  test("a length of whole hours opens in hours", async ({ page }) => {
    const due = await showDay(page, 5);
    const fields = await edit(page, await openTask(page, ESTIMATE, due));
    await expect(fields.amount).toHaveValue("2");
    await expect(fields.unit).toHaveValue("h");
  });

  test("a new time moves the task on the grid", async ({ page }) => {
    const fields = await edit(page, await openTask(page, DECK));
    await fields.time.fill("9:15");
    await fields.save.click();

    await expectNoSheet(page);
    await expect(block(page, DECK)).toContainText("09:15 – 10:00");
  });

  test("a new length makes the task longer", async ({ page }) => {
    const fields = await edit(page, await openTask(page, DECK));
    await fields.amount.fill("90");
    await fields.save.click();

    await expectNoSheet(page);
    await expect(block(page, DECK)).toContainText("15:30 – 17:00");
    const box = await block(page, DECK).boundingBox();
    expect(box?.height).toBeCloseTo(1.5 * DAY_HOUR - 4, 0);
  });

  test("changing the unit restates the length rather than changing it", async ({ page }) => {
    const fields = await edit(page, await openTask(page, DECK));
    await fields.unit.selectOption("h");
    await expect(fields.amount).toHaveValue("0.75");
    await expect(fields.panel.getByText("45 min", { exact: true })).toBeVisible();

    await fields.amount.fill("1.5");
    await expect(fields.panel.getByText("90 min", { exact: true })).toBeVisible();
    await fields.unit.selectOption("min");
    await expect(fields.amount).toHaveValue("90");

    await fields.save.click();
    await expect(block(page, DECK)).toContainText("15:30 – 17:00");
  });

  test("a typed day moves the task to that day", async ({ page }) => {
    const fields = await edit(page, await openTask(page, DECK));
    await fields.day.fill("tomorrow");
    await expect(fields.panel).toContainText(`${await niceDay(page, day(1))} ⏎`);
    await fields.save.click();

    await expectNoSheet(page);
    await expect(block(page, DECK)).toHaveCount(0);
    const tomorrow = await showDay(page, 1);
    await expect(block(page, DECK, tomorrow)).toContainText("15:30 – 16:15");
  });

  test("clearing the time sends the task to the all-day shelf", async ({ page }) => {
    const fields = await edit(page, await openTask(page, DECK));
    await fields.time.fill("");
    await fields.save.click();

    await expectNoSheet(page);
    await expect(block(page, DECK)).toHaveCount(0);
    await pill(page, "4 late · 5 tasks due today").click();
    await expect(shelfLine(page, DECK)).toBeVisible();
  });

  test("giving an untimed task a time puts it on the grid", async ({ page }) => {
    const fields = await edit(page, await openFromShelf(page, REDIRECTS));
    await expect(fields.time).toHaveValue("");
    await expect(fields.amount).toHaveValue("30");
    await fields.time.fill("13");
    await fields.amount.fill("60");
    await fields.save.click();

    await expectNoSheet(page);
    await expect(block(page, REDIRECTS, day())).toContainText(
      "13:00 – 14:00 · Eastmoor · Eastmoor Corporate",
    );
    await expect(pill(page, "4 late · 3 tasks due today")).toBeVisible();
  });

  test("a time before nine stretches the grid to hold it", async ({ page }) => {
    const gutter = page.locator("main").getByText("07:00", { exact: true });
    await expect(gutter).toHaveCount(0);

    const fields = await edit(page, await openTask(page, DECK));
    await fields.time.fill("7:30");
    await fields.save.click();

    await expect(block(page, DECK)).toContainText("07:30 – 08:15");
    await expect(gutter).toBeVisible();
  });

  test("the title and notes are saved with ⌘⏎", async ({ page }) => {
    const renamed = "Rehearse the rebrand deck";
    const fields = await edit(page, await openTask(page, DECK));
    await fields.title.fill(renamed);
    await fields.notes.fill("Bring the printed copies");
    await page.keyboard.press("ControlOrMeta+Enter");

    await expectNoSheet(page);
    await expect(block(page, DECK)).toHaveCount(0);
    const panel = await openTask(page, renamed);
    await expect(panel).toContainText("Bring the printed copies");
  });

  test("Save stays off while a field cannot be read", async ({ page }) => {
    const fields = await edit(page, await openTask(page, DECK));
    await expect(fields.save).toBeEnabled();

    await fields.time.fill("25:00");
    await expect(fields.panel).toContainText("time?");
    await expect(fields.save).toBeDisabled();
    await fields.time.fill("half past three");
    await expect(fields.save).toBeDisabled();
    await fields.time.fill("15:30");
    await expect(fields.save).toBeEnabled();

    await fields.day.fill("someday");
    await expect(fields.save).toBeDisabled();
    await fields.day.fill("");
    await expect(fields.save).toBeEnabled();

    for (const length of ["0", "-5", "soon", ""]) {
      await fields.amount.fill(length);
      await expect(fields.save).toBeDisabled();
    }
    await fields.amount.fill("45");
    await expect(fields.save).toBeEnabled();

    await fields.title.fill("   ");
    await expect(fields.save).toBeDisabled();
  });

  test("Escape dismisses the editor without saving", async ({ page }) => {
    const fields = await edit(page, await openTask(page, DECK));
    await fields.title.fill("Something else entirely");
    await fields.time.fill("10:00");
    await page.keyboard.press("Escape");

    await expectNoSheet(page);
    await expect(block(page, DECK)).toContainText("15:30 – 16:15");
  });

  test("a check-in is edited in its own words and can take a time", async ({ page }) => {
    const fields = await edit(page, await openFromShelf(page, CHECKIN));
    await expect(fields.panel).toContainText("Edit check-in");
    await expect(fields.panel).toContainText("Check-in day");
    await fields.time.fill("12:00");
    await fields.amount.fill("60");
    await fields.save.click();

    await expect(block(page, CHECKIN, day())).toContainText("12:00 – 13:00");
    const panel = await openTask(page, CHECKIN);
    await expect(panel.getByText("Check-in", { exact: true })).toBeVisible();
  });
});

test.describe("dragging", () => {
  test("a task dragged down an hour is rescheduled an hour later", async ({ page }) => {
    await drag(page, block(page, DECK), { dy: DAY_HOUR });
    await expect(block(page, DECK)).toContainText("16:30 – 17:15");

    // It was written, not just drawn.
    const panel = await openTask(page, DECK);
    await expect(panel).toContainText("16:30 · 45 min");
  });

  test("a drag snaps to the quarter hour", async ({ page }) => {
    // 20px is a little under nineteen minutes.
    await drag(page, block(page, DECK), { dy: 20 });
    await expect(block(page, DECK)).toContainText("15:45 – 16:30");

    await drag(page, block(page, DECK), { dy: -40 });
    await expect(block(page, DECK)).toContainText("15:15 – 16:00");
  });

  test("the block follows the pointer before it is let go", async ({ page }) => {
    await drag(page, block(page, DECK), { dy: -2 * DAY_HOUR }, { release: false });
    await expect(block(page, DECK)).toContainText("15:30 – 16:15");
    const grid = await column(page, day()).boundingBox();
    const lifted = await block(page, DECK).boundingBox();
    if (!grid || !lifted) throw new Error("grid not laid out");
    expect(lifted.y - grid.y).toBeCloseTo(4.5 * DAY_HOUR + 2, 0);

    await page.mouse.up();
    await expect(block(page, DECK)).toContainText("13:30 – 14:15");
  });

  test("a task cannot be dragged above the top of the grid", async ({ page }) => {
    await drag(page, block(page, DECK), { dy: -9 * DAY_HOUR });
    await expect(block(page, DECK)).toContainText("09:00 – 09:45");
    await expect(page.locator("main").getByText("08:00", { exact: true })).toHaveCount(0);
  });

  test("Escape in the middle of a drag puts the task back", async ({ page }) => {
    await drag(page, block(page, DECK), { dy: DAY_HOUR }, { release: false });
    await page.keyboard.press("Escape");
    await page.mouse.up();

    await expect(block(page, DECK)).toContainText("15:30 – 16:15");
    await expectNoSheet(page);
  });

  test("a press that barely moves is a click, not a drag", async ({ page }) => {
    await drag(page, block(page, DECK), { dy: 3 });
    await expect(sheet(page)).toContainText(DECK);
    await expect(sheet(page)).toContainText("15:30 · 45 min");
  });

  test("dragging the bottom edge makes a task longer", async ({ page }) => {
    await drag(page, block(page, DECK), { dy: DAY_HOUR / 2 }, { grip: "edge" });
    await expect(block(page, DECK)).toContainText("15:30 – 16:45");

    const panel = await openTask(page, DECK);
    await expect(panel).toContainText("15:30 · 1.25 h");
  });

  test("a task cannot be made shorter than a quarter of an hour", async ({ page }) => {
    await drag(page, block(page, DECK), { dy: -3 * DAY_HOUR }, { grip: "edge" });
    await expect
      .poll(async () => (await block(page, DECK).boundingBox())?.height)
      .toBeLessThan(30);

    const panel = await openTask(page, DECK);
    await expect(panel).toContainText("15:30 · 15 min");
  });

  test("a dragged check-in stays a check-in", async ({ page }) => {
    const fields = await edit(page, await openFromShelf(page, CHECKIN));
    await fields.time.fill("12:00");
    await fields.amount.fill("60");
    await fields.save.click();
    await expect(block(page, CHECKIN)).toContainText("12:00 – 13:00");

    await drag(page, block(page, CHECKIN), { dy: DAY_HOUR });
    await expect(block(page, CHECKIN)).toContainText("13:00 – 14:00");
    const panel = await openTask(page, CHECKIN);
    await expect(panel.getByRole("button", { name: "Chase", exact: true })).toBeVisible();
  });

  test("in the week view a task dragged down an hour moves an hour", async ({ page }) => {
    const task = weekTask();
    await showWeekOf(page, task.day);
    const [h, m] = task.time.split(":");
    const later = `${String(Number(h) + 1).padStart(2, "0")}:${m}`;

    await drag(page, block(page, task.title, task.day), { dy: WEEK_HOUR });
    await expect
      .poll(async () => {
        const grid = await column(page, task.day).boundingBox();
        const moved = await block(page, task.title, task.day).boundingBox();
        return grid && moved ? Math.round(moved.y - grid.y) : null;
      })
      .toBe(Math.round((Number(h) + 1 + Number(m) / 60 - 9) * WEEK_HOUR + 2));

    const panel = await openTask(page, task.title, task.day);
    await expect(panel).toContainText(`${await niceDay(page, task.day)} · ${later}`);
  });

  /** Carry the week's timed task to the column next door, drifting `dy` on the way. */
  async function carryToNeighbour(page: Page, dy: number) {
    const task = weekTask();
    const friday = addDays(mondayOf(task.day), 4);
    const target = addDays(task.day, task.day === friday ? -1 : 1);
    await showWeekOf(page, task.day);

    const from = await block(page, task.title, task.day).boundingBox();
    const to = await column(page, target).boundingBox();
    if (!from || !to) throw new Error("week not laid out");
    await drag(page, block(page, task.title, task.day), {
      dx: to.x + to.width / 2 - (from.x + from.width / 2),
      dy,
    });
    return { task, target };
  }

  test("in the week view a task dragged sideways moves to that day", async ({ page }) => {
    // A hand never travels dead level; 6px is not enough to change the time.
    const { task, target } = await carryToNeighbour(page, 6);

    await expect(block(page, task.title, target)).toBeVisible();
    await expect(block(page, task.title, task.day)).toHaveCount(0);
    const panel = await openTask(page, task.title, target);
    await expect(panel).toContainText(`${await niceDay(page, target)} · ${task.time}`);
  });

  test("a dead-level sideways drag moves the task too", async ({ page }) => {
    const { task, target } = await carryToNeighbour(page, 0);

    await expect(block(page, task.title, target)).toBeVisible();
    await expect(block(page, task.title, task.day)).toHaveCount(0);
    await expectNoSheet(page);
  });

  test("in the day view a sideways drag changes nothing", async ({ page }) => {
    await drag(page, block(page, DECK), { dx: -200 });
    await expect(block(page, DECK, day())).toContainText("15:30 – 16:15");
  });
});

test.describe("capacity", () => {
  test("a day that runs over says so in amber", async ({ page }) => {
    const busy = busyDay();
    await showDay(page, busy.offset);

    const total = page.locator("main").getByRole("button", { name: busy.total, exact: true });
    await expect(total).toBeVisible();
    await expect(total).toHaveClass(/text-amber/);

    const main = page.locator("main");
    await expect(main.getByRole("button", { name: `${busy.booking} 6h` })).toBeVisible();
    await expect(main.getByText(`Meetings${busy.meetings}`)).toBeVisible();
    if (busy.tasks) await expect(main.getByText(`Timed tasks${busy.tasks}`)).toBeVisible();
    else await expect(main.getByText("Timed tasks")).toHaveCount(0);
  });

  test("the total opens what the day is made of", async ({ page }) => {
    const busy = busyDay();
    const shown = await showDay(page, busy.offset);
    await page.locator("main").getByRole("button", { name: busy.total, exact: true }).click();

    const panel = sheet(page);
    await expect(panel).toContainText("Day total");
    await expect(panel).toContainText(`${busy.sum} of 8`);
    await expect(panel).toContainText(`${busy.over} over`);
    await expect(panel).toContainText(await longDay(page, shown));
    await expect(panel).toContainText(busy.booking);
    await expect(panel).toContainText("Productive · no set time");
    await expect(panel).toContainText(busy.meeting);
    await expect(panel).toContainText("of an 8h day");

    // A line leads to the thing itself.
    await panel.getByText(busy.meeting, { exact: true }).click();
    await expect(sheet(page)).toContainText("Meeting · Google Calendar");
    await expect(sheet(page)).toContainText(busy.meeting);
    await expect(page.locator(".fixed.inset-0")).toHaveCount(1);
  });

  test("a booking opens read-only", async ({ page }) => {
    const busy = busyDay();
    await showDay(page, busy.offset);
    await page.locator("main").getByRole("button", { name: `${busy.booking} 6h` }).click();

    const panel = sheet(page);
    await expect(panel).toContainText("Productive booking");
    await expect(panel).toContainText(busy.budget);
    await expect(panel).toContainText(busy.client);
    await expect(panel).toContainText("6h · no set time");
    await expect(panel).toContainText("read-only");
    await expect(panel.getByRole("button", { name: "Open in Productive ↗" })).toBeVisible();
    await expect(panel.locator("input, textarea, select")).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expectNoSheet(page);
  });

  test("a segment of the bar opens what it stands for", async ({ page }) => {
    const busy = busyDay();
    await showDay(page, busy.offset);
    // Bookings come first in the bar.
    await page.locator("main span[role=button]").first().click();
    await expect(sheet(page)).toContainText("Productive booking");
  });

  test("a light day shows what is committed out of eight hours", async ({ page }) => {
    // Fifteen days on holds one two-hour meeting and nothing else.
    await showDay(page, 15);
    const total = page.locator("main").getByRole("button", { name: "2h of 8", exact: true });
    await expect(total).toBeVisible();
    await expect(total).not.toHaveClass(/text-amber/);

    await total.click();
    await expect(sheet(page)).toContainText("6h to spare");
  });

  test("a day with nothing timed has no strip and no shelf", async ({ page }) => {
    await showDay(page, 16);
    const main = page.locator("main");
    await expect(main.getByRole("button", { name: / of 8$| over$/ })).toHaveCount(0);
    await expect(main.getByText("all day", { exact: true })).toHaveCount(0);
    await expect(column(page, day(16)).getByRole("button")).toHaveCount(0);
  });

  test("the total follows a task as it grows", async ({ page }) => {
    // Bookings skip weekends; the meetings and the task are there either way.
    const before = (isWeekend(day()) ? 0 : 6 * 60) + 135 + 45;
    const label = (minutes: number) =>
      minutes > 480 ? `${hours(minutes)} · ${hours(minutes - 480)} over` : `${hours(minutes)} of 8`;
    const main = page.locator("main");
    await expect(main.getByRole("button", { name: label(before), exact: true })).toBeVisible();

    await drag(page, block(page, DECK), { dy: DAY_HOUR / 2 }, { grip: "edge" });
    await expect(main.getByRole("button", { name: label(before + 30), exact: true })).toBeVisible();
    await expect(main.getByText("Timed tasks1h15")).toBeVisible();
  });

  test("the week view marks an overbooked day in its header", async ({ page }) => {
    const busy = busyDay();
    const target = day(busy.offset);
    await showWeekOf(page, target);

    const header = weekHeader(page, target);
    await expect(header).toContainText(`+${busy.over}`);
    await expect(header).toContainText(busy.sum);
    await expect(header).toContainText(`${busy.booking} 6h`);
    await expect(header.getByText(`+${busy.over}`, { exact: true })).toHaveClass(/text-amber/);
  });

  test("the month view marks an overbooked day and names its project", async ({ page }) => {
    const busy = busyDay();
    const target = day(busy.offset);
    await showMonthOf(page, target);

    const cell = monthCell(page, target);
    await expect(cell).toContainText(`+${busy.over}`);
    await expect(cell).toContainText(busy.budget);
  });
});
