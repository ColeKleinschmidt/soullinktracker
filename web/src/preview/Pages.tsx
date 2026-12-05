// The Items and Moves tabs, once the map pack (which holds the game's data) has loaded.
import { ItemsTab } from "./ItemsTab";
import { MovesTab } from "./MovesTab";
import { useMapPack } from "./mapPack";
import { usePreview } from "./parts";

function useLoaded(what: string) {
  const { state } = usePreview();
  const { map, problem } = useMapPack(state.game);
  return { map, notice: <p role="status" className="panel mx-auto max-w-xl p-6 text-center">{problem ?? `Loading the ${what}…`}</p> };
}

export function Items({ focus }: { focus: { title: string; items: number[] } | null }) {
  const { map, notice } = useLoaded("items");
  return map ? <ItemsTab map={map} only={focus} /> : notice;
}

export function Moves({ focus }: { focus: { title: string; moves: number[]; show?: number } | null }) {
  const { map, notice } = useLoaded("moves");
  return map ? <MovesTab map={map} only={focus} /> : notice;
}
