import { useCallback, useEffect, useRef, useState } from "react";
import type { BoardCard, BoardLane } from "../../domain/board";

/**
 * Carrying a card from one lane to another. It keeps to the discipline of the
 * calendar's `useBlockDrag`: listeners on `window`, registered only while a
 * gesture is live; the pointer capture on the document element, because the
 * card it started on is re-rendered underneath it; and a few pixels of slack
 * before a press counts as a drag rather than a click.
 */

/**
 * A press that travels is a text selection as far as the webview knows, and it
 * will sweep up every word the pointer passes. Nothing may be selected while a
 * card is held.
 */
function noSelect(event: Event) {
  event.preventDefault();
}

/** Past this many pixels it is a drag; under it, it was a click. */
const LIFT_PX = 4;

export interface CardDrag {
  card: BoardCard;
  /** Where the carried card's top-left corner is, in the viewport. */
  left: number;
  top: number;
  width: number;
  /** Past the threshold — only then does the card visibly lift. */
  lifted: boolean;
  /** The lane under the pointer, if any. */
  over: BoardLane | null;
  /** The write is in flight; the card waits where it was until it lands. */
  pending: boolean;
}

interface Gesture {
  card: BoardCard;
  pointerId: number;
  startX: number;
  startY: number;
  left: number;
  top: number;
  lifted: boolean;
  over: BoardLane | null;
}

export function useCardDrag(options: {
  onOpen: (card: BoardCard) => void;
  /** Resolves once the drop has been dealt with — written, or handed to a prompt. */
  onDrop: (card: BoardCard, lane: BoardLane) => Promise<void>;
}): {
  drag: CardDrag | null;
  begin: (event: React.PointerEvent<HTMLElement>, card: BoardCard) => void;
} {
  const [drag, setDrag] = useState<CardDrag | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef<number | null>(null);
  const latest = useRef<{ x: number; y: number } | null>(null);
  const detach = useRef<(() => void) | null>(null);
  const busy = useRef(false);
  // Options change identity every render; the listeners read them through a ref
  // so they never have to be torn down and rebuilt mid-gesture.
  const opts = useRef(options);
  opts.current = options;

  const finish = useCallback(() => {
    const held = gesture.current;
    gesture.current = null;
    latest.current = null;
    detach.current?.();
    detach.current = null;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    document.body.style.removeProperty("cursor");
    if (held) {
      try {
        document.documentElement.releasePointerCapture(held.pointerId);
      } catch {
        // The pointer was already gone; nothing to release.
      }
    }
    return held;
  }, []);

  const apply = useCallback(() => {
    frame.current = null;
    const held = gesture.current;
    const at = latest.current;
    if (!held || !at) return;

    const dx = at.x - held.startX;
    const dy = at.y - held.startY;
    held.lifted = held.lifted || Math.hypot(dx, dy) > LIFT_PX;
    // The carried card ignores the pointer, so this sees the lane beneath it.
    // Off every lane it is null: letting go there puts the card back.
    held.over = held.lifted
      ? ((document
          .elementFromPoint(at.x, at.y)
          ?.closest("[data-board-lane]")
          ?.getAttribute("data-board-lane") as BoardLane | null | undefined) ?? null)
      : null;
    if (held.lifted) {
      document.body.style.setProperty("cursor", "grabbing");
      window.getSelection()?.removeAllRanges();
    }

    const { lifted, over } = held;
    setDrag((current) =>
      current === null || current.pending
        ? current
        : { ...current, left: held.left + dx, top: held.top + dy, lifted, over },
    );
  }, []);

  const onMove = useCallback(
    (event: PointerEvent) => {
      if (!gesture.current || event.pointerId !== gesture.current.pointerId) return;
      latest.current = { x: event.clientX, y: event.clientY };
      if (frame.current === null) frame.current = requestAnimationFrame(apply);
    },
    [apply],
  );

  const onCancel = useCallback(() => {
    finish();
    setDrag(null);
  }, [finish]);

  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    },
    [onCancel],
  );

  const onUp = useCallback(
    (event: PointerEvent) => {
      const held = gesture.current;
      if (!held || event.pointerId !== held.pointerId) return;
      // A last look at where the pointer ended, in case the frame never ran.
      latest.current = { x: event.clientX, y: event.clientY };
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      apply();
      finish();

      // It never moved, so it was a click after all.
      if (!held.lifted) {
        setDrag(null);
        opts.current.onOpen(held.card);
        return;
      }
      if (held.over === null) {
        setDrag(null);
        return;
      }
      // The card stays dimmed in place until the snapshot has caught up, or it
      // would flash back at full strength for a frame before moving.
      busy.current = true;
      setDrag((current) => (current === null ? null : { ...current, pending: true }));
      void opts.current.onDrop(held.card, held.over).finally(() => {
        busy.current = false;
        setDrag(null);
      });
    },
    [apply, finish],
  );

  const begin = useCallback(
    (event: React.PointerEvent<HTMLElement>, card: BoardCard) => {
      // Left button only, one pointer, and never a macOS control-click.
      if (!event.isPrimary || event.button !== 0 || event.ctrlKey) return;
      if (gesture.current || busy.current) return;

      const box = event.currentTarget.getBoundingClientRect();
      gesture.current = {
        card,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        left: box.left,
        top: box.top,
        lifted: false,
        over: null,
      };
      try {
        document.documentElement.setPointerCapture(event.pointerId);
      } catch {
        // Capture is a nicety; the window listeners carry the gesture regardless.
      }

      // Attached here rather than from an effect: a quick click would otherwise
      // be over before React had re-rendered and put the listeners in place.
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey);
      document.addEventListener("selectstart", noSelect);
      detach.current = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey);
        document.removeEventListener("selectstart", noSelect);
      };

      setDrag({
        card,
        left: box.left,
        top: box.top,
        width: box.width,
        lifted: false,
        over: null,
        pending: false,
      });
    },
    [onMove, onUp, onCancel, onKey],
  );

  // A drag that outlives its component leaves the body stuck in a grab cursor.
  useEffect(() => () => void finish(), [finish]);

  return { drag, begin };
}
