import { describe, expect, it } from "vitest";
import { countOf, plural, spell } from "./words";

describe("spelling a count", () => {
  it("says the small ones aloud", () => {
    expect(spell(0)).toBe("zero");
    expect(spell(3)).toBe("three");
    expect(spell(19)).toBe("nineteen");
  });

  it("joins tens and units with a hyphen, and leaves round tens alone", () => {
    expect(spell(20)).toBe("twenty");
    expect(spell(47)).toBe("forty-seven");
    expect(spell(99)).toBe("ninety-nine");
  });

  it("falls back to digits past a hundred, and for anything not a count", () => {
    expect(spell(100)).toBe("100");
    expect(spell(-2)).toBe("-2");
    expect(spell(1.5)).toBe("1.5");
  });
});

describe("plurals", () => {
  it("adds an s unless told otherwise", () => {
    expect(plural(1, "day")).toBe("day");
    expect(plural(2, "day")).toBe("days");
    expect(plural(0, "day")).toBe("days");
    expect(plural(2, "late", "late")).toBe("late");
  });

  it("puts the number in front", () => {
    expect(countOf(1, "day")).toBe("1 day");
    expect(countOf(3, "day")).toBe("3 days");
  });
});
