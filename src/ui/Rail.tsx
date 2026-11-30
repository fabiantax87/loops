import { type ClientSignal, clientSignals } from "../domain/sidebar";
import { useClock } from "../lib/ClockContext";
import { useSnapshot } from "../state/store";
import type { Screen } from "./navigation";

const DOT: Record<string, string> = {
  red: "bg-red",
  amber: "bg-amber",
  green: "bg-green",
  muted: "bg-quiet-dot",
  grey: "bg-quiet-dot",
};

const BADGE: Record<string, string> = {
  red: "text-red",
  amber: "text-amber",
  green: "text-green",
  muted: "text-muted",
  grey: "text-faint",
};

function NavItem({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-[7px] px-[13px] py-[9px] text-left text-[15px] transition-colors ${
        active ? "bg-hover text-text" : "text-muted hover:bg-chrome hover:text-text"
      }`}
    >
      {label}
    </button>
  );
}

/**
 * One labelled run of clients. The rail shows two — the ones you lead, then
 * everyone else — and an empty one is never drawn at all.
 */
function ClientBand({
  label,
  signals,
  screen,
  go,
}: {
  label: string;
  signals: ClientSignal[];
  screen: Screen;
  go: (screen: Screen) => void;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <span className="label px-[13px] text-[10px] text-faint">{label}</span>
      <div className="flex flex-col gap-px">
        {signals.map(({ client, badge, tone, fine }) => (
          <button
            key={client.id}
            type="button"
            onClick={() => go({ name: "client", clientId: client.id })}
            className={`flex items-center gap-2.5 rounded-[7px] px-[13px] py-2.5 text-left transition-colors hover:bg-chrome ${
              screen.name === "client" && screen.clientId === client.id ? "bg-chrome" : ""
            }`}
          >
            <span className={`h-1.5 w-1.5 flex-none rounded-full ${DOT[tone]}`} />
            <span
              className={`flex-1 truncate text-[15px] ${
                fine && tone !== "green" ? "text-sleeping" : "text-text"
              }`}
            >
              {client.name}
            </span>
            {badge && <span className={`fact text-[11px] ${BADGE[tone]}`}>{badge}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The persistent client rail. It says as little as it can get away with: a
 * healthy client is a dim name and a dead dot; only a missed deadline or an
 * answer overdue earn a word.
 */
export function Rail({
  screen,
  go,
  onNewClient,
  onSettings,
}: {
  screen: Screen;
  go: (screen: Screen) => void;
  onNewClient: () => void;
  /** Connections and updates live behind one door. */
  onSettings: () => void;
}) {
  const snapshot = useSnapshot();
  const clock = useClock();
  // clientSignals already orders exceptions first, then by name; filtering
  // keeps that order inside each band for free.
  const signals = clientSignals(snapshot, clock);
  const leading = signals.filter((s) => s.client.leading);
  const rest = signals.filter((s) => !s.client.leading);

  return (
    <nav className="flex w-[264px] flex-none flex-col gap-[26px] overflow-y-auto border-r border-edge bg-rail px-3.5 pt-[26px] pb-4">
      <div className="flex flex-col gap-0.5">
        <NavItem label="Today" active={screen.name === "today"} onClick={() => go({ name: "today" })} />
        <NavItem
          label="Calendar"
          active={screen.name === "calendar"}
          onClick={() => go({ name: "calendar" })}
        />
        <NavItem
          label="Archive"
          active={screen.name === "archive"}
          onClick={() => go({ name: "archive" })}
        />
      </div>

      {leading.length > 0 && (
        <ClientBand label="Leading" signals={leading} screen={screen} go={go} />
      )}

      <div className="flex flex-col gap-2.5">
        <ClientBand label="Clients" signals={rest} screen={screen} go={go} />
        {signals.length > 0 && (
          <span className="px-[13px] pt-1 font-mono text-[10px] leading-relaxed text-faint">
            Grey means fine · green means today.
          </span>
        )}
      </div>

      <div className="mt-auto flex items-center gap-1">
        <button
          type="button"
          onClick={onNewClient}
          className="min-w-0 flex-1 rounded-[7px] px-[13px] py-[9px] text-left text-sm text-muted transition-colors hover:bg-chrome hover:text-text"
        >
          New client
        </button>
        <button
          type="button"
          onClick={onSettings}
          aria-label="Settings"
          title="Settings"
          className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[7px] text-muted transition-colors hover:bg-chrome hover:text-text"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
      </div>
    </nav>
  );
}
