import { useEffect, useRef, useState } from "react";
import { items } from "../../db/repo";
import {
  boardMove,
  buildBoard,
  type BoardCard,
  type BoardLane,
  type BoardMove,
} from "../../domain/board";
import { useClock } from "../../lib/ClockContext";
import type { Client } from "../../domain/types";
import { useSnapshot, useStore } from "../../state/store";
import { useEscape } from "../calendar/MeetingDetail";
import { ItemDetail } from "../ItemDetail";
import { Fact } from "../primitives";
import { DayField } from "../rows";
import { Sheet } from "../Sheet";
import { useCardDrag } from "./useCardDrag";

/**
 * Everything open, whatever its date: a column per kind, a card per item, and
 * a done lane that keeps nothing — it is the way to the archive. Cards are
 * read here and carried between lanes; their verbs live in the sheet a click
 * opens.
 */
export function BoardScreen() {
  const snapshot = useSnapshot();
  const clock = useClock();
  const { act } = useStore();
  const [clientId, setClientId] = useState<number | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [asking, setAsking] = useState<{ card: BoardCard; move: BoardMove } | null>(null);
  const model = buildBoard(snapshot, clock, clientId);

  const { drag, begin } = useCardDrag({
    onOpen: (card) => setOpenId(card.item.id),
    onDrop: async (card, lane) => {
      const move = boardMove(card.item, lane);
      if (!move) return;
      // A move that needs a day asks for it first; nothing is written yet.
      if (move.asks) {
        setAsking({ card, move });
        return;
      }
      const id = card.item.id;
      await act((db, c) =>
        move.write === "close"
          ? items.close(db, c, id, move.outcome as "done" | "replied")
          : move.write === "promote"
            ? items.promote(db, c, id)
            : items.demote(db, c, id),
      );
    },
  });

  const clients = snapshot.clients.filter((c) => c.archivedAt === null);
  // The open card is looked up fresh, so an edit shows and a card that has
  // left the board takes its sheet with it.
  const open =
    openId === null
      ? undefined
      : model.columns.flatMap((c) => c.cards).find((c) => c.item.id === openId);

  /** A lane lights up only when letting go there would change something. */
  const lit = (lane: BoardLane) =>
    drag !== null && drag.lifted && drag.over === lane && boardMove(drag.card.item, lane) !== null;
  const carried = drag !== null && (drag.lifted || drag.pending) ? drag.card.item.id : null;

  return (
    <div className="flex w-max flex-col gap-9 pt-14 pb-16">
      <header className="sticky left-0 flex w-fit flex-col gap-3.5">
        <span className="label text-faint">Board</span>
        {clients.length > 1 && (
          <ClientFilter clients={clients} chosen={clientId} onChoose={setClientId} />
        )}
      </header>

      {model.total === 0 ? (
        <p className="m-0 text-[15px] leading-relaxed text-sleeping">
          Nothing open. Todos, waiting-ons and ideas line up here.
        </p>
      ) : (
        // Columns keep their width whatever the window does; when they no
        // longer fit, the page scrolls sideways rather than squeezing cards.
        <div className="flex min-h-[460px] w-max items-stretch gap-3">
          {model.columns.map((column) => (
            <section
              key={column.kind}
              data-board-lane={column.kind}
              className={`flex w-[280px] flex-none flex-col gap-3 rounded-xl border p-2.5 transition-colors ${
                lit(column.kind) ? "border-outline-hover bg-rail" : "border-transparent"
              }`}
            >
              <div className="flex items-baseline gap-2 px-1">
                <span className="label text-muted">{column.label}</span>
                {column.cards.length > 0 && (
                  <span className="fact text-[11px] text-faint">{column.cards.length}</span>
                )}
              </div>
              <div className="flex flex-col gap-2">
                {column.cards.map((card) => (
                  <Card
                    key={card.item.id}
                    card={card}
                    dim={carried === card.item.id}
                    onPointerDown={(event) => begin(event, card)}
                    onOpen={() => setOpenId(card.item.id)}
                  />
                ))}
              </div>
            </section>
          ))}

          <section
            data-board-lane="done"
            // Pinned while the columns scroll either way, so the bin is never
            // a page away — hence a background of its own.
            className="sticky top-6 right-0 z-10 flex h-[calc(100vh-150px)] min-h-[300px] w-[136px] flex-none flex-col gap-3 self-start bg-panel py-2.5 pl-3"
          >
            <span className="label px-1 text-muted">Done</span>
            <div
              className={`flex-1 rounded-[10px] border border-dashed transition-colors ${
                lit("done") ? "border-outline-hover bg-hover" : "border-outline"
              }`}
            />
          </section>
        </div>
      )}

      {drag?.lifted && !drag.pending && (
        <div
          className="pointer-events-none fixed z-40 rotate-[1.5deg] shadow-[0_18px_45px_rgba(0,0,0,.6)]"
          style={{ left: drag.left, top: drag.top, width: drag.width }}
        >
          <Card card={drag.card} />
        </div>
      )}

      {open && (
        <ItemDetail
          item={open.item}
          where={open.where}
          fact={open.fact}
          onClose={() => setOpenId(null)}
        />
      )}

      {asking && (
        <DropPrompt
          title={asking.card.item.title}
          asks={asking.move.asks as "deadline" | "checkin"}
          onClose={() => setAsking(null)}
          onPick={(day, time) => {
            const { card, move } = asking;
            setAsking(null);
            void act((db, c) =>
              move.write === "myMove"
                ? items.myMove(db, c, card.item.id, day as string, time)
                : items.theirMove(db, c, card.item.id, day, time),
            );
          }}
        />
      )}
    </div>
  );
}

/**
 * The board's one filter, behind a word. The button names the client it is
 * narrowed to, so a filtered board never passes for the whole of it.
 */
function ClientFilter({
  clients,
  chosen,
  onChoose,
}: {
  clients: Client[];
  chosen: number | null;
  onChoose: (clientId: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const current = clients.find((c) => c.id === chosen);
  const choices: { id: number | null; name: string }[] = [
    { id: null, name: "All clients" },
    ...clients.map((c) => ({ id: c.id, name: c.name })),
  ];

  return (
    <div ref={holder} className="relative w-fit">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`rounded-[7px] border px-[13px] py-1.5 text-[13px] transition-colors hover:border-outline-hover hover:text-text ${
          open ? "border-outline-hover text-text" : "border-outline text-soft"
        }`}
      >
        {current ? `Filter · ${current.name}` : "Filter"}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full left-0 z-30 mt-1 w-56 rounded-[10px] border border-frame bg-chrome py-1.5 shadow-[0_18px_50px_rgba(0,0,0,.65)]"
        >
          {choices.map((choice, index) => (
            <button
              key={choice.id ?? "all"}
              type="button"
              role="menuitemradio"
              aria-checked={choice.id === chosen}
              onClick={() => {
                setOpen(false);
                onChoose(choice.id);
              }}
              className={`block w-full truncate px-3.5 py-2 text-left text-sm transition-colors hover:bg-hover hover:text-text ${
                choice.id === chosen ? "text-text" : "text-soft"
              } ${index === 1 ? "mt-1.5 border-t border-hairline pt-3" : ""}`}
            >
              {choice.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** One item on the board: what it is, whose it is, and one fact about time. */
function Card({
  card,
  dim,
  onPointerDown,
  onOpen,
}: {
  card: BoardCard;
  dim?: boolean;
  onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
  onOpen?: () => void;
}) {
  const { item, where, fact, critical } = card;
  return (
    <div
      role="button"
      tabIndex={onOpen ? 0 : -1}
      onPointerDown={onPointerDown}
      onKeyDown={(event) => {
        if (onOpen && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onOpen();
        }
      }}
      className={`flex touch-none flex-col gap-1.5 rounded-[10px] border px-3.5 py-3 outline-none transition-opacity focus-visible:border-outline-hover ${
        critical
          ? "border-[#40251f] bg-[#1a1210]"
          : "border-frame bg-chrome hover:border-outline"
      } ${dim ? "opacity-30" : ""}`}
    >
      <span
        className={`text-[15px] leading-[1.4] break-words ${
          critical ? "text-[#f0d9d3]" : "text-text"
        }`}
      >
        {item.title}
      </span>
      {where && (
        <span className={`fact truncate text-[11px] ${critical ? "text-[#a8837a]" : "text-faint"}`}>
          {where}
        </span>
      )}
      {fact && (
        <span className="text-[11px] leading-none">
          <Fact tone={fact.tone}>{fact.text}</Fact>
        </span>
      )}
    </div>
  );
}

/**
 * The day a drop needs before it can be written: a deadline for a waiting-on
 * that became a todo, or the check-in for something just handed over. Closing
 * the sheet leaves the card where it was.
 */
function DropPrompt({
  title,
  asks,
  onPick,
  onClose,
}: {
  title: string;
  asks: "deadline" | "checkin";
  onPick: (day: string | null, time: string | null) => void;
  onClose: () => void;
}) {
  useEscape(onClose);
  return (
    <Sheet onClose={onClose} backdrop="pt-[22vh]" className="flex w-[440px] flex-col gap-4 p-6">
      <span className="label pr-7 text-faint">
        {asks === "deadline" ? "Deadline · required" : "Check in when?"}
      </span>
      <span className="text-[17px] leading-[1.4] text-text">{title}</span>
      <div className="flex items-center gap-4">
        <DayField autoFocus onPick={onPick} />
        {asks === "checkin" && (
          <button
            type="button"
            onClick={() => onPick(null, null)}
            className="ml-auto rounded-[7px] border border-outline px-[13px] py-1.5 text-[13px] text-soft transition-colors hover:border-outline-hover hover:text-text"
          >
            No check-in
          </button>
        )}
      </div>
      <span className="fact text-[11px] text-faint">
        {asks === "deadline" ? "⏎ make it a todo · esc cancel" : "⏎ set it · esc cancel"}
      </span>
    </Sheet>
  );
}
