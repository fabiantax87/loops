import { buildToday } from "../domain/today";
import { useClock } from "../lib/ClockContext";
import { useSnapshot } from "../state/store";
import { Band, BandLabel } from "./primitives";
import { CriticalRow, IdeaRow, TodoRow, WaitingRow } from "./rows";
import { QuietScreen } from "./QuietScreen";
import { WelcomeScreen } from "./WelcomeScreen";
import type { Screen } from "./navigation";

/**
 * The morning read. Bands run top to bottom in order of how much they want
 * from you — critical, due today, time to chase — and each disappears when it
 * is empty. Only a day with nothing dated anywhere surfaces ideas instead.
 * The header is the date alone: no written headline, no footers.
 */
export function TodayScreen({
  go,
  onNewClient,
}: {
  go: (screen: Screen) => void;
  onNewClient: () => void;
}) {
  const snapshot = useSnapshot();
  const clock = useClock();
  const model = buildToday(snapshot, clock);

  if (model.mode === "welcome") return <WelcomeScreen onNewClient={onNewClient} />;
  if (model.mode === "quiet") return <QuietScreen />;

  if (model.mode === "ideas") {
    return (
      <div className="flex w-[720px] flex-col gap-[60px] pt-[104px] pb-20">
        <header className="-mb-8 flex flex-col gap-4">
          <span className="label text-faint">{model.date}</span>
        </header>

        <section className="flex flex-col gap-1.5">
          <span className="label pb-2 text-green">Ideas, oldest first</span>
          {model.ideas.map((row, index) => (
            <IdeaRow
              key={row.item.id}
              item={row.item}
              where={row.where}
              wasInProgress={row.wasInProgress}
              last={index === model.ideas.length - 1}
              onOpen={() => go({ name: "client", clientId: row.item.clientId })}
            />
          ))}
        </section>
      </div>
    );
  }

  return (
    <div className="flex w-[720px] flex-col gap-[54px] pt-14 pb-16">
      <header className="-mb-[26px] flex flex-col gap-3.5">
        <span className="label text-faint">{model.date}</span>
      </header>

      {model.critical.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <span className="label pb-2.5 text-red">Past its deadline</span>
          {model.critical.map((row) => (
            <CriticalRow key={row.item.id} item={row.item} where={row.where} fact={row.fact} />
          ))}
        </section>
      )}

      <Band label="Due today" empty={model.dueToday.length === 0}>
        {model.dueToday.map((row, index) => (
          <TodoRow
            key={row.item.id}
            item={row.item}
            where={row.where}
            fact={row.fact}
            promoted={row.promoted}
            last={index === model.dueToday.length - 1}
            onOpen={() => go({ name: "client", clientId: row.item.clientId })}
          />
        ))}
      </Band>

      {model.chase.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <BandLabel>Their move — time to chase</BandLabel>
          {model.chase.map((row, index) => (
            <WaitingRow
              key={row.item.id}
              item={row.item}
              where={row.where}
              fact={row.fact}
              last={index === model.chase.length - 1}
              onOpen={() => go({ name: "client", clientId: row.item.clientId })}
            />
          ))}
        </section>
      )}

      {model.ideas.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <span className="label pb-2 text-green">Today's ideas — chosen this morning</span>
          {model.ideas.map((row, index) => (
            <IdeaRow
              key={row.item.id}
              item={row.item}
              where={row.where}
              wasInProgress={row.wasInProgress}
              last={index === model.ideas.length - 1}
              onOpen={() => go({ name: "client", clientId: row.item.clientId })}
            />
          ))}
        </section>
      )}
    </div>
  );
}
