import { describe, expect, test } from "vitest";
import type { Pokemon } from "../types";
import { animatedSize, animatedUrl, itemFile, setOwnPictures, spriteUrl } from "./sprites";

const mon = (extra: Partial<Pokemon> = {}) =>
  ({ species_id: 387, is_egg: false, is_shiny: false, ...extra }) as Pokemon;

describe("Pokémon sprites", () => {
  test("shiny Pokémon get the shiny sprite, still and animated", () => {
    expect(spriteUrl(mon())).toMatch(/\/sprites\/pokemon\/387\.png$/);
    expect(spriteUrl(mon({ is_shiny: true }))).toMatch(/\/sprites\/pokemon\/shiny\/387\.png$/);
    expect(animatedUrl(mon())).toMatch(/black-white\/animated\/387\.gif$/);
    expect(animatedUrl(mon({ is_shiny: true }))).toMatch(/animated\/shiny\/387\.gif$/);
  });

  test("an egg is a still egg and does not give away that it is shiny", () => {
    const egg = mon({ is_egg: true, is_shiny: true });
    expect(spriteUrl(egg)).toMatch(/\/sprites\/pokemon\/egg\.png$/);
    expect(animatedUrl(egg)).toBeNull();
  });

  test("species without an animation stay still", () => {
    expect(animatedUrl(mon({ species_id: 650 }))).toBeNull();
    // A form (Deoxys's Attack Forme is 10001) moves like any other.
    expect(animatedUrl(mon({ species_id: 10001 }))).toMatch(/animated\/10001\.gif$/);
  });

  test("a Pokémon a hack redrew is drawn from the game's own picture, and does not move", () => {
    setOwnPictures({ "387": "data:image/png;base64,AAAA" });
    try {
      expect(spriteUrl(mon())).toBe("data:image/png;base64,AAAA");
      expect(spriteUrl(mon({ is_shiny: true }))).toBe("data:image/png;base64,AAAA");
      expect(animatedUrl(mon())).toBeNull();
      // Others, and eggs, are as before.
      expect(spriteUrl(mon({ species_id: 388 }))).toMatch(/\/sprites\/pokemon\/388\.png$/);
      expect(spriteUrl(mon({ is_egg: true }))).toMatch(/\/egg\.png$/);
    } finally {
      setOwnPictures(undefined);
    }
    expect(spriteUrl(mon())).toMatch(/\/sprites\/pokemon\/387\.png$/);
  });

  test("small animations stay small and large ones shrink to fit", () => {
    expect(animatedSize(48, 24)).toEqual({ width: "50%", height: "25%" });
    expect(animatedSize(192, 96)).toEqual({ width: "100%", height: "50%" });
  });
});

describe("item pictures", () => {
  test.each([
    ["Oran Berry", "oran-berry"],
    ["Poké Ball", "poke-ball"],
    ["King's Rock", "kings-rock"],
    ["King’s Rock", "kings-rock"],
    ["Up-Grade", "up-grade"],
    ["Upgrade", "up-grade"],
    ["S.S. Ticket", "ss-ticket"],
    ["Leek", "stick"],
    ["TM26", "tm-normal"],
    ["HM03", "hm05"],
  ])("%s", (name, file) => expect(itemFile(name)).toBe(file));
});
