import { describe, expect, it } from "vitest";
import { textWidth } from "./pixelText";
import { GLYPHS } from "./pixelGlyphs";

describe("pixel text", () => {
  it("has the letters, digits and signs a name may have", () => {
    for (const char of "ABCXYZabcxyz0123456789?!.-'") expect(GLYPHS[char], char).toBeDefined();
  });

  it("measures a line from its letters: the digits share a width and a space is three", () => {
    expect(textWidth("")).toBe(0);
    expect(textWidth("11")).toBe(textWidth("00"));
    expect(textWidth("a b")).toBe(textWidth("a") + textWidth("b") + 4);
    expect(textWidth("Jeff")).toBeGreaterThan(textWidth("Je"));
  });
});
