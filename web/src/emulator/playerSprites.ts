// The player's own overworld pictures, read out of the game file the player is playing (the game keeps them in data/mmodel/mmodel.narc: for the boy and the girl, 32 pictures
// of 32 by 32 pixels: walking, then running, each facing up, down, left and right, four pictures to a way). The partner is drawn with them, so they walk as the game's people do.
// Nothing of the game is kept or sent anywhere: the pictures live in this page for as long as the game is open.
import { findRomFile, narcMembers } from "./ndsFiles";
import { Textures, type Picture } from "./ndsTextures";
import type { FigureSpec } from "./figureSpec";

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

/** How many pictures a person has: the walking set, then the running set, each with every way of facing. */
function frameCount(figure: FigureSpec): number {
  return figure.runningOffset + 4 * figure.perFacing;
}

function pictures(textures: Textures, name: string, figure: FigureSpec): Picture[] | null {
  const out: Picture[] = [];
  for (let n = 1; n <= frameCount(figure); n++) {
    const picture = textures.picture(`${name}.${n}`);
    if (!picture || picture.width !== figure.picture || picture.height !== figure.picture) return null;
    out.push(picture);
  }
  return out;
}

/** The boy's and the girl's pictures from the game file, or null if this game does not have them where the table says (another game, a hack that moved them). */
export function loadPlayerSprites(rom: Uint8Array, spec: SpriteSpec, figure: FigureSpec): PlayerSprites | null {
  const archive = findRomFile(rom, spec.narc);
  if (!archive) return null;
  let boy: Picture[] | null = null;
  let girl: Picture[] | null = null;
  for (const member of narcMembers(archive)) {
    const textures = new Textures(member);
    const first = textures.names[0];
    if (!first) continue;
    if (!boy && first.startsWith(`${spec.boy}.`)) boy = pictures(textures, spec.boy, figure);
    else if (!girl && first.startsWith(`${spec.girl}.`)) girl = pictures(textures, spec.girl, figure);
    if (boy && girl) return { boy, girl };
  }
  return null;
}

/** Which of the pictures the game shows for a person facing a way (0 up, 1 down, 2 left, 3 right) who is standing, or part-way through a step. Measured on the real game (Platinum's
 *  table says 32 pictures, four to a way): for each tile the first half is the standing picture (the third of the four) and the second half the foot that comes next (the second picture
 *  or the fourth, one after the other tile after tile); running uses the second set. Which picture is which comes from the game's `figure` spec. */
export function spriteFrame(figure: FigureSpec, facing: number, moving: boolean, secondHalf: boolean, oddStep: boolean, running: boolean): number {
  const base = (facing >= 0 && facing <= 3 ? facing : figure.defaultFacing) * figure.perFacing + (running ? figure.runningOffset : 0);
  if (!moving || !secondHalf) return base + figure.standing;
  return base + (oddStep ? figure.stepOdd : figure.stepEven);
}
