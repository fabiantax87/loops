import type { SqlDriver } from "../db/driver";
import type { Clock } from "../lib/clock";
import { type Day, addDays, dayStart, nowInstant, today } from "../lib/time";
import { githubPulls } from "../db/repo";
import type { ItemKind, ItemOutcome } from "../domain/types";

/**
 * A believable spread of work: one deadline missed, two landing today, someone
 * to chase, waiting-ons still inside their window, ideas of every age, and a
 * few weeks of archive. Times are relative to the clock so the demo never
 * goes stale.
 */

interface SeedItem {
  client: string;
  project?: string;
  contact?: string;
  kind: ItemKind;
  title: string;
  /** All days are offsets from today: -3 is three days ago. */
  deadline?: number;
  /** Local 'HH:MM' on the deadline day — puts the todo on the calendar grid. */
  deadlineTime?: string;
  /** Minutes the task takes; unset means the default 30. */
  durationMinutes?: number;
  ideaSince?: number;
  startedOn?: number;
  sentOn?: number;
  checkinOn?: number;
  lastChasedOn?: number;
  chases?: number;
  /** Present means archived, closed that many days ago. */
  closed?: { outcome: ItemOutcome; daysAgo: number };
  createdDaysAgo?: number;
}

const CLIENTS: {
  name: string;
  /** The ones you run rather than only work for — the rail bands them apart. */
  leading?: boolean;
  projects: string[];
  contacts: { name: string; project?: string; role?: string; email?: string }[];
}[] = [
  {
    name: "Eastmoor",
    leading: true,
    projects: ["Eastmoor Corporate", "Eastmoor Ember"],
    contacts: [
      {
        name: "Sanne de Vries",
        project: "Eastmoor Ember",
        role: "lead",
        email: "sanne.devries@eastmoor.example",
      },
      {
        name: "Joost Bakker",
        project: "Eastmoor Corporate",
        email: "j.bakker@corporate.eastmoor.example",
      },
      { name: "Wende Prins", role: "legal" },
    ],
  },
  {
    name: "Kestrel",
    projects: ["Kestrel Projects", "Kestrel Frontend"],
    contacts: [
      {
        name: "Bram Hendriks",
        project: "Kestrel Frontend",
        role: "dev",
        email: "bram@kestrel.example",
      },
      {
        name: "Marieke Jansen",
        project: "Kestrel Projects",
        role: "pm",
        email: "marieke.jansen@kestrel.example",
      },
      { name: "John Verhoeven", project: "Kestrel Projects" },
    ],
  },
  {
    name: "Meridian Health",
    leading: true,
    projects: ["Portal rebuild"],
    contacts: [
      {
        name: "Marco Ricci",
        project: "Portal rebuild",
        role: "lead",
        email: "marco.ricci@digital-services.meridianhealth.example",
      },
    ],
  },
  {
    name: "Studio Ravel",
    projects: ["Ravel Rebrand"],
    contacts: [{ name: "John Aalders", project: "Ravel Rebrand" }],
  },
  {
    name: "Northlight",
    projects: [],
    contacts: [{ name: "Ida Sørensen", email: "ida@northlight.example" }],
  },
];

const ITEMS: SeedItem[] = [
  // One deadline went past.
  {
    client: "Eastmoor",
    project: "Eastmoor Ember",
    contact: "Sanne de Vries",
    kind: "todo",
    title: "Send the Ember data-sharing agreement to Sanne",
    deadline: -3,
    createdDaysAgo: 9,
  },
  // Two more land today.
  {
    client: "Eastmoor",
    project: "Eastmoor Corporate",
    kind: "todo",
    title: "Ship the corporate site redirect map",
    deadline: 0,
    createdDaysAgo: 6,
  },
  {
    client: "Kestrel",
    project: "Kestrel Frontend",
    contact: "Bram Hendriks",
    kind: "todo",
    title: "Review Bram's component PR before standup",
    deadline: 0,
    createdDaysAgo: 2,
  },
  // Still in the future.
  {
    client: "Eastmoor",
    project: "Eastmoor Ember",
    kind: "todo",
    title: "Draft the Ember migration cut-over plan",
    deadline: 9,
    createdDaysAgo: 4,
  },
  {
    client: "Meridian Health",
    project: "Portal rebuild",
    kind: "todo",
    title: "Prepare the Q4 estimate for the portal",
    deadline: 5,
    deadlineTime: "14:00",
    durationMinutes: 120,
    createdDaysAgo: 3,
  },
  // A timed task today, to sit on the calendar grid beside the meetings.
  {
    client: "Studio Ravel",
    project: "Ravel Rebrand",
    kind: "todo",
    title: "Walk through the rebrand deck once more",
    deadline: 0,
    deadlineTime: "15:30",
    durationMinutes: 45,
    createdDaysAgo: 1,
  },
  // Someone to chase.
  {
    client: "Eastmoor",
    project: "Eastmoor Ember",
    contact: "Sanne de Vries",
    kind: "waiting",
    title: "Sanne on the staging approval",
    sentOn: -8,
    checkinOn: -1,
    lastChasedOn: -5,
    chases: 1,
    createdDaysAgo: 8,
  },
  {
    client: "Kestrel",
    project: "Kestrel Projects",
    kind: "waiting",
    title: "Kestrel legal on the processing addendum",
    sentOn: -12,
    checkinOn: 0,
    lastChasedOn: -4,
    chases: 2,
    createdDaysAgo: 12,
  },
  // Waiting, still inside the window.
  {
    client: "Eastmoor",
    contact: "Wende Prins",
    kind: "waiting",
    title: "Wende on the subprocessor list",
    sentOn: -2,
    checkinOn: 12,
    createdDaysAgo: 2,
  },
  {
    client: "Meridian Health",
    project: "Portal rebuild",
    contact: "Marco Ricci",
    kind: "waiting",
    title: "Marco on the content freeze date",
    sentOn: -1,
    checkinOn: 6,
    createdDaysAgo: 1,
  },
  {
    client: "Northlight",
    contact: "Ida Sørensen",
    kind: "waiting",
    title: "Ida on the retainer renewal",
    sentOn: -3,
    createdDaysAgo: 3,
  },
  // Ideas, of every age. The Kestrel one was once picked up and put down.
  {
    client: "Kestrel",
    project: "Kestrel Frontend",
    kind: "idea",
    title: "Retire the old icon set from the Kestrel repo",
    ideaSince: -81,
    startedOn: -6,
    createdDaysAgo: 81,
  },
  {
    client: "Eastmoor",
    kind: "idea",
    title: "Improve how Eastmoor hears from me — right now only when something breaks",
    ideaSince: -63,
    createdDaysAgo: 63,
  },
  {
    client: "Studio Ravel",
    project: "Ravel Rebrand",
    kind: "idea",
    title: "Ask Studio Ravel how the handover landed",
    ideaSince: -44,
    createdDaysAgo: 44,
  },
  {
    client: "Meridian Health",
    project: "Portal rebuild",
    kind: "idea",
    title: "Write up the deploy runbook for the portal",
    ideaSince: -30,
    createdDaysAgo: 30,
  },
  {
    client: "Eastmoor",
    contact: "Joost Bakker",
    kind: "idea",
    title: "Suggest a quarterly architecture review with Joost",
    ideaSince: -15,
    createdDaysAgo: 15,
  },
  {
    client: "Northlight",
    kind: "idea",
    title: "Pitch Northlight the monitoring add-on",
    ideaSince: -7,
    createdDaysAgo: 7,
  },
  // The archive: finished, answered, decided against.
  {
    client: "Eastmoor",
    project: "Eastmoor Corporate",
    kind: "todo",
    title: "Fix the cookie banner on the corporate site",
    deadline: -2,
    closed: { outcome: "done", daysAgo: 2 },
    createdDaysAgo: 8,
  },
  {
    client: "Kestrel",
    project: "Kestrel Projects",
    kind: "todo",
    title: "Migration dry-run signed off",
    deadline: -13,
    closed: { outcome: "done", daysAgo: 13 },
    createdDaysAgo: 20,
  },
  {
    client: "Northlight",
    kind: "todo",
    title: "Send the August invoice",
    deadline: -9,
    closed: { outcome: "done", daysAgo: 9 },
    createdDaysAgo: 14,
  },
  {
    client: "Studio Ravel",
    project: "Ravel Rebrand",
    contact: "John Aalders",
    kind: "waiting",
    title: "Ravel on the handover checklist",
    sentOn: -30,
    checkinOn: -23,
    closed: { outcome: "replied", daysAgo: 22 },
    createdDaysAgo: 30,
  },
  {
    client: "Kestrel",
    project: "Kestrel Frontend",
    contact: "Bram Hendriks",
    kind: "idea",
    title: "Try the token pipeline Bram keeps mentioning",
    ideaSince: -40,
    closed: { outcome: "dropped", daysAgo: 16 },
    createdDaysAgo: 40,
  },
];

export async function seed(db: SqlDriver, clock: Clock): Promise<void> {
  const now = today(clock);
  const day = (offset: number | undefined): Day | null =>
    offset === undefined ? null : addDays(now, offset);
  // A believable mid-morning instant on a given day.
  const at = (daysAgo: number): string =>
    new Date(dayStart(addDays(now, -daysAgo)).getTime() + 10 * 3600_000).toISOString();

  const clientIds = new Map<string, number>();
  const projectIds = new Map<string, number>();
  const contactIds = new Map<string, number>();

  for (const spec of CLIENTS) {
    const { lastInsertId: clientId } = await db.execute(
      "INSERT INTO clients (name, leading, created_at) VALUES (?, ?, ?)",
      [spec.name, spec.leading ? 1 : 0, at(90)],
    );
    clientIds.set(spec.name, clientId);
    for (const name of spec.projects) {
      const { lastInsertId } = await db.execute(
        "INSERT INTO projects (client_id, name, created_at) VALUES (?, ?, ?)",
        [clientId, name, at(90)],
      );
      projectIds.set(name, lastInsertId);
    }
    for (const person of spec.contacts) {
      const { lastInsertId } = await db.execute(
        "INSERT INTO contacts (client_id, project_id, name, role, email, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [
          clientId,
          person.project ? (projectIds.get(person.project) ?? null) : null,
          person.name,
          person.role ?? null,
          person.email ?? null,
          at(90),
        ],
      );
      contactIds.set(`${spec.name}:${person.name}`, lastInsertId);
    }
  }

  for (const item of ITEMS) {
    const created = at(item.createdDaysAgo ?? 7);
    await db.execute(
      `INSERT INTO items
         (client_id, project_id, contact_id, kind, title, deadline, deadline_time,
          duration_minutes, idea_since, started_on, sent_on, checkin_on,
          last_chased_on, chase_count, status, outcome, created_at, updated_at,
          closed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        clientIds.get(item.client),
        item.project ? (projectIds.get(item.project) ?? null) : null,
        item.contact ? (contactIds.get(`${item.client}:${item.contact}`) ?? null) : null,
        item.kind,
        item.title,
        day(item.deadline),
        item.deadlineTime ?? null,
        item.durationMinutes ?? null,
        day(item.ideaSince),
        day(item.startedOn),
        day(item.sentOn),
        day(item.checkinOn),
        day(item.lastChasedOn),
        item.chases ?? 0,
        item.closed ? "closed" : "open",
        item.closed?.outcome ?? null,
        created,
        item.closed ? at(item.closed.daysAgo) : created,
        item.closed ? at(item.closed.daysAgo) : null,
      ],
    );
  }

  await seedMeetings(db, clock);
  await seedBookings(db, clock);
  await seedPulls(db, clock, projectIds);
}

/**
 * Open pull requests of every kind and age, in repositories four projects
 * claim and one nobody does. The todos are not written here: the same
 * `ensureTodos` a real sync ends with makes them, so the demo shows what the
 * app would actually do — two already past their week, one landing today.
 */
async function seedPulls(
  db: SqlDriver,
  clock: Clock,
  projectIds: Map<string, number>,
): Promise<void> {
  const now = today(clock);
  const at = (daysAgo: number, hour = 10): string =>
    new Date(dayStart(addDays(now, -daysAgo)).getTime() + hour * 3600_000).toISOString();

  const REPOS: [repo: string, project: string][] = [
    ["acme/eastmoor-corporate", "Eastmoor Corporate"],
    ["acme/ember-portal", "Eastmoor Ember"],
    ["acme/ember-api", "Eastmoor Ember"],
    ["kestrel/frontend", "Kestrel Frontend"],
    ["meridian-health/portal", "Portal rebuild"],
  ];
  for (const [repo, project] of REPOS) {
    await db.execute("INSERT INTO project_repos (repo, project_id) VALUES (?, ?)", [
      repo,
      projectIds.get(project),
    ]);
  }

  const ME = "fabiantax87";
  const PULLS: {
    repo: string;
    number: number;
    title: string;
    author: string;
    role: "authored" | "assigned" | "review";
    openedDaysAgo: number;
    /** Days since anything happened on it; defaults to the day it opened. */
    quietDays?: number;
    draft?: boolean;
  }[] = [
    // Twelve days open, five past its week: arrives critical.
    {
      repo: "acme/eastmoor-corporate",
      number: 214,
      title: "Redirect map for the retired /donor pages",
      author: ME,
      role: "authored",
      openedDaysAgo: 12,
      quietDays: 8,
    },
    // Fresh review request — five days of room left.
    {
      repo: "acme/eastmoor-corporate",
      number: 221,
      title: "Cookie banner: remember the choice across subdomains",
      author: "joost-bakker",
      role: "review",
      openedDaysAgo: 2,
    },
    // Exactly a week old: due today.
    {
      repo: "acme/ember-portal",
      number: 482,
      title: "Fix date picker overflow on the allocation form",
      author: "sanne-dv",
      role: "assigned",
      openedDaysAgo: 7,
      quietDays: 3,
    },
    // A second repository on the same project.
    {
      repo: "acme/ember-api",
      number: 97,
      title: "Paginate /matches so the portal stops timing out",
      author: ME,
      role: "authored",
      openedDaysAgo: 3,
    },
    // Bram has been waiting nine days for a review: critical.
    {
      repo: "kestrel/frontend",
      number: 1038,
      title: "Replace the icon font with SVG sprites",
      author: "bram-h",
      role: "review",
      openedDaysAgo: 9,
    },
    // A draft of your own still counts — it is open, and it is yours.
    {
      repo: "kestrel/frontend",
      number: 1051,
      title: "Token pipeline: generate CSS variables from Figma",
      author: ME,
      role: "authored",
      openedDaysAgo: 1,
      draft: true,
    },
    {
      repo: "meridian-health/portal",
      number: 63,
      title: "Appointment list: empty and loading states",
      author: ME,
      role: "authored",
      openedDaysAgo: 4,
      quietDays: 1,
    },
    // No project claims this repository, so it gets no todo and no overview —
    // the project sheet offers it as a suggestion instead.
    {
      repo: "acme/internal-tools",
      number: 12,
      title: "Bump the deploy action to node 24",
      author: "dependabot[bot]",
      role: "review",
      openedDaysAgo: 5,
    },
  ];

  for (const p of PULLS) {
    await db.execute(
      `INSERT INTO github_pulls
         (key, repo, number, title, url, author, authored, assigned,
          review_requested, draft, opened_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `${p.repo}#${p.number}`,
        p.repo,
        p.number,
        p.title,
        `https://github.com/${p.repo}/pull/${p.number}`,
        p.author,
        p.role === "authored" ? 1 : 0,
        p.role === "assigned" ? 1 : 0,
        p.role === "review" ? 1 : 0,
        p.draft ? 1 : 0,
        at(p.openedDaysAgo, 9),
        at(p.quietDays ?? p.openedDaysAgo, 16),
      ],
    );
  }
  await githubPulls.ensureTodos(db, clock);

  // One that already merged: its todo closed itself and sits in the archive.
  const merged = {
    repo: "acme/ember-portal",
    number: 476,
    title: "Allocation form: validate the donor id as you type",
  };
  await db.execute(
    `INSERT INTO items
       (client_id, project_id, kind, title, notes, deadline, pull_key, status,
        outcome, created_at, updated_at, closed_at)
     SELECT client_id, id, 'todo', ?, ?, ?, ?, 'closed', 'done', ?, ?, ?
       FROM projects WHERE id = ?`,
    [
      `Get PR #${merged.number} merged: ${merged.title}`,
      `https://github.com/${merged.repo}/pull/${merged.number}\nYour pull request in ${merged.repo}.`,
      addDays(now, 1),
      `${merged.repo}#${merged.number}`,
      at(6),
      at(1, 15),
      at(1, 15),
      projectIds.get("Eastmoor Ember"),
    ],
  );
}

/**
 * A believable week of Productive bookings: mostly one client, a split day,
 * and a day that runs over once the meetings are added on top.
 */
async function seedBookings(db: SqlDriver, clock: Clock): Promise<void> {
  const now = today(clock);
  const BOOKINGS: {
    project: string;
    client: string;
    from: number;
    to: number;
    hours: number;
    note?: string;
  }[] = [
    // Today: 6h plus 2h15 of meetings and a 45 min task — over by an hour.
    {
      project: "Corporate",
      client: "Eastmoor",
      from: 0,
      to: 0,
      hours: 6,
      note: "Redirect map and cut-over prep for the corporate site.",
    },
    // Tomorrow splits between two clients.
    { project: "Corporate", client: "Eastmoor", from: 1, to: 1, hours: 4 },
    { project: "Frontend", client: "Kestrel", from: 1, to: 1, hours: 2 },
    // A multi-day booking, so the same row shows on several days.
    { project: "Frontend", client: "Kestrel", from: 2, to: 3, hours: 6 },
    // Next week, and a stretch of last week for the month view.
    { project: "Portal rebuild", client: "Meridian Health", from: 7, to: 9, hours: 6 },
    { project: "Corporate", client: "Eastmoor", from: -7, to: -3, hours: 6 },
  ];
  let nextId = 1;
  for (const b of BOOKINGS) {
    await db.execute(
      `INSERT INTO productive_bookings
         (id, project, client, budget, start_day, end_day, minutes_per_day, note, url, draft, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        `seed-${nextId++}`,
        b.project,
        b.client,
        b.project,
        addDays(now, b.from),
        addDays(now, b.to),
        b.hours * 60,
        b.note ?? null,
        "https://app.productive.io/",
        nowInstant(clock),
      ],
    );
  }
}

/**
 * A believable week of Google Calendar traffic for the localhost build: the
 * cache table is filled directly, so the calendar screen has something to
 * show without an account or a network.
 */
async function seedMeetings(db: SqlDriver, clock: Clock): Promise<void> {
  const now = today(clock);
  const calendarId = "you@example.com";
  await db.execute("INSERT INTO google_calendars (id, summary) VALUES (?, ?)", [
    calendarId,
    "you@example.com",
  ]);

  const at = (offset: number, hour: number, minute = 0): string =>
    new Date(dayStart(addDays(now, offset)).getTime() + (hour * 60 + minute) * 60_000)
      .toISOString();

  interface SeedMeeting {
    title: string;
    dayOffset: number;
    from?: [number, number];
    to?: [number, number];
    /** Present means an all-day event lasting this many days. */
    allDays?: number;
    location?: string;
    meet?: boolean;
    attendees?: string[];
    description?: string;
  }

  const MEETINGS: SeedMeeting[] = [
    // Today: three meetings, the first at ten.
    { title: "Kestrel standup", dayOffset: 0, from: [10, 0], to: [10, 30], meet: true },
    {
      title: "Eastmoor Ember steering",
      dayOffset: 0,
      from: [11, 0],
      to: [12, 0],
      location: "Leiden 2.14",
      attendees: ["Sanne de Vries", "Wende Prins"],
      description: "Quarterly steering — agenda:\nhttps://docs.example.com/ember-steering",
    },
    { title: "Northlight design-system check-in", dayOffset: 0, from: [14, 0], to: [14, 45], meet: true },
    // Tomorrow holds the overlap, to exercise the side-by-side lanes.
    { title: "Weekly planning", dayOffset: 1, from: [9, 0], to: [9, 30] },
    { title: "Kestrel standup", dayOffset: 1, from: [10, 0], to: [10, 30], meet: true },
    { title: "Marieke · roadmap", dayOffset: 1, from: [10, 15], to: [11, 0], meet: true, attendees: ["Marieke Jansen"] },
    // The rest of the week.
    {
      title: "Meridian portal workshop",
      dayOffset: 2,
      from: [9, 0],
      to: [11, 0],
      location: "Utrecht HQ",
      attendees: ["Marco Ricci"],
    },
    { title: "Kestrel frontend review", dayOffset: 2, from: [14, 0], to: [15, 30], meet: true, attendees: ["Bram Hendriks"] },
    { title: "Wende · DPA call", dayOffset: 3, from: [14, 0], to: [14, 45], meet: true, attendees: ["Wende Prins"] },
    { title: "Ravel handover retro", dayOffset: 4, from: [11, 0], to: [12, 0], meet: true },
    { title: "Design offsite", dayOffset: 3, allDays: 1 },
    // Some history and some future, for the month view.
    { title: "Kestrel standup", dayOffset: -3, from: [10, 0], to: [10, 30], meet: true },
    { title: "Meridian sync", dayOffset: -6, from: [11, 0], to: [11, 30], meet: true },
    { title: "Eastmoor lunch", dayOffset: 9, from: [13, 0], to: [14, 0], location: "Leiden" },
    { title: "Kestrel quarterly", dayOffset: 15, from: [10, 0], to: [12, 0], location: "Nijmegen" },
  ];

  let nextId = 1;
  for (const meeting of MEETINGS) {
    const allDay = meeting.allDays !== undefined;
    await db.execute(
      `INSERT INTO google_events
         (id, calendar_id, title, start_at, end_at, start_day, end_day,
          location, description, attendees, meet_url, html_link, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`,
      [
        `seed-${nextId++}`,
        calendarId,
        meeting.title,
        allDay ? null : at(meeting.dayOffset, ...(meeting.from as [number, number])),
        allDay ? null : at(meeting.dayOffset, ...(meeting.to as [number, number])),
        allDay ? addDays(now, meeting.dayOffset) : null,
        allDay ? addDays(now, meeting.dayOffset + (meeting.allDays as number)) : null,
        meeting.location ?? null,
        meeting.description ?? null,
        JSON.stringify(
          (meeting.attendees ?? []).map((name) => ({
            name,
            email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`,
            self: false,
            response: "accepted",
          })),
        ),
        meeting.meet ? "https://meet.google.com/seed-demo" : null,
        "https://calendar.google.com/calendar/u/0/r",
        at(0, 8),
      ],
    );
  }
}
