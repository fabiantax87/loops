import { useState } from "react";
import { items } from "../db/repo";
import type { TimeFact } from "../domain/today";
import type { Item } from "../domain/types";
import { useStore } from "../state/store";
import { useEscape } from "./calendar/MeetingDetail";
import { EditItemSheet, Linkified, MoveItemSheet } from "./notes";
import { Fact, InlineVerb } from "./primitives";
import { CheckCircle, ReschedulePopover, TheyRepliedPopover } from "./rows";
import { Sheet } from "./Sheet";

/* An item of any kind, read first. A card on the board has no room for verbs,
   so clicking it opens this sheet, which carries the ones its row would: done
   and reschedule for a todo, chase and they replied for a waiting-on, do it
   today and an optional date for an idea. The calendar's TaskDetail is the same idea with a length
   and a moment attached. */

const KIND: Record<Item["kind"], string> = {
  todo: "Todo",
  idea: "Idea",
  waiting: "Waiting on them",
};

export function ItemDetail({
  item,
  where,
  fact,
  onClose,
}: {
  item: Item;
  where: string;
  fact: TimeFact | null;
  onClose: () => void;
}) {
  const { act } = useStore();
  const [rescheduling, setRescheduling] = useState(false);
  const [replied, setReplied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  const busy = rescheduling || replied || editing || moving;

  // With a popover or a second sheet up, Escape belongs to that one first.
  useEscape(() => {
    if (!busy) onClose();
  });

  const notes = item.notes?.trim();

  /** A write from here is the end of the sheet: the item it showed has moved on. */
  const write = (fn: Parameters<typeof act>[0]) => void act(fn).then(onClose);

  return (
    <Sheet onClose={onClose} backdrop="pt-[18vh]" className="flex w-[560px] flex-col gap-4 p-6">
      <div className="flex items-baseline gap-3 pr-7">
        <span className="label flex-1 text-faint">{KIND[item.kind]}</span>
        <span className="fact truncate text-[11px] text-faint">{where}</span>
      </div>

      <div className="flex items-start gap-3.5">
        {item.kind !== "idea" && (
          <div className="pt-1">
            <CheckCircle
              onClick={() =>
                write((db, c) =>
                  items.close(db, c, item.id, item.kind === "waiting" ? "replied" : "done"),
                )
              }
            />
          </div>
        )}
        <div className="flex flex-1 flex-col gap-1.5">
          <span className="text-[19px] leading-[1.35] text-text">{item.title}</span>
          {fact && <Fact tone={fact.tone}>{fact.text}</Fact>}
        </div>
      </div>

      {notes && (
        <p className="m-0 max-h-44 overflow-y-auto text-[13px] leading-[1.55] whitespace-pre-wrap text-soft">
          <Linkified text={notes} />
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {item.kind === "todo" && (
          <>
            <InlineVerb onClick={() => write((db, c) => items.close(db, c, item.id, "done"))}>
              Done
            </InlineVerb>
            <div className="relative">
              <InlineVerb onClick={() => setRescheduling(true)}>
                {item.deadline === null ? "Give it a deadline" : "Reschedule"}
              </InlineVerb>
              <ReschedulePopover
                item={item}
                open={rescheduling}
                onClose={() => setRescheduling(false)}
                afterAct={onClose}
              />
            </div>
          </>
        )}
        {item.kind === "waiting" && (
          <>
            <InlineVerb onClick={() => write((db, c) => items.chase(db, c, item.id))}>
              Chase
            </InlineVerb>
            <div className="relative">
              <InlineVerb onClick={() => setReplied(true)}>They replied</InlineVerb>
              <TheyRepliedPopover
                item={item}
                open={replied}
                onClose={() => setReplied(false)}
                afterAct={onClose}
              />
            </div>
          </>
        )}
        {item.kind === "idea" && (
          <>
            <button
              type="button"
              onClick={() => write((db, c) => items.promote(db, c, item.id))}
              className="rounded-[7px] bg-green px-3.5 py-[7px] text-[13px] text-ink transition-colors hover:bg-green-hover"
            >
              Do it today
            </button>
            <div className="relative">
              <InlineVerb onClick={() => setRescheduling(true)}>
                {item.deadline === null ? "Give it a date" : "Reschedule"}
              </InlineVerb>
              <ReschedulePopover
                item={item}
                open={rescheduling}
                onClose={() => setRescheduling(false)}
                afterAct={onClose}
              />
            </div>
          </>
        )}
        <InlineVerb onClick={() => setEditing(true)}>Edit</InlineVerb>
        <InlineVerb onClick={() => setMoving(true)}>Move</InlineVerb>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => write((db, c) => items.close(db, c, item.id, "dropped"))}
          className="rounded-[7px] px-[11px] py-1.5 text-[13px] text-sleeping transition-colors hover:bg-[#212624] hover:text-soft"
        >
          {item.kind === "idea"
            ? "Not relevant"
            : item.kind === "waiting"
              ? "Drop it — it won't come"
              : "Drop it"}
        </button>
        <span className="fact text-[11px] text-faint">esc</span>
      </div>

      {editing && <EditItemSheet item={item} onClose={() => setEditing(false)} />}
      {moving && <MoveItemSheet item={item} onClose={() => setMoving(false)} />}
    </Sheet>
  );
}
