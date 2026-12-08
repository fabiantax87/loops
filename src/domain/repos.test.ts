import { describe, expect, it } from "vitest";
import { parseRepo, parseRepos } from "./repos";

describe("reading one repository", () => {
  it("takes owner/name as it stands, case and punctuation kept", () => {
    expect(parseRepo("acme/ember-portal")).toBe("acme/ember-portal");
    expect(parseRepo("Acme-Inc/Ember_Portal.v2")).toBe("Acme-Inc/Ember_Portal.v2");
    expect(parseRepo("a/b")).toBe("a/b");
  });

  it("ignores the space around a paste", () => {
    expect(parseRepo("  acme/ember-portal \n")).toBe("acme/ember-portal");
    expect(parseRepo("\thttps://github.com/acme/ember-portal ")).toBe("acme/ember-portal");
  });

  it.each([
    "https://github.com/acme/ember-portal",
    "http://github.com/acme/ember-portal",
    "https://www.github.com/acme/ember-portal",
    "github.com/acme/ember-portal",
    "www.github.com/acme/ember-portal",
    "HTTPS://GitHub.com/acme/ember-portal",
    "https://github.com/acme/ember-portal/",
    "https://github.com/acme/ember-portal.git",
  ])("reads the github.com address %s", (url) => {
    expect(parseRepo(url)).toBe("acme/ember-portal");
  });

  it.each([
    "https://github.com/acme/ember-portal/pull/482",
    "https://github.com/acme/ember-portal/pull/482/files",
    "https://github.com/acme/ember-portal/issues/7",
    "https://github.com/acme/ember-portal/tree/main/src/ui",
    "acme/ember-portal/pull/482",
  ])("reads the repository out of the deeper link %s", (url) => {
    expect(parseRepo(url)).toBe("acme/ember-portal");
  });

  it("reads an SSH remote, with or without .git", () => {
    expect(parseRepo("git@github.com:acme/ember-portal.git")).toBe("acme/ember-portal");
    expect(parseRepo("git@github.com:acme/ember-portal")).toBe("acme/ember-portal");
    expect(parseRepo("GIT@GITHUB.COM:acme/ember-portal.GIT")).toBe("acme/ember-portal");
  });

  it("drops a .git ending but keeps one that is part of the name", () => {
    expect(parseRepo("acme/ember-portal.git")).toBe("acme/ember-portal");
    expect(parseRepo("acme/ember-portal.git/")).toBe("acme/ember-portal");
    expect(parseRepo("acme/dot.github")).toBe("acme/dot.github");
    expect(parseRepo("acme/.github")).toBe("acme/.github");
  });

  it.each([
    "",
    "   ",
    "ember-portal",
    "acme/",
    "/ember-portal",
    "acme / ember-portal",
    "https://github.com/acme",
    "https://github.com/",
    "https://gitlab.com/acme/ember-portal",
    "git@gitlab.com:acme/ember-portal.git",
    "acme/ember portal",
    "acme\\ember-portal",
    "acme/ember-portal!",
  ])("reads nothing out of %j", (text) => {
    expect(parseRepo(text)).toBeNull();
  });

  // The host is taken for the owner: "gitlab.com/acme/portal" comes out as "gitlab.com/acme".
  it.fails("reads nothing out of another host's address written without its scheme", () => {
    expect(parseRepo("gitlab.com/acme/ember-portal")).toBeNull();
    expect(parseRepo("bitbucket.org/acme/ember-portal")).toBeNull();
  });

  // A "?query" or "#fragment" straight after the name makes the whole address unreadable.
  it.fails("reads a github.com address that carries a query or a fragment", () => {
    expect(parseRepo("https://github.com/acme/ember-portal?tab=readme-ov-file")).toBe("acme/ember-portal");
    expect(parseRepo("https://github.com/acme/ember-portal#readme")).toBe("acme/ember-portal");
  });
});

describe("reading a field of repositories", () => {
  it("is empty for an empty field", () => {
    expect(parseRepos("")).toEqual({ repos: [], bad: [] });
    expect(parseRepos("  \n ,, ")).toEqual({ repos: [], bad: [] });
  });

  it("splits on commas, spaces and new lines, in any mixture", () => {
    expect(parseRepos("acme/a,acme/b acme/c\nacme/d ,\t acme/e").repos).toEqual([
      "acme/a",
      "acme/b",
      "acme/c",
      "acme/d",
      "acme/e",
    ]);
  });

  it("keeps the order they were typed in", () => {
    expect(parseRepos("zeta/z alpha/a mid/m").repos).toEqual(["zeta/z", "alpha/a", "mid/m"]);
  });

  it("reads each entry the way a single one is read", () => {
    expect(
      parseRepos("https://github.com/acme/portal/pull/4, git@github.com:acme/api.git acme/site"),
    ).toEqual({ repos: ["acme/portal", "acme/api", "acme/site"], bad: [] });
  });

  it("keeps a repository once, in its first spelling, however it was pasted again", () => {
    expect(parseRepos("Acme/Portal acme/portal https://github.com/ACME/PORTAL")).toEqual({
      repos: ["Acme/Portal"],
      bad: [],
    });
  });

  it("hands back what it could not read, as typed and every time it was typed", () => {
    expect(parseRepos("acme/portal nonsense https://gitlab.com/acme/x nonsense")).toEqual({
      repos: ["acme/portal"],
      bad: ["nonsense", "https://gitlab.com/acme/x", "nonsense"],
    });
  });

  it("reads nothing out of a field with no repository in it", () => {
    expect(parseRepos("portal api")).toEqual({ repos: [], bad: ["portal", "api"] });
  });
});
