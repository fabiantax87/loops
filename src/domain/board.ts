import type { Clock } from "../lib/clock";
import { today } from "../lib/time";
import { itemFact, shortProjectName } from "./clientPage";
import {
  clientById,
  contactById,
  isLate,
  openItems,
  projectById,
  type Snapshot,
} from "./snapshot";
import { chaseDue, type TimeFact } from "./today";
import type { Item, ItemKind, ItemOutcome } from "./types";

/**
 * The board: every open item, whatever its date, in one column per kind. An
 * item has no status of its own, so its kind stands in for one — an idea is
 * the backlog, a todo is my move, a waiting-on is theirs.
 */

/** Somewhere a card can be dropped: one of the three columns, or the bin. */
export type BoardLane = ItemKind | "done";

export interface BoardCard {
  item: Item;
  /** "Eastmoor · Ember · Sanne de Vries"; the client goes when it is filtered on. */
  where: string;
  fact: TimeFact | null;
  /** Past its deadline — a todo, or an idea given a date. The only red card. */
  critical: boolean;
  chaseDue: boolean;
}

export interface BoardColumn {
  kind: ItemKind;
  label: string;
  cards: BoardCard[];
}

export interface BoardModel {
  columns: BoardColumn[];
  total: number;
}

const COLUMNS: { kind: ItemKind; label: string }[] = [
  { kind: "idea", label: "Ideas" },
  { kind: "todo", label: "Todos" },
  { kind: "waiting", label: "Waiting on them" },
];

/** Columns keep the client page's order, so a card sits where its row would. */
function inOrder(kind: ItemKind, cards: BoardCard[]): BoardCard[] {
  if (kind === "todo") {
    return cards.sort(
      (a, b) =>
        Number(b.critical) - Number(a.critical) ||
        (a.item.deadline ?? "").localeCompare(b.item.deadline ?? "") ||
        a.item.createdAt.localeCompare(b.item.createdAt),
    );
  }
  if (kind === "waiting") {
    // No check-in sorts last: U+FFFF is past any real day.
    return cards.sort(
      (a, b) =>
        Number(b.chaseDue) - Number(a.chaseDue) ||
        (a.item.checkinOn ?? "\uffff").localeCompare(b.item.checkinOn ?? "\uffff") ||
        a.item.createdAt.localeCompare(b.item.createdAt),
    );
  }
  return cards.sort(
    (a, b) =>
      Number(b.critical) - Number(a.critical) ||
      (a.item.ideaSince ?? a.item.createdAt).localeCompare(b.item.ideaSince ?? b.item.createdAt),
  );
}

export function buildBoard(
  snapshot: Snapshot,
  clock: Clock,
  clientId: number | null,
): BoardModel {
  const now = today(clock);
  const chases = new Set(chaseDue(snapshot, clock).map((r) => r.item.id));
  const open = openItems(snapshot).filter(
    (i) => clientId === null || i.clientId === clientId,
  );

  // A card is narrow, and a project tends to carry its client's name already:
  // "Kestrel · Kestrel Frontend" reads as "Kestrel · Frontend" here.
  const where = (item: Item): string => {
    const project = projectById(snapshot, item.projectId);
    return [
      clientId === null ? (clientById(snapshot, item.clientId)?.name ?? "—") : null,
      project ? shortProjectName(project, snapshot) : null,
      contactById(snapshot, item.contactId)?.name,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const card = (item: Item): BoardCard => {
    const due = chases.has(item.id);
    return {
      item,
      where: where(item),
      fact: itemFact(item, now, due),
      critical: isLate(item, now),
      chaseDue: due,
    };
  };

  return {
    columns: COLUMNS.map(({ kind, label }) => ({
      kind,
      label,
      cards: inOrder(kind, open.filter((i) => i.kind === kind).map(card)),
    })),
    total: open.length,
  };
}

/**
 * What dropping a card on a lane writes. Two moves cannot be made without a
 * day: a waiting-on only becomes a todo with a deadline, and handing something
 * over offers a check-in.
 */
export type BoardMove =
  | { write: "promote" | "demote"; asks: null }
  | { write: "myMove"; asks: "deadline" }
  | { write: "theirMove"; asks: "checkin" }
  | { write: "close"; outcome: ItemOutcome; asks: null };

/** Null when the drop changes nothing — a card let go over its own column. */
export function boardMove(item: Item, to: BoardLane): BoardMove | null {
  if (to === item.kind) return null;
  switch (to) {
    case "done":
      // A waiting-on isn't done by me; what ends it is their answer.
      return { write: "close", outcome: item.kind === "waiting" ? "replied" : "done", asks: null };
    case "idea":
      return { write: "demote", asks: null };
    case "todo":
      return item.kind === "idea"
        ? { write: "promote", asks: null }
        : { write: "myMove", asks: "deadline" };
    case "waiting":
      return { write: "theirMove", asks: "checkin" };
  }
}
