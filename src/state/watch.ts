import { useEffect, useRef, useState } from "react";
import type { SqlDriver } from "../db/driver";
import { chaseDue, criticalTodos, dueAtMoment, dueTodayTodos } from "../domain/today";
import type { Snapshot } from "../domain/snapshot";
import type { Clock } from "../lib/clock";
import { today } from "../lib/time";
import { useClock } from "../lib/ClockContext";
import { type AnnouncedRef, loadAnnounced, persistAnnounced } from "./announced";
import { useStore } from "./store";

/** Long enough to be invisible, short enough that midnight isn't missed. */
const RECHECK_MS = 10 * 60 * 1000;

const inTauri = () => "__TAURI_INTERNALS__" in window;

async function setBadge(count: number): Promise<void> {
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("set_tray_badge", { count });
}

async function notify(title: string, body: string): Promise<void> {
  if (!inTauri()) return;
  const plugin = await import("@tauri-apps/plugin-notification");
  let granted = await plugin.isPermissionGranted();
  if (!granted) granted = (await plugin.requestPermission()) === "granted";
  if (granted) plugin.sendNotification({ title, body });
}

/**
 * What the app does when you aren't looking at it: keep the menu-bar count
 * honest, and say something once — exactly once — when a check-in day arrives.
 *
 * The key includes the check-in day, so chasing (which re-arms the date) makes
 * an item eligible to speak again, while merely leaving it alone does not.
 */
export function useHotWatch(snapshot: Snapshot): void {
  const clock = useClock();
  const { reload, db, loading } = useStore();
  const announced: AnnouncedRef = useRef<Promise<Set<string>> | null>(null);
  // A minute hand for the reminders below — an item due "today at 15:00"
  // should speak at 15:00-ish, not whenever the next reload happens by.
  const [minute, setMinute] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => void reload(), RECHECK_MS);
    const hand = window.setInterval(() => setMinute((m) => m + 1), 60_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(hand);
    };
  }, [reload]);

  useEffect(() => {
    // Not while the snapshot is still empty — the badge would blink to zero
    // every time the app starts.
    if (loading) return;
    const hot =
      criticalTodos(snapshot, clock).length +
      dueTodayTodos(snapshot, clock).length +
      chaseDue(snapshot, clock).length;
    void setBadge(hot);
  }, [snapshot, clock, loading]);

  useEffect(() => {
    if (!inTauri() || loading || snapshot.items.length === 0) return;
    void announceCheckins(snapshot, clock, announced, db);
    void announceDeadlineTimes(snapshot, clock, announced, db);
  }, [snapshot, clock, db, loading, minute]);
}

/**
 * A todo due today with a time on it gets one reminder at that time, and so
 * does an idea given that day and time. Items
 * without a time keep their current silence — the badge and the dashboard
 * already carry the day-level story.
 */
async function announceDeadlineTimes(
  snapshot: Snapshot,
  clock: Clock,
  announced: AnnouncedRef,
  db: SqlDriver,
): Promise<void> {
  const day = today(clock);
  const due = dueAtMoment(snapshot, clock);
  if (due.length === 0) return;

  const seen = await loadAnnounced(announced, db);
  const key = (id: number, time: string | null) => `due:${id}:${day}T${time}`;
  const fresh = due.filter((item) => !seen.has(key(item.id, item.deadlineTime)));
  if (fresh.length === 0) return;

  for (const item of fresh) {
    seen.add(key(item.id, item.deadlineTime));
    const client = snapshot.clients.find((c) => c.id === item.clientId);
    await notify(`Due at ${item.deadlineTime}: ${item.title}`, client?.name ?? "");
  }
  await persistAnnounced(seen, db);
}

async function announceCheckins(
  snapshot: Snapshot,
  clock: Clock,
  announced: AnnouncedRef,
  db: SqlDriver,
): Promise<void> {
  // chaseDue already waits for a timed check-in's moment, so notifying on what
  // it returns keeps the notification and the amber rows in step.
  const due = chaseDue(snapshot, clock);
  if (due.length === 0) return;

  const seen = await loadAnnounced(announced, db);
  const key = (id: number, checkinOn: string | null) => `${id}:${checkinOn ?? "?"}`;
  const fresh = due.filter((r) => !seen.has(key(r.item.id, r.item.checkinOn)));
  if (fresh.length === 0) return;

  for (const row of fresh) {
    seen.add(key(row.item.id, row.item.checkinOn));
    await notify(`Time to chase: ${row.item.title}`, `${row.where} · ${row.fact.text}`);
  }

  await persistAnnounced(seen, db);
}
