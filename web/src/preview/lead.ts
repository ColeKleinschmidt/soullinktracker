// The Pokémon that follows a player in the game's overworld (as in HeartGold and SoulSilver): the first of their party that can still battle (else the first).
import type { Pokemon } from "../types";
import type { State } from "./store";

export function leadMon(state: Pick<State, "mons">, owner: "mine" | "theirs"): Pokemon | null {
  const party = Object.values(state.mons)
    .filter((mon) => mon.key.startsWith(`${owner}:`) && mon.location === "party" && !mon.is_egg)
    .sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99));
  return party.find((mon) => mon.hp !== 0) ?? party[0] ?? null;
}
