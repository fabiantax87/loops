# Loops

A single-user desktop app (Tauri 2, React, TypeScript, SQLite) for deadlines
owed, answers waited on, and undated ideas. `README.md` explains the item
rules, the screens and how the code is put together. Read it before building
a feature.

## Commands

```sh
pnpm tauri dev     # the app (frontend on port 3001)
pnpm dev           # the UI alone in a browser, on a seeded throwaway database
pnpm test          # vitest: logic, database, integrations
pnpm test:e2e      # playwright: the screens, in Chromium and WebKit
pnpm test:coverage # vitest with a coverage table
npx tsc --noEmit   # type-check
```

Never use port 3000. Stop any dev server you start.

## Where things go

- `src/domain/` holds all logic as pure functions of the `Snapshot`. Screens
  call a `build…` function and render the result; they don't decide anything.
- `src/ui/` holds screens and shared primitives. `src/ui/calendar/` is the
  calendar, `src/ui/board/` the board.
- `src/db/repo.ts` is the only place that writes SQL.
- A new migration goes in `src-tauri/migrations/` and is registered in both
  `src-tauri/src/lib.rs` and `src/db/migrations.ts`. Never edit a shipped one.
- Time comes from the injected clock (`src/lib/clock.ts`), never `new Date()`.
  Days are local `YYYY-MM-DD`, instants are UTC ISO strings.

## Building UI

There is no design file. The existing screens are the reference: copy the
structure, spacing and classes of the closest one.

- A page like Today or a client page: start from `src/ui/TodayScreen.tsx` or
  `src/ui/ClientScreen.tsx`.
- A sheet: use `Sheet` from `src/ui/Sheet.tsx`.
- Rows, bands, menus and labels: use what `src/ui/primitives.tsx` and
  `src/ui/rows.tsx` already export before writing new ones.
- Colours come from the tokens in `src/styles.css`. Don't add new ones
  casually.

## Rules

- **Screens don't explain themselves.** A header is a label (the date, a
  name, "Archive") and the content follows directly. Do not add written
  headlines, summary paragraphs, explanatory footers, legends or hint texts.
  The only small print allowed is a keyboard legend ("⏎ save · esc dismiss"),
  an error, or an empty state.
- **Red means late, and nothing else.** Only an item past its deadline (a
  todo, or an idea given a date) is red.
  Amber is a check-in that has arrived. Green is the one affirmative action
  on a screen. Tones are decided in `src/domain/`, not in components.
- **Empty bands vanish.** No zero counts, no empty sections.
- **Items are closed, never deleted.** Done, replied and dropped all land in
  the archive.
- **Borrowed data is read-only.** Google, Productive and GitHub data is
  cached and never written back.
- The v1 "loop" model is gone (court, silence timers, pulse, touchpoints).
  Old migrations still mention it; don't bring it back.

## Tests

Every change ships with its tests, in the same change. A feature without
tests is not finished, and neither is a bug fix without a test that fails
before the fix.

- **Logic goes in vitest.** Anything in `src/domain/`, `src/db/`, `src/lib/`,
  an integration or a sync gets a `*.test.ts` beside it. Use `createTestDb`
  (`src/test/sqlite.ts`) and a `ManualClock`; fake `fetch` and Tauri imports,
  never reach the network or the keychain.
- **Screens go in Playwright.** A new screen, sheet, row action or gesture
  gets a spec in `e2e/`, built from `e2e/helpers.ts`. Tests run on the seeded
  demo database (`src/dev/seed.ts`), which is relative to today: never
  hard-code a date or a weekday, and add to the seed when a feature needs
  data it does not have.
- **Playwright runs one test at a time** (`workers: 1` in
  `playwright.config.ts`); leave it so, and never start two runs at once.
  Don't edit `src/` while a run is going: the hot reload re-seeds the
  database under the test that is running. While iterating, run one file in
  one engine (`npx playwright test e2e/board.spec.ts --project=chromium`).
- **A suspected bug found while testing is reported, not papered over.** Mark
  the test for the right behaviour `it.fails` or `test.fixme` with a line
  saying why, and say so; when the bug is fixed the marker comes off.
- **A changed behaviour changes its tests.** Update the tests that describe
  the old behaviour; do not delete or loosen one to get past a failure. If a
  test fails and the code is right, say so before editing the test.
- **What tests cannot see is checked by hand and said so:** the Tauri window
  itself (size, Dock icon, tray, global shortcut, the capture popup window).

## Finishing

Run all of these, every time, even for a change that looks unrelated; a
failure anywhere is yours to explain before the work is called done:

```sh
npx tsc --noEmit
pnpm test
pnpm test:e2e
```

For a change to a screen, also look at it in the browser (`pnpm dev`, with
`agent-browser`), since a passing test does not say it looks right. When
behaviour or a screen changes, update `README.md` in the same change, and
fix any comment that no longer matches the code.
