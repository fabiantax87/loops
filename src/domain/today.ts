import type { Clock } from "../lib/clock";
import { type Day, dayStart, daysBetween, localTime, today } from "../lib/time";
import { attribution, isDueToday, isLate, openItems, type Snapshot } from "./snapshot";
import type { Item } from "./types";
import { countOf, spell } from "./words";

/**
 * Red is reserved. Only an item past its deadline (a todo, or an idea given
 * a date) is red; a waiting-on whose
 * check-in has arrived is amber; everything informational is grey. Deciding it
 * here rather than in each row is what keeps that promise honest.
 */
export type Tone = "red" | "amber" | "green" | "muted" | "grey";

export interface TimeFact {
  text: string;
  tone: Tone;
}

export interface TodoRow {
  item: Item;
  where: string;
  /** Days past its deadline; 0 means today or undated. */
  lateBy: number;
  /** Picked up from an idea and not yet given a date. */
  promoted: boolean;
  fact: TimeFact;
}

export interface ChaseRow {
  item: Item;
  where: string;
  fact: TimeFact;
}

export interface IdeaRow {
  item: Item;
  where: string;
  /** Once picked up and put back down — it goes first, and says so. */
  wasInProgress: boolean;
}

export interface TodayModel {
  /** "Friday 4 September" */
  date: string;
  critical: TodoRow[];
  dueToday: TodoRow[];
  chase: ChaseRow[];
  /** The day's chosen ideas — only ever set when they were chosen today. */
  ideas: IdeaRow[];
  /** Which shape the day takes. */
  mode: "welcome" | "work" | "ideas" | "quiet";
}

export function formatBriefingDate(clock: Clock): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(clock.now());
}

/** "Fri 5 Sep" — the way a day reads on a row or a chip. */
export function niceDay(day: Day): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(dayStart(day));
}

/** "Monday", for a day within the last week; the full date beyond that. */
function recentDayName(day: Day, now: Day): string {
  if (daysBetween(day, now) <= 6) {
    return new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(dayStart(day));
  }
  return niceDay(day);
}

/** "26 August" — how a past day reads inside a sentence. */
export function noteDay(day: Day): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(
    dayStart(day),
  );
}

function todoRow(snapshot: Snapshot, item: Item, now: Day): TodoRow {
  const promoted = item.kind === "todo" && item.deadline === null;
  const lateBy = item.deadline ? Math.max(0, daysBetween(item.deadline, now)) : 0;
  const where = promoted && item.ideaSince
    ? `${attribution(snapshot, item)} · was an idea since ${noteDay(item.ideaSince)}`
    : attribution(snapshot, item);
  const fact: TimeFact =
    lateBy > 0
      ? {
          text: `due ${recentDayName(item.deadline as Day, now)} · ${countOf(lateBy, "day")} ago`,
          tone: "red",
        }
      : {
          text: item.deadlineTime ? `today · ${item.deadlineTime}` : "today",
          tone: "grey",
        };
  return { item, where, lateBy, promoted, fact };
}

/**
 * Items whose deadline has passed — critical, pinned, and the only red. An
 * idea given a date counts exactly as a todo with that date does.
 */
export function criticalTodos(snapshot: Snapshot, clock: Clock): TodoRow[] {
  const now = today(clock);
  return openItems(snapshot)
    .filter((i) => isLate(i, now))
    .map((i) => todoRow(snapshot, i, now))
    .sort((a, b) => b.lateBy - a.lateBy || a.item.createdAt.localeCompare(b.item.createdAt));
}

/**
 * Today's work: todos due today and ideas dated today, plus anything picked
 * up from an idea — a promoted todo has no date to miss, so it simply sits
 * with the day.
 */
export function dueTodayTodos(snapshot: Snapshot, clock: Clock): TodoRow[] {
  const now = today(clock);
  return openItems(snapshot)
    .filter((i) => isDueToday(i, now))
    .map((i) => todoRow(snapshot, i, now))
    .sort(
      (a, b) =>
        Number(b.promoted) - Number(a.promoted) ||
        a.item.createdAt.localeCompare(b.item.createdAt),
    );
}

/**
 * Dated items whose moment today has arrived: a deadline with a time on it,
 * at or past that time. These are what a "Due at…" reminder speaks for.
 */
export function dueAtMoment(snapshot: Snapshot, clock: Clock): Item[] {
  const now = today(clock);
  const clockTime = localTime(clock);
  return openItems(snapshot).filter(
    (i) =>
      isDueToday(i, now) &&
      i.deadline === now &&
      i.deadlineTime !== null &&
      i.deadlineTime <= clockTime,
  );
}

function chaseFact(item: Item, now: Day): TimeFact {
  const day = item.checkinOn as Day;
  return day === now
    ? {
        text: item.checkinTime ? `check-in today · ${item.checkinTime}` : "check-in today",
        tone: "amber",
      }
    : { text: `check-in was ${recentDayName(day, now)}`, tone: "amber" };
}

/**
 * Waiting-ons whose check-in moment has arrived with nothing recorded since.
 * A check-in with a time on today's date isn't due until that time — "at
 * 15:00" should not read as passed over breakfast.
 */
export function chaseDue(snapshot: Snapshot, clock: Clock): ChaseRow[] {
  const now = today(clock);
  const clockTime = localTime(clock);
  return openItems(snapshot)
    .filter(
      (i) =>
        i.kind === "waiting" &&
        i.checkinOn !== null &&
        (i.checkinOn < now ||
          (i.checkinOn === now && (i.checkinTime === null || i.checkinTime <= clockTime))),
    )
    .map((item) => {
      const asked = item.lastChasedOn ?? item.sentOn;
      const notes: string[] = [];
      if (asked) {
        notes.push(item.lastChasedOn ? `chased on ${noteDay(asked)}` : `asked ${noteDay(asked)}`);
      }
      if (item.chaseCount >= 2) notes.push(`chased ${spell(item.chaseCount)} times`);
      return {
        item,
        where: [attribution(snapshot, item), ...notes].join(" · "),
        fact: chaseFact(item, now),
      };
    })
    .sort((a, b) => (a.item.checkinOn as Day).localeCompare(b.item.checkinOn as Day));
}

function ideaRow(snapshot: Snapshot, item: Item): IdeaRow {
  const noted = item.ideaSince ? ` · noted ${noteDay(item.ideaSince)}` : "";
  const started = item.startedOn ? ` · you started this on ${noteDay(item.startedOn)}` : "";
  return {
    item,
    where: `${attribution(snapshot, item)}${noted}${started}`,
    wasInProgress: item.startedOn !== null,
  };
}

/** The ideas the day chose this morning, in the order it chose them. */
export function ideasOfToday(snapshot: Snapshot, clock: Clock): IdeaRow[] {
  const chosen = snapshot.ideasOfDay;
  if (!chosen || chosen.day !== today(clock)) return [];
  return chosen.ids
    .map((id) => snapshot.items.find((i) => i.id === id))
    .filter((i): i is Item => i !== undefined && i.status === "open" && i.kind === "idea")
    .map((i) => ideaRow(snapshot, i));
}

export function buildToday(snapshot: Snapshot, clock: Clock): TodayModel {
  const critical = criticalTodos(snapshot, clock);
  const dueToday = dueTodayTodos(snapshot, clock);
  const chase = chaseDue(snapshot, clock);
  const ideas = ideasOfToday(snapshot, clock);

  const hasWork = critical.length + dueToday.length + chase.length > 0;
  const mode: TodayModel["mode"] =
    snapshot.clients.length === 0
      ? "welcome"
      : hasWork
        ? "work"
        : ideas.length > 0
          ? "ideas"
          : "quiet";

  return {
    date: formatBriefingDate(clock),
    critical,
    dueToday,
    chase,
    ideas,
    mode,
  };
}
