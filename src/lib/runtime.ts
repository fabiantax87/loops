/** Inside the Tauri shell, as opposed to a browser tab at localhost. */
export const inTauri = (): boolean => "__TAURI_INTERNALS__" in window;

/**
 * Whether Google, Productive and GitHub are really reached. Only the packaged
 * app does that by default: a dev build (`pnpm tauri dev`) would otherwise ask
 * for the keychain password on every launch, so it shows whatever the dev
 * database already holds (`pnpm seed`) and never touches the keychain or the
 * network. `VITE_LIVE_CONNECTIONS=1 pnpm tauri dev` turns the real thing back
 * on for working on a connection itself.
 */
export const connectionsLive = (): boolean =>
  inTauri() && (!import.meta.env.DEV || import.meta.env.VITE_LIVE_CONNECTIONS === "1");
