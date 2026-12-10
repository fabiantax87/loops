import type { SqlDriver } from "../db/driver";
import { meta } from "../db/repo";

/**
 * What the app has already said out loud ("Time to chase…", "Due at…"), kept
 * in `app_meta` so a restart does not say it again.
 *
 * The ref holds the *load*, not the set: the two announcers start in the same
 * tick, and whichever comes second has to wait for the same read rather than
 * find a set that exists but is still empty. The set is read and written
 * straight through the driver, not through the store's `act`, which skips a
 * call made while another write is running; a skipped load would look like
 * "nothing said yet", and a skipped save would be said again after a restart.
 */
export const NOTIFIED_KEY = "notified_checkins";

/** How many keys are kept; older ones belong to days long gone. */
const KEPT = 200;

export interface AnnouncedRef {
  current: Promise<Set<string>> | null;
}

/** The persisted set of things already said, read once per app run. */
export function loadAnnounced(ref: AnnouncedRef, db: SqlDriver): Promise<Set<string>> {
  if (ref.current === null) {
    const loading = meta
      .get(db, NOTIFIED_KEY)
      .then((stored) => new Set<string>(stored ? (JSON.parse(stored) as string[]) : []));
    ref.current = loading;
    // A read that failed is forgotten, so the next tick tries again instead of
    // every later caller being handed the same failure.
    loading.catch(() => {
      if (ref.current === loading) ref.current = null;
    });
  }
  return ref.current;
}

export async function persistAnnounced(announced: Set<string>, db: SqlDriver): Promise<void> {
  await meta.set(db, NOTIFIED_KEY, JSON.stringify([...announced].slice(-KEPT)));
}
