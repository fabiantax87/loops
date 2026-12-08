import { afterEach, describe, expect, it, vi } from "vitest";
import { connectionsLive, inTauri } from "./runtime";

function tab(): void {
  vi.stubGlobal("window", {});
}

function shell(): void {
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("where the app is running", () => {
  it("is not Tauri in a plain browser tab", () => {
    tab();
    expect(inTauri()).toBe(false);
  });

  it("is Tauri when the shell has left its mark on the window", () => {
    shell();
    expect(inTauri()).toBe(true);
  });
});

describe("whether Google, Productive and GitHub are really reached", () => {
  it("never from a browser tab, packaged or not, asked for or not", () => {
    tab();
    vi.stubEnv("DEV", false);
    expect(connectionsLive()).toBe(false);

    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_LIVE_CONNECTIONS", "1");
    expect(connectionsLive()).toBe(false);
  });

  it("from the packaged app", () => {
    shell();
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_LIVE_CONNECTIONS", "");
    expect(connectionsLive()).toBe(true);
  });

  it("not from a dev build", () => {
    shell();
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_LIVE_CONNECTIONS", "");
    expect(connectionsLive()).toBe(false);
  });

  it("from a dev build that asked for live connections with exactly 1", () => {
    shell();
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_LIVE_CONNECTIONS", "1");
    expect(connectionsLive()).toBe(true);

    for (const other of ["0", "true", "yes", " 1"]) {
      vi.stubEnv("VITE_LIVE_CONNECTIONS", other);
      expect(connectionsLive()).toBe(false);
    }
  });
});
