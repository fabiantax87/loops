# Loops

A single-user desktop app (Tauri 2, React, TypeScript, SQLite) for deadlines
owed, answers waited on, and undated ideas. `README.md` explains the item
rules, the screens and how the code is put together. Read it before building
a feature.

## Commands

```sh
pnpm tauri dev     # the app (frontend on port 3001)
pnpm dev           # the UI alone in a browser, on a seeded throwaway database
pnpm test          # vitest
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
- **Red means late, and nothing else.** Only a todo past its deadline is red.
  Amber is a check-in that has arrived. Green is the one affirmative action
  on a screen. Tones are decided in `src/domain/`, not in components.
- **Empty bands vanish.** No zero counts, no empty sections.
- **Items are closed, never deleted.** Done, replied and dropped all land in
  the archive.
- **Borrowed data is read-only.** Google, Productive and GitHub data is
  cached and never written back.
- The v1 "loop" model is gone (court, silence timers, pulse, touchpoints).
  Old migrations still mention it; don't bring it back.

## Finishing

Run the type-check and the tests. When behaviour or a screen changes, update
`README.md` in the same change, and fix any comment that
no longer matches the code.
