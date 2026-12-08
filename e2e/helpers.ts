import { expect, type Locator, type Page } from "@playwright/test";

export type Lane = "idea" | "todo" | "waiting" | "done";

/** Load the app and wait until the seeded database is on screen. */
export async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  // The first paint waits on the database being built and seeded in the tab,
  // which on a busy machine takes longer than an ordinary assertion allows.
  await expect(rail(page, "Today")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("main")).not.toBeEmpty();
}

/** A button in the left rail: a screen, or a client by name. */
export function rail(page: Page, name: string): Locator {
  return page.locator("nav").getByRole("button", { name, exact: true });
}

export async function go(page: Page, screen: "Today" | "Calendar" | "Board" | "Archive") {
  await rail(page, screen).click();
}

export function lane(page: Page, name: Lane): Locator {
  return page.locator(`[data-board-lane="${name}"]`);
}

/** Every card in a lane, or the one carrying this title. */
export function cards(page: Page, name: Lane, title?: string): Locator {
  const all = lane(page, name).locator('[role="button"]');
  return title ? all.filter({ hasText: title }) : all;
}

/**
 * Carry something to somewhere with the real pointer: press, travel in a few
 * steps so the drag is seen to lift, release. Playwright's own dragTo speaks
 * HTML drag-and-drop, which the app does not use.
 */
export async function carry(page: Page, from: Locator, to: Locator): Promise<void> {
  // Bring the source into view first, and only then measure: a lane is taller
  // than the window, and scrolling to it afterwards would move the source.
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error("nothing on screen to drag");
  const height = page.viewportSize()?.height ?? 800;
  const start = { x: a.x + a.width / 2, y: a.y + Math.min(a.height / 2, 20) };
  const end = {
    x: b.x + b.width / 2,
    // Somewhere inside the lane that is also inside the window.
    y: Math.min(Math.max(b.y + 120, 140), Math.min(b.y + b.height, height) - 60),
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 8, start.y + 8, { steps: 2 });
  await page.mouse.move(end.x, end.y, { steps: 8 });
  // The hook reads the pointer once per frame; give it that frame.
  await page.waitForTimeout(60);
  await page.mouse.up();
}

/** The row on Today or a client page that carries this title. */
export function row(page: Page, title: string): Locator {
  return page
    .locator("main")
    .getByText(title, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'items-center')][1]");
}

/** The archive's line for an item: its outcome verb and its title. */
export function archived(page: Page, title: string): Locator {
  return page
    .locator("main")
    .getByText(title, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'border-t')][1]");
}
