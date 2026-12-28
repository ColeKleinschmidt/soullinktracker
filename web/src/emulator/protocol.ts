// What the page and the emulator's worker say to each other.
import type { SyncStatus } from "../lib/sync";
import type { Spot } from "./tradeStorage";
import type { Notice } from "./partnerNotice";
import type { UiButton, UiScreen } from "./ui";

/** A Pokémon the player may offer: where it is in their game and its 136 bytes as hex (what goes over the line). */
export interface OwnedMon {
  key: string;
  spot: Spot;
  hex: string;
}

/** What a trade is about, as the worker is told it: the player's own Pokémon (where it was and exactly what was offered), the partner's (the 236 bytes of a party slot, as hex) and
 *  their trainer block. */
export interface TradeTerms {
  give: { spot: Spot; hex: string };
  incoming: string;
  trainer: string;
}

/** A Pokémon of the player's party as it can be offered: where it is, its box form, its whole party form and the player's trainer block (both sent to the partner). */
export interface TradeOffer {
  spot: Spot;
  hex: string;
  party: string;
  trainer: string;
  key: string;
  species: number;
  egg: boolean;
}

/** The first thing the page tells a new worker: where to draw, where to send sound, and who is playing (null: nobody is signed in to a run, so nothing is uploaded). */
export interface InitMessage {
  type: "init";
  canvas: OffscreenCanvas;
  /** The sound goes here, a block of 16-bit stereo samples a frame (null: no sound). */
  audioPort: MessagePort | null;
  sampleRate: number;
  player: string | null;
  /** Where the emulator core is served from (/emulator/nds.js). */
  coreUrl: string;
  /** The live line to the site (a WebSocket address), for the partner's steps and who is playing; null: there is none to open (nobody signed in to a run). */
  roomUrl: string | null;
}

export type ToWorker =
  | InitMessage
  /** The game and its save (in DeSmuME's own form, with the footer; null for a game that has none yet). The game file is handed over, not copied. `state` is a save state
   *  (packed, see states.ts) to start from instead of the title screen: the game's own save is still given, and the state then puts back its own copy of it. */
  | { type: "load"; rom: ArrayBuffer; save: Uint8Array | null; state: Uint8Array | null }
  /** The buttons held (a bit each, see input.ts) and where the touch screen is touched, if it is. */
  | { type: "input"; keys: number; touch: { x: number; y: number } | null }
  /** How fast to run: a multiple of normal, or as fast as it can go (Fast Forward). */
  | { type: "speed"; scale: number; fast: boolean }
  | { type: "pause"; paused: boolean }
  /** Who the other player is, to draw them over the game when they are in the same place (their steps come down the live line; null: do not draw them). */
  | { type: "partner"; partner: { name: string; female: boolean } | null }
  /** The Pokémon that follow the players, drawn over the game: whether to show them, and the national number of the one behind this player and the one behind the other (null: none). */
  | { type: "followers"; shown: boolean; self: number | null; partner: number | null }
  /** A menu inside the game (ui.ts), drawn over the top screen; null takes it away. While one is up the game gets none of the player's buttons, and each button pressed comes back as "uiPress". */
  | { type: "ui"; screen: UiScreen | null }
  /** The partner is waiting on the player (a challenge, an offer to trade; partnerNotice.ts): a tab is drawn on the top screen and a sound plays when a new one comes; null takes it away. */
  | { type: "notice"; notice: Notice | null }
  /** The picture of a Pokémon that follows (followerArt.ts: six frames of 32 by 32, facing down, up and left), loaded by the page. */
  | { type: "followerArt"; species: number; bitmap: ImageBitmap }
  /** The picture is drawn this many times the game's own size in each direction (1 to 4), for a page that shows it at a size that is not a whole multiple: the pixels stay even. */
  | { type: "resolution"; factor: number }
  /** A click on the game's top screen, at this place in the game's pixels (a click on the partner's figure opens the window about them). */
  | { type: "click"; x: number; y: number }
  /** The page can be seen. When it cannot (another tab, a minimised window) the game goes on but is not drawn: drawing is a third of what a frame costs. */
  | { type: "shown"; shown: boolean }
  /** Send the save as it is now, tagged with `ticket` so the page knows which request it answers. */
  | { type: "takeSave"; ticket: number }
  /** Take a snapshot of the game as it is now (answered by "state"). `picture` also asks for a picture of the two screens. */
  | { type: "saveState"; ticket: number; picture: boolean }
  /** Put the game back as a snapshot was (answered by "stateLoaded"). What it was a moment ago is kept, for "undoLoad". */
  | { type: "loadState"; ticket: number; bytes: Uint8Array }
  /** Put back what the game was before the last "loadState". */
  | { type: "undoLoad"; ticket: number }
  /** Trading (docs/MULTIPLAYER_PLAN.md, Phase 3). List what the player has (answered by "tradeOwned"). */
  | { type: "tradeList"; ticket: number }
  /** Say a step of a trade up the live line (offer, confirm, ready, done...). */
  | { type: "tradeSay"; step: Record<string, unknown> }
  /** Whether the trade could be taken, writing nothing, and keep the game's input from the player until "tradeApply" or "tradeRelease" (answered by "tradeChecked"). */
  | ({ type: "tradeCheck"; ticket: number } & TradeTerms)
  /** Write the trade: take a state to go back to first, then write (answered by "tradeApplied"). */
  | ({ type: "tradeApply"; ticket: number } & TradeTerms)
  /** Put the game back as it was before the last "tradeApply" (the other player's page could not write). */
  | { type: "tradeRollback"; ticket: number }
  /** Give the player their keys back (the trade was called off). */
  | { type: "tradeRelease" }
  /** Open the player's party screen for them to choose what to trade (answered by "tradeChoosing"; then "tradePick" for each A on a Pokémon, and "tradeChosen" when it closes). */
  | { type: "tradeChoose"; ticket: number }
  /** Open the menu about the partner from wherever the player stands: only if the game is on the field with nothing open (then the worker says "meet", as if the player had pressed A beside them). */
  | { type: "meetMenu" }
  /** A Pokémon that follows is being talked to: what it does (a movement, a bubble over its head), and whether it says nothing and only does it. */
  | { type: "followerReact"; who: "self" | "partner"; emote: string; motion: string; quiet: boolean }
  /** What to draw on the game's own party screen and summary (screenPlates.ts): the level cap, and the link of each Pokémon that has one. Sent whenever it changes. */
  | { type: "plates"; cap: number | null; links: Record<string, { icon: number | null; title: string; sub: string }> }
  /** What the player would offer from a place in a PC box (answered by "tradeBoxOffered"): the Pokémon made whole, as the game makes it when it is taken out of the box. */
  | { type: "tradeBoxOffer"; ticket: number; box: number; slot: number }
  /** What the player decided about the Pokémon they pressed A on. */
  | { type: "tradeAnswer"; choice: "summary" | "trade" | "cancel"; place: number }
  /** Show the partner's offered Pokémon (236 bytes as hex) in the game's own summary screen (answered by "lookAsked"; the end by "lookEnded"). */
  | { type: "tradeShow"; ticket: number; party: string }
  /** Play the game's own trade animation and evolution for the trade just written (answered by "tradeSceneDone" when it is over). */
  | { type: "tradeScene"; ticket: number }
  /** Save the game through its own menu (answered by "tradeSaved"). */
  | { type: "tradeSave"; ticket: number }
  /** Ask the partner to show their party and, when it comes, show it in the game's own Pokémon screens (answered by "lookAsked"; the end of the look by "lookEnded"). */
  | { type: "lookAsk"; ticket: number }
  /** Stop looking (or waiting to): everything is put back. */
  | { type: "lookStop" }
  /** Battling the partner (docs/MULTIPLAYER_PLAN.md, Phase 4): challenge them, or take their challenge (`battle` is its number). The worker makes the player's party and trainer block and says
   *  it up the live line (answered by "battleOffered"); the battle itself starts when the site's one "start" comes down the line. */
  | { type: "battleOffer"; ticket: number; what: "challenge" | "accept"; battle?: number }
  /** Say a step that has no game in it: decline, or cancel (a challenge taken back, or a battle called off). */
  | { type: "battleSay"; what: "decline" | "cancel" }
  | { type: "stop" };

export interface Stats {
  /** Frames of the game a second, as emulated. */
  fps: number;
  /** How that compares with what was asked for (1 = exactly; below, the computer cannot keep up). */
  ratio: number;
  /** The computer cannot run the game as fast as asked. */
  lagging: boolean;
  /** How evenly the pictures came lately (the last second or two): the mean time between pictures and how much it varied, and the mean number of the game's frames between
   *  pictures and how much that varied. Even is smooth: a picture every 16 ms, with the same number of frames of the game between each. Null before there are enough. */
  smooth: { gapMs: number; gapSd: number; frames: number; framesSd: number } | null;
  /** What making a picture costs on average lately, in milliseconds: the whole picture, of which the figures drawn over the game, of which the depth, the light and the painting. */
  cost?: { present: number; overlay: number; depth: number; light: number; paint: number; frame: number; picture: number; beatFrames: number; withDepth: number; withLayers: number; hiddenByDepth: number; hiddenBy2D: number; fade: number; tone: number[]; lightKnown: boolean };
}

export type FromWorker =
  | { type: "ready" }
  /** The game started. `tracked` says whether the tracker has a table for it (a Pokémon game it knows). */
  | { type: "loaded"; title: string; code: string; tracked: boolean; together: boolean; /** Whether our own following Pokémon are drawn for this game (its table says so); false for a game with its own. */ followers: boolean; /** Whether the player's own first Pokémon is drawn too (false for a game with following Pokémon of its own: only the partner's is). */ ownFollower: boolean }
  | { type: "failed"; code: number }
  | { type: "stats"; stats: Stats }
  /** The game wrote its save (sent a moment after the last write). `at` is when the worker read it: a save state taken after that moment holds this save or a newer one. */
  | { type: "save"; bytes: Uint8Array; at: number }
  | { type: "savedCopy"; ticket: number; bytes: Uint8Array }
  /** A snapshot as the core makes it (not packed: the page packs it, see squeeze.ts), and a JPEG of the two screens side by side if one was asked for. `at` is when it was taken. A `failed` snapshot is `bytes: null`. */
  | { type: "state"; ticket: number; bytes: Uint8Array | null; picture: Blob | null; at: number; saveHash: string | null }
  /** A snapshot was put back (`ok`), or could not be (the game then carries on as it was). `canUndo`: there is something to go back to. `ticket` 0 is the one a game was
   *  started from: when that fails the game is in no fit state and the page starts it again without. */
  | { type: "stateLoaded"; ticket: number; ok: boolean; canUndo: boolean }
  /** What the upload to the site is doing, and what the tracker found in the game ("ok", "no_save" at a title screen). */
  | { type: "uplink"; status: SyncStatus; state: string | null }
  /** The live line to the site went up or down, and whether the other player is playing now. */
  | { type: "room"; line: boolean; partnerOnline: boolean }
  /** The player pressed A next to the partner, or clicked their figure: open the menu about them. */
  | { type: "meet" }
  /** A button was pressed while a menu of the game's was up. */
  | { type: "uiPress"; button: UiButton }
  /** A was pressed facing a Pokémon that follows (the player's own, or the partner's). */
  | { type: "followerTalk"; who: "self" | "partner" }
  /** The player's party as the game has it now (national numbers, eggs 0), and which of them follows them: sent when it changes. */
  | { type: "party"; species: number[]; lead: number | null }
  /** What the player may offer, and whether the game is in a state to trade now (the overworld, nothing open). */
  | { type: "tradeOwned"; ticket: number; idle: boolean; mons: OwnedMon[] }
  /** A step of a trade came down the live line from the other player (see tracker/trades.py for what the steps are). */
  | { type: "tradeLine"; message: Record<string, unknown> }
  | { type: "tradeChecked"; ticket: number; ok: boolean; why: string }
  | { type: "tradeApplied"; ticket: number; ok: boolean; why: string; gave: string | null; got: string | null }
  | { type: "tradeRolledBack"; ticket: number; ok: boolean }
  | { type: "tradeChoosing"; ticket: number; ok: boolean; why: string }
  | { type: "tradeBoxOffered"; ticket: number; offer: TradeOffer | null; why: string }
  | { type: "tradePick"; place: number; offer: TradeOffer | null }
  | { type: "tradeChosen"; ok: boolean; why: string; offer: TradeOffer | null }
  /** The trade's scene is over (`species`: what the received Pokémon is now). */
  | { type: "tradeSceneDone"; ticket: number; ok: boolean; why: string; species: number | null; changed: boolean }
  | { type: "tradeSaved"; ticket: number; ok: boolean; why: string }
  /** Frames the player is not shown began or ended (the menus driven behind a curtain): the sound may hiccup, and that is no sign of a slow computer. */
  | { type: "quiet" }
  /** The partner's party came and the game's own screens are being opened for it (`ok`), or it could not be shown (`why`, for the player). */
  | { type: "lookAsked"; ticket: number; ok: boolean; why: string }
  /** The look is over: the player left the screens (`ok`), or it went wrong while it ran (`why`). The game has its own party and bag back either way. */
  | { type: "lookEnded"; ok: boolean; why: string }
  /** What the player's challenge or acceptance came to: said up the line (`ok`), or why it could not be (the game is busy, a Pokémon is not whole...). */
  | { type: "battleOffered"; ticket: number; ok: boolean; why: string }
  /** What the site said of the battle that is the page's to show: `challenging`, `challenged`, `declined`, `cancelled`, `failed` and `start` (without the parties). The steps of the battle itself
   *  (answers, abort) are the worker's and do not come up. */
  | { type: "battleLine"; message: Record<string, unknown> }
  /** The game's battle began (the menus of ours are gone from the screen). */
  | { type: "battleBegan"; battle: number }
  /** The battle is over: the game is on the field again (`ok`), or it was called off and the game put back as it was before it began (`why` says why, for the player). */
  | { type: "battleEnded"; battle: number; ok: boolean; why: string };
