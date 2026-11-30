import type { CSSProperties, KeyboardEventHandler, ReactNode } from "react";

/* The one overlay every sheet in the app sits in: a dimmed backdrop that
   closes on a click outside, the raised panel, and an X in the corner for
   the hand that is already on the mouse. Escape stays with each sheet,
   because some of them have something to finish first. */

export function Sheet({
  onClose,
  backdrop,
  className,
  style,
  onKeyDown,
  children,
}: {
  onClose: () => void;
  /** Where the panel sits: the backdrop's own padding and scrolling. */
  backdrop: string;
  /** The panel's width, layout and padding. */
  className: string;
  style?: CSSProperties;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div
      className={`fixed inset-0 z-50 flex items-start justify-center bg-ink/70 ${backdrop}`}
      onMouseDown={onClose}
    >
      <div
        style={style}
        className={`relative rounded-xl border border-[#313734] bg-hover shadow-[0_22px_55px_rgba(0,0,0,.55)] ${className}`}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        {children}
        {/* Last in the panel, so it is the last tab stop and never takes the
            focus a sheet gives its first field. */}
        <button
          type="button"
          onClick={onClose}
          // A sheet's own ⏎ means "save"; on this button it has to mean "close".
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") e.stopPropagation();
          }}
          aria-label="Close"
          title="Close"
          className="absolute top-3 right-3 flex h-7 w-7 items-center justify-center rounded-[7px] text-faint transition-colors hover:bg-chrome hover:text-text"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}
