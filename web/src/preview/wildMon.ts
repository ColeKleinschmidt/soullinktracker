// Just enough of a Pokémon to ask for a wild species' picture.
import type { Pokemon } from "../types";

export const wildPicture = (species_id: number) => ({ species_id, is_egg: false, is_shiny: false, types: [] }) as unknown as Pokemon;
