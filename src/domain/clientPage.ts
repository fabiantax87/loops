import type { Clock } from "../lib/clock";
import { type Day, daysBetween, instantToDay, today } from "../lib/time";
import {
  contactById,
  contactsOf,
  isDated,
  isLate,
  projectById,
  projectsOf,
  type Snapshot,
} from "./snapshot";
import { chaseDue, noteDay, type TimeFact, type Tone, niceDay } from "./today";
import type { Contact, Item, Project, Pull } from "./types";
import { countOf, spell } from "./words";

export interface ProjectLine {
  project: Project;
  open: number;
  /** Red if anything in it is late, amber if someone there needs chasing. */
  tone: Tone;
}

export interface ClientItemRow {
  item: Item;
  /** Context without the client's own name — the page already says it. */
  where: string;
  fact: TimeFact | null;
  /** Past its deadline (a todo, or an idea given a date): the critical card. */
  critical: boolean;
  chaseDue: boolean;
}

export interface PullRow {
  pull: Pull;
  /** "acme/ember-portal #482 · Sanne asked for your review" */
  where: string;
  /** How long it has been open. Red only when its todo has gone past. */
  fact: TimeFact;
}

/** One project's open pull requests, oldest first. */
export interface PullGroup {
  project: Project;
  /** The project's name without the client's — the page already says it. */
  name: string;
  rows: PullRow[];
}

export interface ClientPageModel {
  name: string;
  projects: ProjectLine[];
  contacts: Contact[];
  todos: ClientItemRow[];
  waiting: ClientItemRow[];
  ideas: ClientItemRow[];
  /** Open pull requests, per project. Projects with none are left out. */
  pulls: PullGroup[];
}

/**
 * The one fact about time an open item carries on a list of everything —
 * the client page and the board both read it here, so they cannot disagree.
 * Red is an item past its deadline; amber is a check-in that has arrived. An
 * idea given a date reads exactly as a todo with that date does; without one
 * it says when it was noted.
 */
export function itemFact(item: Item, now: Day, chaseDue: boolean): TimeFact | null {
  if (item.kind === "todo" || isDated(item)) {
    if (item.deadline === null) return { text: "picked up", tone: "grey" };
    if (item.deadline < now) {
      return { text: `${countOf(daysBetween(item.deadline, now), "day")} past`, tone: "red" };
    }
    return item.deadline === now
      ? { text: "today", tone: "grey" }
      : { text: niceDay(item.deadline), tone: "grey" };
  }
  if (item.kind === "waiting") {
    if (chaseDue) return { text: "check-in passed", tone: "amber" };
    if (!item.checkinOn) return { text: "no check-in", tone: "grey" };
    return {
      text:
        item.checkinOn === now
          ? `check in today${item.checkinTime ? ` · ${item.checkinTime}` : ""}`
          : `check in ${niceDay(item.checkinOn)}`,
      tone: "grey",
    };
  }
  return item.ideaSince ? { text: `noted ${noteDay(item.ideaSince)}`, tone: "grey" } : null;
}

export function buildClientPage(
  snapshot: Snapshot,
  clock: Clock,
  clientId: number,
): ClientPageModel {
  const now = today(clock);
  const client = snapshot.clients.find((c) => c.id === clientId);
  const open = snapshot.items.filter(
    (i) => i.clientId === clientId && i.status === "open",
  );
  const chases = new Set(chaseDue(snapshot, clock).map((r) => r.item.id));

  const late = open.filter((i) => isLate(i, now));

  const projects: ProjectLine[] = projectsOf(snapshot, clientId).map((project) => {
    const inProject = open.filter((i) => i.projectId === project.id);
    const tone: Tone = inProject.some((i) => isLate(i, now))
      ? "red"
      : inProject.some((i) => chases.has(i.id))
        ? "amber"
        : "grey";
    return { project, open: inProject.length, tone };
  });

  const row = (item: Item): ClientItemRow => {
    const critical = isLate(item, now);
    const due = chases.has(item.id);
    const fact = itemFact(item, now, due);
    const notes: string[] = [];
    if (item.kind === "waiting") {
      const asked = item.sentOn ? `asked ${noteDay(item.sentOn)}` : null;
      if (asked) notes.push(asked);
      if (item.chaseCount === 1) notes.push("chased once");
      if (item.chaseCount >= 2) notes.push(`chased ${spell(item.chaseCount)} times`);
    }
    // The page already says whose these are, so the project sheds the client's
    // name too: "Eastmoor Ember" reads as "Ember" here.
    const project = projectById(snapshot, item.projectId);
    return {
      item,
      where: [
        project ? shortProjectName(project, snapshot) : null,
        contactById(snapshot, item.contactId)?.name,
        ...notes,
      ]
        .filter(Boolean)
        .join(" · "),
      fact,
      critical,
      chaseDue: due,
    };
  };

  const todos = open
    .filter((i) => i.kind === "todo")
    .map(row)
    .sort(
      (a, b) =>
        Number(b.critical) - Number(a.critical) ||
        (a.item.deadline ?? "").localeCompare(b.item.deadline ?? ""),
    );
  const waiting = open
    .filter((i) => i.kind === "waiting")
    .map(row)
    .sort((a, b) => Number(b.chaseDue) - Number(a.chaseDue));
  // A late idea is as hard to miss here as a late todo is on its tab.
  const ideas = open
    .filter((i) => i.kind === "idea")
    .map(row)
    .sort(
      (a, b) =>
        Number(b.critical) - Number(a.critical) ||
        (a.item.ideaSince ?? a.item.createdAt).localeCompare(
          b.item.ideaSince ?? b.item.createdAt,
        ),
    );

  // A pull request's row goes red exactly when the todo it made has: red still
  // means a deadline went past, and nothing else.
  const lateKeys = new Set(late.map((i) => i.pullKey).filter(Boolean));
  const pulls: PullGroup[] = projectsOf(snapshot, clientId)
    .map((project) => {
      const repos = new Set(
        snapshot.repos.filter((r) => r.projectId === project.id).map((r) => r.repo.toLowerCase()),
      );
      const rows = snapshot.pulls
        .filter((p) => repos.has(p.repo.toLowerCase()))
        .sort((a, b) => a.openedAt.localeCompare(b.openedAt))
        .map((pull): PullRow => {
          const days = daysBetween(instantToDay(pull.openedAt), now);
          return {
            pull,
            where: [`${pull.repo} #${pull.number}`, pullRole(pull), pull.draft ? "draft" : null]
              .filter(Boolean)
              .join(" · "),
            fact: {
              text: days <= 0 ? "opened today" : `open ${countOf(days, "day")}`,
              tone: lateKeys.has(pull.key) ? "red" : "grey",
            },
          };
        });
      return { project, name: shortProjectName(project, snapshot), rows };
    })
    .filter((group) => group.rows.length > 0);

  return {
    name: client?.name ?? "—",
    projects,
    contacts: contactsOf(snapshot, clientId),
    todos,
    waiting,
    ideas,
    pulls,
  };
}

/** Whose move a pull request is, in the fewest words. */
function pullRole(pull: Pull): string {
  if (pull.reviewRequested) return `${pull.author ?? "someone"} asked for your review`;
  if (pull.authored) return "yours";
  return "assigned to you";
}

/** "Eastmoor Corporate" reads as "Corporate" on Eastmoor's own page. */
function shortProjectName(project: Project, snapshot: Snapshot): string {
  const client = snapshot.clients.find((c) => c.id === project.clientId);
  if (!client) return project.name;
  const stripped = project.name.replace(new RegExp(`^${client.name}\\s+`, "i"), "");
  return stripped || project.name;
}

export { shortProjectName };
