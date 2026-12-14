// The player's own overworld pictures, read out of the game file the player is playing (the game keeps them in data/mmodel/mmodel.narc: for the boy and the girl, 32 pictures
// of 32 by 32 pixels: walking, then running, each facing up, down, left and right, four pictures to a way). The partner is drawn with them, so they walk as the game's people do.
// Nothing of the game is kept or sent anywhere: the pictures live in this page for as long as the game is open.
import { findRomFile, narcMembers } from "./ndsFiles";
import { Textures, type Picture } from "./ndsTextures";

/** Where the game keeps them: the archive, and the name each person's pictures share (the file's own names, "pl_boy01c.1" to "pl_boy01c.32"). */
export interface SpriteSpec {
  narc: string;
  boy: string;
  girl: string;
}

export interface PlayerSprites {
  boy: Picture[];
  girl: Picture[];
}

const FRAMES = 32;

function pictures(textures: Textures, name: string): Picture[] | null {
  const out: Picture[] = [];
  for (let n = 1; n <= FRAMES; n++) {
    const picture = textures.picture(`${name}.${n}`);
    if (!picture || picture.width !== 32 || picture.height !== 32) return null;
    out.push(picture);
  }
  return out;
}

/** The boy's and the girl's pictures from the game file, or null if this game does not have them where the table says (another game, a hack that moved them). */
export function loadPlayerSprites(rom: Uint8Array, spec: SpriteSpec): PlayerSprites | null {
  const archive = findRomFile(rom, spec.narc);
  if (!archive) return null;
  let boy: Picture[] | null = null;
  let girl: Picture[] | null = null;
  for (const member of narcMembers(archive)) {
    const textures = new Textures(member);
    const first = textures.names[0];
    if (!first) continue;
    if (!boy && first.startsWith(`${spec.boy}.`)) boy = pictures(textures, spec.boy);
    else if (!girl && first.startsWith(`${spec.girl}.`)) girl = pictures(textures, spec.girl);
    if (boy && girl) return { boy, girl };
  }
  return null;
}

/** Which of the 32 pictures (0 to 31) the game shows for a person facing a way (0 up, 1 down, 2 left, 3 right) who is standing, or part-way through a step. Measured on the real
 *  game: for each tile the first half is the standing picture (the third of the four) and the second half the foot that comes next (the second picture or the fourth, one after
 *  the other tile after tile); running uses the second set of sixteen. */
export function spriteFrame(facing: number, moving: boolean, secondHalf: boolean, oddStep: boolean, running: boolean): number {
  const base = (facing >= 0 && facing <= 3 ? facing : 1) * 4 + (running ? 16 : 0);
  if (!moving || !secondHalf) return base + 2;
  return base + (oddStep ? 3 : 1);
}
