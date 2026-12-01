import { describe, expect, test } from "vitest";
import type { Pokemon } from "../types";
import { animatedSize, animatedUrl, itemFile, spriteUrl } from "./sprites";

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
    ["HM03", "hm-normal"],
  ])("%s", (name, file) => expect(itemFile(name)).toBe(file));
});
