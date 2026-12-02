// A blank Pokémon for the preview's tests. The screens never use this.
import type { MoveDetail, Pokemon } from "../types";

export const testMon = (change: Partial<Pokemon> = {}): Pokemon => ({
  key: "test", species_id: 387, species: "Turtwig", nickname: "Test", is_egg: false,
  is_shiny: false, types: ["Grass"], level: 10, nature: "Hardy", ability: "Overgrow",
  held_item: null, moves: [], met_location: "Route 201", met_level: 5, egg_location: null,
  original_trainer: "", hp: 30, max_hp: 30, status: null, location: "party", box: null,
  slot: 1, ...change,
});

const move = (name: string, type: string, category: MoveDetail["category"],
  fixed_damage = false): MoveDetail => ({ name, type, category, fixed_damage });

export const testMoves: Record<string, MoveDetail> = {
  "Water Gun": move("Water Gun", "Water", "special"),
  Tackle: move("Tackle", "Normal", "physical"),
  Growl: move("Growl", "Normal", "status"),
  Sandstorm: move("Sandstorm", "Rock", "status"),
  "Dragon Rage": move("Dragon Rage", "Dragon", "special", true),
};
