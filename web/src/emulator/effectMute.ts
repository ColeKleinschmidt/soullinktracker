// The game's own sound effects, left out of what is heard while its menus are driven unseen (partyView.ts), so that the music goes on behind the curtain as it does in the game.
//
// The controller presses the game's buttons behind the curtain, and the game answers with its menu sounds (opening the Start menu, choosing, the party screen's own). The music is not
// touched by any of that (measured on the real game: its sound with the controller running and without it is the same, sample for sample, wherever the controller makes no sound), so
// all that is wanted is the effects gone. The game keeps its effects and its music on channels of the sound chip of their own (the sound archive says which channels each player may
// use: Platinum's music 0 to 10, its effects and cries 11, 12, 14 and 15), and the core can leave channels out of the mix (`_setSpuMute`: they still run, nothing the game does is
// changed, they only add nothing to what is heard). So behind the curtain the effect channels are left out, and in front of it they are heard again.
//
// Which players are the effects' comes from the reader table (block `sounds`, key `mute`), their channels from the game's sound archive (sdat.ts).

import { findRomFile } from "./ndsFiles";
import { Sdat, type SoundSpec } from "./sdat";

/** The channels of the game's sound effects, as a mask for the core (bit n is channel n), or 0 when the game has no table for them or no such archive. */
export function effectChannels(rom: Uint8Array, spec: SoundSpec): number {
  if (!spec.mute?.length) return 0;
  const file = findRomFile(rom, spec.archive);
  if (!file) return 0;
  const archive = new Sdat(file);
  let mask = 0;
  for (const name of spec.mute) mask |= archive.playerChannels(archive.findPlayer(name));
  return mask & 0xffff;
}
