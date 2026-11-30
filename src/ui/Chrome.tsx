import type { ReactNode } from "react";

/**
 * The window's own title bar. Tauri hides the native one and overlays the
 * traffic lights, so the space to their right is ours: how to capture something,
 * and whatever the caller passes in (the update status).
 */
export function TitleBar({
  children,
  onCapture,
}: {
  children?: ReactNode;
  onCapture?: () => void;
}) {
  return (
    <div
      data-tauri-drag-region
      className="flex h-11 flex-none items-center gap-3.5 border-b border-[#1d2120] bg-chrome pr-4 pl-20"
    >
      <div className="flex-1" data-tauri-drag-region />
      {children}
      {onCapture ? (
        <button
          type="button"
          onClick={onCapture}
          className="fact rounded-[5px] border border-outline px-[9px] py-[3px] text-[11px] tracking-[.04em] text-muted transition-colors hover:border-outline-hover hover:text-text"
        >
          Capture <span className="text-faint">⌘⇧L</span>
        </button>
      ) : (
        /* Non-interactive text still needs the attribute, or the bar has a
           dead patch you can't drag by. */
        <span
          data-tauri-drag-region
          className="fact text-[11px] tracking-[.04em] text-faint"
        >
          ⌘⇧L to capture
        </span>
      )}
    </div>
  );
}
