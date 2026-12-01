import { expect, test } from "vitest";
import type { Pokemon } from "../types";
import { spriteUrl } from "./pokemon";

const url = (extra: Partial<Pokemon>) =>
  spriteUrl({ species_id: 387, is_egg: false, is_shiny: false, ...extra } as Pokemon);

test("shiny Pokémon get the shiny sprite", () => {
  expect(url({})).toMatch(/\/sprites\/pokemon\/387\.png$/);
  expect(url({ is_shiny: true })).toMatch(/\/sprites\/pokemon\/shiny\/387\.png$/);
});

test("an egg does not give away that it is shiny", () => {
  expect(url({ is_egg: true, is_shiny: true })).toMatch(/\/sprites\/pokemon\/egg\.png$/);
});
