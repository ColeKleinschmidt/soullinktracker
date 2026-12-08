// A person worth looking for (a move tutor, the Move Relearner, the Move Deleter) as the game draws them on its maps: the overworld sprite of their kind (a hiker, an
// old woman), cut out of the game's own files by the map pack builder (`npc_<kind>.png`: four standing pictures side by side, up, down, left and right).
import type { CSSProperties } from "react";
import { pictureUrl, type MapPack, type Person } from "./mapPack";

/** Which of the four standing pictures: the way a person faces in their room (0 up, 1 down, 2 left, 3 right). Down, toward you, is the one to show away from the room. */
export const FACING_DOWN = 1;

export function PersonSprite({ pack, person, facing = FACING_DOWN, className = "size-8", style }: { pack: MapPack; person: Person; facing?: number; className?: string; style?: CSSProperties }) {
  // A pack with no picture of them (an older one, or a game whose sprites are not read yet) shows a plain mark and not a broken picture.
  if (person.sprite === undefined) return <span aria-hidden className={`${className} block shrink-0 rounded-full border-2 border-ink bg-white`} style={style} />;
  return (
    <span aria-hidden className={`${className} block shrink-0 bg-no-repeat [image-rendering:pixelated] drop-shadow-[0_2px_0_#10182c55]`}
      style={{ backgroundImage: `url(${pictureUrl(pack, `npc_${person.sprite}.png`)})`, backgroundSize: "400% 100%", backgroundPosition: `${(facing * 100) / 3}% 0`, ...style }} />
  );
}
