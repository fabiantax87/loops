# Loops

A single-user desktop app for the things a calendar can't hold: the deadlines
you owe, the answers you're waiting on, and the ideas you'd get to on a quiet
day. An awareness layer, not an execution layer — no sprints, no sub-tasks,
no statuses to maintain. You read it in the morning; a good day is a short
page.

Tauri 2 · React · TypeScript · SQLite. All local: no accounts of its own, and
the only network traffic is three read-only integrations you opt into.

## Running it

```sh
pnpm install
pnpm tauri dev     # the app; frontend on port 3001 (never 3000)
pnpm dev           # the UI alone in a browser, against a seeded throwaway database
pnpm test          # vitest: logic, database, integrations
pnpm test:e2e      # playwright: the screens, in Chromium and WebKit
pnpm test:coverage # vitest with a coverage table
pnpm seed          # fill the real app database with demo data
pnpm seed --reset  # …throwing away whatever was in there first
```

`pnpm dev` is the fast loop for design work: same components, same schema, same
queries — only the database is different (sql.js in the tab instead of SQLite on
disk). `pnpm seed` refuses to touch a database that already has clients in it.

A dev build never reaches Google, Productive or GitHub and never opens the
keychain, so it does not ask for your password: it shows what the dev database
holds, which `pnpm seed` fills with demo meetings, bookings and pull requests.
To work on a connection itself, run `VITE_LIVE_CONNECTIONS=1 pnpm tauri dev`.

## How it is put together

**Three kinds of item.** A **todo** always has a deadline; the day after
missing it, it goes critical — the only red in the app — and stays pinned
until done or rescheduled. An **idea** usually has no date: ideas rest until a
day with nothing dated anywhere, when the three oldest surface, ones you once
started first, each with "Do it today" and "Not relevant". An idea may carry
an optional date, though, and then it is as pressing as a todo with that
date: critical when late, on Today when due, on the calendar, in the
reminders and the menu-bar count. The only difference left is where it is
filed. A **waiting-on** is
their move: an optional check-in day says when to go chasing, chasing buys
another wait (the window you first gave it, kept between two and fourteen
days), and "They replied" either settles it or turns it into a todo (deadline
required). The other way round, a todo or an idea dragged to the board's
Waiting column becomes a waiting-on sent that day, with a check-in if you
give one.

**A date survives the move to Ideas.** A todo turned into an idea, from its
menu or by dragging its card, keeps its deadline and its time, so nothing
scheduled is lost or overlooked because of the column it sits in. Carried
back, it is a todo with exactly that date again. An idea's date can be set,
changed or taken off from Reschedule; a waiting-on turned into an idea has
no date, since its check-in was never a deadline.

**Ideas are chosen once a day.** The three for a quiet day are picked in the
morning and stored (`app_meta.ideas_of_day`), so a restart doesn't reshuffle
them, picking one up doesn't hide the others, and a deadline captured at noon
doesn't erase the morning's choice.

**The one exception** is a promoted idea: "Do it today" on an idea without a
date makes it a todo without a deadline. It sits with today's work, can't go critical, and can be
demoted back — keeping the fact it was once in progress, which puts it first
in line next time ideas surface. A deadline can be added from its ⋯ menu;
from then on it is a normal todo. A todo that was never an idea can be turned
into one too, and takes its creation day as its age.

**People route capture.** ⌘⇧L opens the capture bar anywhere; the type is an
explicit three-way toggle, and everything else is parsed: "send Sanne the
agreement by fri" files itself under Eastmoor · Ember with Friday as the
deadline, because that is who Sanne is. Names are unique per client rather
than globally, so two clients may each have a John; when one is named on its
own, capture asks which rather than guessing.

**Everything is derived.** `src/db/repo.ts` loads the whole database into a
`Snapshot` after every write, and each screen is a pure function of that value
(`src/domain/`). That is what makes the interesting parts — what's critical,
who to chase, which ideas surface today — testable without a database or a
browser.

| Where | What lives there |
| --- | --- |
| `src-tauri/migrations/` | The schema. One source of truth, run by Rust in the app and by `src/db/migrations.ts` in tests |
| `src/domain/` | All the logic: the dashboard bands, idea selection, chase windows, the capture parser, the calendar's capacity, the board's columns and what a drop writes |
| `src/google/`, `src/productive/`, `src/github/` | The three read-only integrations: auth, the API calls, and a sync each |
| `src/db/` | The `SqlDriver` seam and its three implementations (Tauri, `node:sqlite`, sql.js) |
| `src/ui/` | Screens and the handful of primitives they share |
| `src/dev/` | The seeded demo data, and the script that writes it into the real database |
| `e2e/` | Playwright specs for the screens, run against the seeded browser build |
| `assets/` | The icon source: `icon.svg` for the app, `tray.mvg` for the menu bar |

**Borrowed data stays borrowed.** Google Calendar meetings and Productive
bookings are cached locally (`google_events`, `productive_bookings`) and
replaced a window at a time on every sync; nothing is ever written back. A
calendar that has left the Google account is forgotten at the next sync,
with its events. A
booking is a day-level allocation with no set time, so it never lands on the
hour grid. Instead the calendar's capacity strip adds it to the day's timed
meetings and timed tasks against an eight-hour day, and says in amber when
the day runs over. Credentials live in the macOS Keychain, all three in one
item: the Google refresh token, the GitHub token, and the Productive personal
API token (Settings → API integrations in Productive, pasted with the
organization id). Every connection is made and removed from Settings, the
cog at the foot of the rail. Disconnected, bookings drop out of every view.
If Productive merely stops answering, the calendar keeps the bookings it last
fetched and says beside its capacity that they could not be updated, until
the next sync that succeeds.

**Pull requests chase themselves.** Connect GitHub from Settings
(a personal access token: classic with `repo`, or fine-grained with read
access to pull requests) and give each project its repositories — edit the
project on the client page. Every open pull request you wrote, were assigned,
or were asked to review is cached in `github_pulls` and listed per project on
the client page's Pull requests tab. Each one also makes itself an ordinary todo, due a week after
the pull request opened, with the link in its notes — so a forgotten one goes
critical on Today like any other missed deadline. When the pull request merges
the todo closes as done; closed unmerged it is dropped; a review you gave
counts as done. Ticking the todo off by hand does not bring it back, and a
deadline you rescheduled is left alone. Pull requests in repositories no
project claims make no todo; the project sheet offers those repositories as
suggestions.

**Time is injected.** Nothing calls `new Date()`; the clock comes from
`src/lib/clock.ts`, so tests walk the app forward through deadlines and
check-ins by hand. Instants are UTC ISO strings, days are local `YYYY-MM-DD`,
and the two are never mixed.

## The screens

There is no design file; the screens in `src/ui/` are the reference for how
anything new should look.

- **Today**: the date, then bands in order, each gone when empty: Past its
  deadline (critical cards) → Due today (picked-up ideas first; the done
  check is always on the row, never in the menu) → Their move — time to
  chase. An idea with a date sits in the first two exactly as a todo would.
  Undated ideas only appear when all three are empty. With nothing at all it
  is the quiet screen; with no clients yet, the welcome screen.
- **Client page**: the name, projects with open counts and tone dots beside
  contacts, then tabs: Todos / Waiting on them / Ideas, plus Pull requests
  once a project has a repository. A contact is only a name; clicking it
  opens a popover with the project, role and email, and the edit and remove
  buttons. The open tab has one add button, which
  opens capture pre-routed to this client.
- **Calendar**: day (home), work week and month. Meetings are read-only;
  timed todos and check-ins sit on the hour grid (drag to move, drag the
  bottom edge to resize), untimed ones in the all-day shelf, and the capacity
  strip sits above.
- **Board**: everything open, whatever its date, across all clients and
  filterable by one. A column per kind — Ideas / Todos / Waiting on them —
  ordered as on the client page, and a card per item: title, where it lives,
  one fact about time. Clicking a card opens a sheet with the verbs its row
  would carry. Dragging it to another column changes its kind: an idea
  becomes a picked-up todo (or, if it has a date, a todo with that date), a
  todo goes back to an idea with its date kept, a waiting-on
  dropped on Todos asks for the required deadline, and a drop on Waiting
  offers a check-in. The Done lane lists nothing; a card dropped there is
  closed (a waiting-on as replied, the rest as done) and lands in the
  archive. Order inside a column is derived, never dragged. Columns keep
  their width; in a window too narrow for them the board scrolls sideways,
  with its header and the Done lane staying put.
- **Archive**: everything closed (`done` / `replied` / `dropped`), grouped
  This week / by month, filterable by client.
- **Capture**: one input and a Todo / Idea / Waiting-on toggle (⌥1/2/3). A
  todo shows its required deadline, prefilled from a date in the sentence; an
  idea shows none; a waiting-on offers an optional check-in. Saving needs a
  client, and a deadline for a todo.
- **New client sheet**: only the name is required; the same sheet grows rows
  for projects and contacts, and one save writes all of it.
- **Settings** (the cog at the foot of the rail): where the three connections
  are made and removed, and where an update check can be asked for by hand.

## Rules the code keeps

- **Red means late, and nothing else.** Only an item past its deadline (a
  todo, or an idea given a date) is red. A check-in that has arrived is
  amber; an idea without a date never colours at all. The tone is
  decided in the domain, not per component.
- **Screens don't explain themselves.** A header is a label — the date, the
  client's name, "Archive" — and the content follows straight after. No
  written summaries, no footers, no legends. The only small print is a
  keyboard legend ("⏎ save · esc dismiss"), an error, or an empty state.
- **Empty bands vanish.** A good day is a shorter page, never a row of zeroes.
- **Grey means fine.** A healthy client renders dim; the rail has no legend
  for it.
- **Nothing is deleted, only put down.** Done, replied, and dropped all land
  in the archive.
- **The schema keeps the kind rules.** CHECK constraints on `items`
  (`0005_items.sql`, rebuilt by `0015_idea_dates.sql`) say an idea has no
  check-in, a todo needs a deadline or a picked-up day, and a waiting-on
  knows when it was sent.

## Tests

Two layers, and a rule that every change brings its own.

**vitest** (`pnpm test`) covers everything without a screen: the domain
functions, every write in `src/db/repo.ts` against a real in-memory SQLite,
and the three integrations with `fetch` faked. Tests sit beside the code as
`*.test.ts`. Nothing in them reaches the network or the keychain, and time
is a `ManualClock`, so they say the same thing on any day in any time zone.

**Playwright** (`pnpm test:e2e`) covers the screens. It drives `pnpm dev`,
the real UI on the seeded throwaway database, so each test starts from the
same demo data. Specs live in `e2e/`. They run in two engines: Chromium, and
WebKit, the family the app's own window belongs to on macOS, where pointer
and selection quirks show up. The first run needs the browsers:
`npx playwright install chromium webkit`. Tests run one at a time on
purpose, so the whole suite takes several minutes; while working on one
screen, run its file alone: `npx playwright test e2e/board.spec.ts`.

Neither sees the Tauri window itself. Its size, the Dock icon, the tray, the
global shortcut and the capture popup window are checked by hand.

## The icon

An open loop with the ball sitting outside it — unresolved, and a question
about whose move it is. Regenerate the app icons from the source after editing
it, then rebuild:

```sh
npx tauri icon assets/icon.svg
rm -rf src-tauri/icons/android src-tauri/icons/ios   # desktop-only app
magick -size 256x256 xc:none -draw @assets/tray.mvg - |
  magick - -filter Lanczos -resize 44x44 src-tauri/icons/tray.png
```

A dev build (`pnpm tauri dev`) swaps its Dock and ⌘-tab icon for
`src-tauri/icons/dev.png`, the same icon with an amber DEV band, so it can be
told from the installed app. It is set in `lib.rs` once the event loop is ready, debug builds
only, and is not part of the bundle. Regenerate it after changing the icon:

```sh
cd src-tauri/icons
magick icon.png \( +clone -alpha extract \) \( -size 512x512 xc:none \
  -fill '#cf9a34' -draw 'rectangle 0,346 512,512' \
  -font '/System/Library/Fonts/Supplemental/Arial Bold.ttf' -pointsize 84 \
  -kerning 6 -fill '#0a0b0b' -gravity north -annotate +0+362 'DEV' \) \
  -delete 1 -compose over -composite \( icon.png -alpha extract \) \
  -compose CopyOpacity -composite dev.png
```

The menu-bar mark is separate and flat black: macOS treats it as a template
image, tinting the alpha to match the bar, so colour there would be thrown away.

## Releasing

The installed app updates itself from GitHub Releases: it checks
`releases/latest/download/latest.json` at startup (and every few hours),
downloads in the background, and offers a restart in the title bar. To ship:

```sh
pnpm bump 0.2.0        # writes the version into package.json + tauri.conf.json
git add -A && git commit -m "v0.2.0"
git tag v0.2.0 && git push && git push --tags
```

The `Release` workflow builds on a macOS runner, signs the update artifacts,
and publishes the release. It needs one repository secret,
`TAURI_SIGNING_PRIVATE_KEY` — the contents of `~/.tauri/loops.key` (no
password). The matching public key lives in `tauri.conf.json`; losing the
private key means shipped apps can never verify another update, so keep a copy
somewhere safe.

## Adding a migration

Write `src-tauri/migrations/000N_*.sql`, then register it in both runners:
`migrations()` in `src-tauri/src/lib.rs` and `MIGRATIONS` in
`src/db/migrations.ts`. Never edit a migration that has shipped.
