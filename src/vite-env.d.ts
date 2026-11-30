/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" makes a dev build use the real keychain and services. */
  readonly VITE_LIVE_CONNECTIONS?: string;
}
