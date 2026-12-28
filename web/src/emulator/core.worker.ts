// The emulator, in a worker of its own. Browsers slow the timers and animation frames of a page that is hidden or covered, which would freeze or crawl a game, but not
// a worker's: this is where the game runs, draws (onto an OffscreenCanvas the page handed over), makes its sound, and is read for the tracker.
//
// The core is DeSmuME compiled to WebAssembly (emulator/ in the repository). It is told one frame at a time what the buttons are; everything else, the pace, the speed,
// the drawing, is done here.
import { createSync } from "../lib/sync";
import { PositionQueue } from "../lib/position";
import { createUploader } from "../lib/upload";
import { GameReader, findGame, type GameScreen, type Peek } from "./gameReader";
import { READER_GAMES } from "./games";
import { describeRom, programPrint } from "./rom";
import { DS_FPS, FastBeat, Pacer } from "./speed";
import { hashBytes, unpackState } from "./states";
import { BIT } from "./input";
import { canMeet, figureBounds, hits, stepOf } from "./meet";
import { PartnerMotion, Trail, followPlace, isWarp, partnerOnScreen, readView, setOpenWorld, sideOnGround } from "./partner";
import { distanceOf, fitDepth, groundSamples, heroProfile, isHeroPixel, type DepthModel, type HeroProfile } from "./occlusion";
import { RoomClient } from "./room";
import { drawFigure, drawFollower, drawScale } from "./partnerFigure";
import { loadPlayerSprites, spriteFrame, type PlayerSprites } from "./playerSprites";
import { MOST_ERROR, clampLight, easeLight, measureLight, type Light } from "./tint";
import { LayerKeeper, coveredBy2D, pictureFade, type Layers } from "./layers";
import { followerFrame, frameCentres, sheetCut } from "./spriteBounds";
import { DS_FRAME_MS, MOTION_MS, drawEmote, poseOf } from "./emotes";
import { TalkLock } from "./followerReaction";
import type { Emote, Motion } from "./followerTalk";
import { loadIcons, type Icons } from "./pokemonIcons";
import { GameFont } from "./gameFont";
import { pixelLettering, type Lettering } from "./lettering";
import { AudioFade, ramp } from "./audioFade";
import { Sdat, loadSounds } from "./sdat";
import { findRomFile } from "./ndsFiles";
import { effectChannels } from "./effectMute";
import { SfxMixer } from "./sfx";
import { drawClock, drawNotice, drawPlate, drawUi, lettersOf, UI_BUTTONS, type ClockPlate, type Plate, type UiScreen } from "./ui";
import { TURN_CODE, TurnClock, clockText, turnWhy } from "./battleClock";
import { NoticeTab, SLIDE_MS } from "./partnerNotice";
import { NO_PLATES, ScreenWatch, type PlateData } from "./screenPlates";
import { LookController, readOwnParty, type LookHost } from "./partyView";
import { loadMenuArt, menuPictures, type MenuPictures } from "./menuArt";
import { Curtain } from "./curtain";
import type { FigureSpec } from "./figureSpec";
import type { LookSpec } from "./lookSpec";
import type { UiStyle } from "./uiStyle";
import { BOX_SIZE, PARTY_SIZE, asReceived, readBoxMon } from "./pokemonBytes";
import { BattleScene, appTableOf, type BattleEvent, type BattleSetup } from "./battleScene";
import { TRAINER_BYTES, ownTeam, readTeam, readTrainer } from "./battleParty";
import { registerCaught } from "./pokedex";
import { TradeScene } from "./tradeScene";
import { applyTrade, checkTrade, keepShown, keepShownInBox, layoutFor, ownedPokemon, partyLook, readSpot, type Layout, type Ram, type Spot } from "./tradeStorage";
import { blankKeepsakes, partyFormOf, readPersonal, type Personal } from "./partyForm";
import { toHex } from "./gameReader";
import type { FromWorker, InitMessage, Stats, ToWorker, TradeTerms, TradeOffer } from "./protocol";

interface Core {
  HEAPU8: Uint8Array;
  HEAPU32: Uint32Array;
  _prepareRomBuffer(length: number): number;
  _loadROM(length: number): number;
  _runFrame(draw: number, keys: number, touched: number, x: number, y: number): number;
  _getSymbol(id: number): number;
  _savGetSize(): number;
  _savGetPointer(size: number): number;
  _savUpdateChangeFlag(): number;
  _fillAudioBuffer(frames: number): number;
  /** Leaves channels of the sound chip out of what is heard (bit n is channel n; 0 is none). Missing from a core built before it was added. */
  _setSpuMute?(mask: number): void;
  _setSampleRate(rate: number): void;
  _stateSave(level: number): number;
  _stateGetPointer(size: number): number;
  _stateLoad(size: number): number;
}

const WIDTH = 256;
const HEIGHT = 384; // both screens, the top one above the bottom one
const RAM_START = 0x02000000;
const RAM_BYTES = 0x400000;
/** What is drawn no more often than this when the game runs faster than the screen can show (about 60 a second). */
const DRAW_EVERY_MS = 14;
/** The game's save is sent this long after the game last wrote it (it writes in many small pieces while saving). */
const SAVE_QUIET_MS = 1500;
/** How often the player's position is looked at for the live line: a step is 130 ms when running, so this catches each one; reading it is a few words of memory. */
const POSITION_EVERY_MS = 33;
/** How often the party is looked at, for the Pokémon that follows. */
const PARTY_EVERY_MS = 250;
/** How often the game's memory is asked which of its own screens is up (a few words; never at every frame). */
const SCREEN_EVERY_MS = 150;
/** While a trade is being made the player's keys are not given to the game for at most this long (the pages check, then both write: nothing may open a menu in between). */
const TRADE_HOLD_MS = 6_000;
/** The partner's figure goes if nothing has been heard of them for this long (the line sends their position again every few seconds while they play). */
const PARTNER_STALE_MS = 12_000;
/** How often the light on the player is measured (the sun goes down over minutes; the map changing is measured at once). */
const LIGHT_EVERY_MS = 300;

let core: Core | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
/** The page's canvas, how many times the game's own size it is drawn at, and the one the game's picture is first put on when that is more than once (see `setResolution`). */
let screen: OffscreenCanvas | null = null;
let factor = 1;
let staging: OffscreenCanvas | null = null;
let stagingContext: OffscreenCanvasRenderingContext2D | null = null;
let audioPort: MessagePort | null = null;
let sampleRate = 48000;
let player: string | null = null;

let keys = 0;
/** The other player's party being looked at in the game's own screens (partyView.ts), and whether it had the keys on the last frame. */
let looking: LookController | null = null;
let lookHadKeys = false;
/** Until when the player's keys are held back from the game (a trade is being made), and the state the game goes back to if the other player's game could not take it. */
let tradeHoldUntil = 0;
/** The menu inside the game that the page asked for (ui.ts), the keys that were down when it went away (the game does not get them until they are let go), the small sounds, and the
 *  game's party icons for the lists (pokemonIcons.ts). */
let uiScreen: UiScreen | null = null;
let suppressKeys = 0;
let sfx = new SfxMixer(48000);
let iconSet: Icons | null = null;
/** The Start menu's own icons and cursor for the menus drawn in the game (menuArt.ts), and since which of the game's frames the cursor has been where it is (and whether it moved there). */
let menuLook: MenuPictures | null = null;
let uiSince = 0;
let uiArrived = false;
/** What menus and name plates are lettered with: the game's own font read from the game file, else the site's pixel font. */
let lettering: Lettering = pixelLettering;
const iconCanvases = new Map<number, OffscreenCanvas | null>();
/** The game's own pictures of the player's character, as images to draw (null: this game's are not known, so the stand-in is drawn). */
let characterFrames: { boy: OffscreenCanvas[]; girl: OffscreenCanvas[] } | null = null;
/** The same pictures as colours, to find the light the game puts on its people by (tint.ts), and which of the two characters this player is (null until one has matched). */
let characterPictures: PlayerSprites | null = null;
let characterOwn: "boy" | "girl" | null = null;
/** The game's light on its people now, and when and where it was last measured; what is drawn over the game is lit the same. */
let light: Light = { r: 1, g: 1, b: 1 };
let lightAt = -Infinity;
/** Whether a measurement has been made on this map (before it, a map is lit as the game lights an interior: not at all). */
let lightKnown = false;
/** How much the screen is faded to black now (1: not): the DS fades between maps and into battles, and what is drawn over the game fades with it. */
let fadeNow = 1;
/** The map the last picture was of, and since when: the first moments on a new map (a door, the end of a battle) have the camera and the positions still settling, and nothing is drawn over them. */
let seenMap = -1;
let seenAt: { x: number; z: number } | null = null;
/** The `mapSince` the light was last reset for (a warp starts it afresh). */
let lightSince = -1;
let mapSince = 0;
const MAP_SETTLE_MS = 220;
/** The pictures of the Pokémon that follow the players (followerArt.ts, handed over by the page), by national number, and the lowest row of each with something in it. */
const followerArt = new Map<number, { sheet: ImageBitmap; size: number; count: number; bottom: number; head: number; centres: number[] }>();
/** Who the player is talking to (the Pokémon that follows them or their partner's): it looks at the player until they have done. */
let talking: "self" | "partner" | null = null;
/** Whether the Pokémon's own cry was played for the talk (then the menu's opening sound is not). */
let talkCried = false;
/** What a Pokémon that follows is doing now that the player spoke to it, as the game does it: it faces the player and cries at once, the page says what else it does (a movement, a
 *  bubble over its head, words or none), the player cannot move or talk to it again until it is over (`until`), and when there are words they come out a letter at a time and A and B
 *  do nothing until they are all out and the reaction has lasted its least time. Times are the game's own (`gameMs`: frames run, 60 a second), so speed-up and pausing carry over. */
/** What this game's own screens look like and how its menus answer (the table's `look` block), how its windows look (`ui`), and whether our own following Pokémon are drawn for it (`features`):
 *  all from the game's table, none known to this file. Without the first two the menus, looking at the partner's party, trading and the talk to a following Pokémon are off. */
let lookSpec: LookSpec | null = null;
let uiStyle: UiStyle | null = null;
/** How a person is drawn in this game (the table's `figure` block): without it neither the partner nor the following Pokémon are drawn. */
let figureSpec: FigureSpec | null = null;
let followersAllowed = false;
/** Whether the player's own first Pokémon is drawn behind them (false where the game has its own: only the partner's is then drawn). */
let ownFollowerAllowed = true;
/** Whether the menus we draw inside the game can be: the page asked for them (meeting, trading) only when the game's table says how to draw and drive them. */
const menusOn = () => !!lookSpec && !!uiStyle;
let talkLock = new TalkLock(null);
const gameMs = () => totalFrames * DS_FRAME_MS;
/** The game's sound archive kept for the cries (a Pokémon's cry is drawn from it, as the menus' sounds are, but one at a time as the Pokémon are met: sdat.ts `cry`), the name of the
 *  sequence that plays them, and the ones drawn so far (null: this game has none for that one). */
let cryArchive: Sdat | null = null;
let crySequence = "";
const cries = new Map<number, Float32Array | null>();
/** Cries being drawn a little each frame (the whole of one takes about a tenth of a second, which the game's sound would hear as a gap), in the order asked for. */
const cryJobs: { species: number; task: Generator<void, Float32Array | null> }[] = [];
/** What each frame may spend on them. */
const CRY_MS_PER_FRAME = 1.5;
/** Whether to draw them, and the national number of the Pokémon behind this player and the one behind the other (null: none). */
let followersShown = false;
let followerSelf: number | null = null;
let followerPartner: number | null = null;
/** Where this player has been, for the Pokémon that follows them (the partner's steps are in `partnerMotion`). */
const selfTrail = new Trail();
const partnerTrail = new Trail();
let tradeUndo: Uint8Array | null = null;
/** What the game's data says of each species (base stats, growth), for the battle half of a Pokémon taken out of a PC box; null for a game without a table for it. */
let personal: Personal | null = null;
let touch: { x: number; y: number } | null = null;
let scale = 1;
let fast = false;
let paused = false;
let shown = true;
let running = false;
let scheduled = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let pacer = new Pacer(0);
/** Fast Forward's beat: a picture for every beat of a 60 Hz screen, the same number of frames of the game in each (see FastBeat). */
const beat = new FastBeat();
let lastDraw = 0;
let audioCarry = 0;
let audioBlocks: Int16Array[] = [];
/** The other player, to be drawn over the game while they are where this player is (see partner.ts). Their steps come down the live line (room.ts). */
const partnerMotion = new PartnerMotion();
let partnerName = "";
let partnerFemale = false;
/** Whether to draw them (the player may have switched it off, and a partner who has not been heard from lately is not drawn). */
let partnerShown = false;
/** The partner is drawn: asked for, and this game's table says how a person is drawn. */
const partnerOn = () => partnerShown && !!figureSpec;
let partnerHeardAt = -Infinity;
/** What the partner is doing (0 walking or running, 1 on the bike, 2 surfing): their Pokémon is put away unless it is 0. */
let partnerState = 0;
let partnerOnline = false;
let roomUrl: string | null = null;
let room: RoomClient | null = null;
/** Where the partner's figure was last drawn on the top screen (for a click on it), and null when it is not on show. */
let figureBox: ReturnType<typeof figureBounds> | null = null;
/** Reads the player's own position (also for pressing A next to the partner). */
let ownReader: GameReader | null = null;
let readerGame: (typeof READER_GAMES)[number] | undefined;

let statFrames = 0;
/** What making a picture costs, milliseconds added up over the pictures since the last stats (shown by the stats, so a slow picture shows what in it is slow). */
const cost = { pictures: 0, present: 0, overlay: 0, depth: 0, light: 0, paint: 0, withDepth: 0, withLayers: 0, hiddenByDepth: 0, hiddenBy2D: 0 };
/** When each of the last pictures was made (milliseconds) and how many frames of the game had been run by then: the evenness of the pictures is measured from these. */
const drawTimes: number[] = [];
const drawFrames: number[] = [];
let totalFrames = 0;
let statSince = 0;
let saveDirtyAt = 0;
const intervals: ReturnType<typeof setInterval>[] = [];
let stopUplink: (() => void) | null = null;

const loop = new MessageChannel();
loop.port1.onmessage = () => tick();

const post = (message: FromWorker, transfer: Transferable[] = []) => postMessage(message, { transfer });

function peek(address: number, length: number): ReturnType<Peek> {
  const offset = address - RAM_START;
  if (!core || offset < 0 || offset + length > RAM_BYTES) return null;
  const base = core._getSymbol(7);
  return core.HEAPU8.subarray(base + offset, base + offset + length);
}

// Running ---------------------------------------------------------------------------------

/** What is drawn over the game: the camera is read as it was when the frame being shown began. The picture a frame makes is of the game as the frame before it left it (the DS draws a
 *  frame's 3D a frame late; measured on the real game: the picture follows the memory with a lag of one frame), so a figure placed by the memory as it is now slides against the ground
 *  by a frame's worth of the camera's movement, which is several pixels when running. */
function overlaysWanted() {
  return !!readerGame && !!figureSpec && (partnerOn() || followersShown);
}

/** The core's own 3D colours and depth for the frame last run (null for a core that does not export them), and the keeper of the copy that goes with the picture (see LayerKeeper). */
const layerKeeper = new LayerKeeper();
function liveLayers(): Layers | null {
  if (!core) return null;
  const colour = core._getSymbol(12);
  const depth = core._getSymbol(10);
  if (!colour || !depth) return null;
  return { colour: new Uint8Array(core.HEAPU8.buffer, colour, 256 * 192 * 4), depth: new Uint32Array(core.HEAPU8.buffer, depth, 256 * 192) };
}

function present(seen?: ReturnType<typeof readView>, layers?: Layers | null) {
  if (!core || !context) return;
  const began = performance.now();
  cost.pictures += 1;
  const heap = core.HEAPU8;
  const picture = new ImageData(new Uint8ClampedArray(heap.buffer as ArrayBuffer, core._getSymbol(4), WIDTH * HEIGHT * 4), WIDTH, HEIGHT);
  if (factor === 1 || !screen || !staging || !stagingContext) {
    context.putImageData(picture, 0, 0);
  } else {
    // Every pixel of the game a square of the same size, which the page then shows at any size it likes: they stay even, as they would not scaled straight from the game's own size.
    stagingContext.putImageData(picture, 0, 0);
    context.imageSmoothingEnabled = false;
    context.drawImage(staging, 0, 0, screen.width, screen.height);
  }
  const view = seen !== undefined ? seen : readerGame && overlaysWanted() ? readView(peek, readerGame) : null;
  figureBox = null;
  if (view) drawOverlays(view, layers === undefined ? liveLayers() : layers);
  if (uiScreen && uiStyle) {
    context.save();
    context.scale(factor, factor);
    // Words that are printed come out a letter at a time, at the game's usual text speed.
    const reveal = uiScreen.kind === "message" && uiScreen.typed ? talkLock.reveal(totalFrames) : undefined;
    drawUi(context, uiScreen, iconImage, lettering, uiStyle, menuLook ? { pictures: menuLook, ticks: totalFrames - uiSince, arrived: uiArrived } : null, reveal);
    context.restore();
  }
  const plate = uiStyle ? plateNow() : null;
  if (plate && uiStyle) {
    context.save();
    context.scale(factor, factor);
    drawPlate(context, plate, iconImage, lettering, uiStyle);
    context.restore();
  }
  // The partner is waiting: a tab over the field (not over the game's own menu of ours, a scene of the game's, or the turn clock's place).
  const tab = uiStyle && menusOn() && !uiScreen && !sceneUp() ? noticeTab.view(performance.now()) : null;
  if (tab && uiStyle) {
    context.save();
    context.scale(factor, factor);
    const { notice } = tab;
    drawNotice(context, { icon: notice.icon, text: notice.text, hint: fieldFree ? notice.ready : notice.busy, shown: tab.shown, ticks: Math.floor(tab.age / DS_FRAME_MS) }, menuLook ? { pictures: menuLook, ticks: 0, arrived: true } : null, lettering, uiStyle);
    context.restore();
  }
  const turn = uiStyle ? battleClockNow() : null;
  if (turn && uiStyle) {
    context.save();
    context.scale(factor, factor);
    drawClock(context, turn, lettering, uiStyle);
    context.restore();
  }
  cost.present += performance.now() - began;
}

/** What the page wants drawn on the game's own screens (screenPlates.ts), the screen that is up (read on a timer), and the settling of that reading. */
let plates: PlateData = NO_PLATES;
/** The notice's tab (partnerNotice.ts) and whether the game was free for the player to answer it when last asked (on the screen watch's timer, only while a notice is up). */
const noticeTab = new NoticeTab();
let fieldFree = false;
let gameScreen: GameScreen | null = null;
const screenWatch = new ScreenWatch();

/** The plate for the game's own screen that is up, or null: the level cap on the player's own party screen (not on the partner's, which is shown for looking), and on a summary the link of
 *  the Pokémon it shows (the player's or, while looking at the partner's party or an offer, the partner's: either way, the one it is linked with). */
function plateNow(): Plate | null {
  const now = gameScreen;
  if (!now || sceneUp()) return null;
  if (now.kind === "party") return plates.cap !== null && !looking?.active && !looking?.swapped ? { kind: "cap", level: plates.cap } : null;
  const link = now.key ? plates.links[now.key] : null;
  return link ? { kind: "link", ...link } : null;
}

/** Asks the game which of its screens is up (cheap, on a timer) and draws again when that changes while the game is paused (otherwise the next picture has it). */
function watchScreen() {
  if (!core || !ownReader) return;
  const before = gameScreen;
  gameScreen = screenWatch.read(ownReader.screen());
  // Whether the player's game is free to answer at once decides what the notice's second line says.
  const free = noticeTab.view(performance.now()) ? ownReader.fieldIdle() : false;
  const freed = free !== fieldFree;
  fieldFree = free;
  if (paused && (JSON.stringify(before) !== JSON.stringify(gameScreen) || freed)) present();
}

/** The party icon of a Pokémon as an image to draw (the first of its two frames), made the first time it is wanted. */
function iconImage(species: number): CanvasImageSource | null {
  if (!iconCanvases.has(species)) {
    const icon = iconSet?.of(species);
    let canvas: OffscreenCanvas | null = null;
    if (icon) {
      canvas = new OffscreenCanvas(32, 32);
      canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(icon.frames[0].rgba), 32, 32), 0, 0);
    }
    iconCanvases.set(species, canvas);
  }
  return iconCanvases.get(species) ?? null;
}

/** Draws the picture at a whole multiple of the game's own size (a resized canvas is blank, so the game as it is now is drawn again, also while it is paused). */
function setResolution(wanted: number) {
  const next = Math.min(4, Math.max(1, Math.round(wanted)));
  if (!screen || next === factor) return;
  factor = next;
  screen.width = WIDTH * factor;
  screen.height = HEIGHT * factor;
  if (factor > 1 && !staging) {
    staging = new OffscreenCanvas(WIDTH, HEIGHT);
    stagingContext = staging.getContext("2d", { alpha: false });
  }
  present();
}

/** The other player over the picture, if they are where this player is: a few words of memory read and one small figure drawn, only for a frame that is shown. */
type View = NonNullable<ReturnType<typeof readView>>;

/** Where a following Pokémon is this moment and which of its pictures to show, or null when there is nothing to draw: it is a tile back along the path its owner walked (partner.ts
 *  followPlace), at the height of the ground there, and looks at the player when they are talking to it. */
function placeFollower(view: View, owner: Trail, species: number | null, now: number, looksAt: { x: number; z: number } | null) {
  const art = species === null ? undefined : followerArt.get(species);
  const found = art ? followPlace(owner, now, looksAt) : null;
  if (!art || !found) return null;
  const place = found.place;
  const spot = partnerOnScreen(view, { map: owner.currentMap }, place, found.height);
  if (!spot || spot.x < -30 || spot.x > 286 || spot.y < -10 || spot.y > 262) return null;
  // The Pokémon steps while it walks and stands on the first picture of its way while it waits.
  const { frame, flip } = followerFrame(found.facing, !!found.step, art.count);
  return { spot, art, frame, flip, place, facing: found.facing };
}

/** Where each Pokémon that follows stands now (tiles), for pressing A facing it. */
const standing: { self: { map: number; x: number; z: number } | null; partner: { map: number; x: number; z: number } | null } = { self: null, partner: null };

/** Which of the Pokémon that follow the player is facing, if one: the tile in front of them is where it stands (to within most of a tile). */
function followerFacing(here: { map: number; x: number; z: number; facing: number }): "self" | "partner" | null {
  const [dx, dz] = stepOf(here.facing);
  for (const who of ["self", "partner"] as const) {
    const at = standing[who];
    if (at && at.map === here.map && Math.hypot(at.x - (here.x + dx), at.z - (here.z + dz)) < 0.75) return who;
  }
  return null;
}

/** Something drawn over the game: how far it is from the camera (so that what is further is drawn first) and how to draw it. */
interface Drawable {
  /** The distance of the thing from the camera, the way the game's own pictures of people are (see occlusion.ts). */
  w: number;
  /** Its picture covers this square of the top screen (the game's pixels). */
  box: { left: number; top: number; size: number };
  paint: (draw: OffscreenCanvasRenderingContext2D) => void;
  /** Not hidden by what the game's 3D drew nearer (a name plate). */
  flat?: boolean;
  /** Not lit as the game lights its people (a name plate). */
  unlit?: boolean;
  /** Where the player's own picture is in the game's depth, and whether this thing is behind the player along the ground (see sideOnGround): their picture decides, not the distances. */
  hero?: { profile: HeroProfile; left: number; top: number; right: number; bottom: number; behind: boolean };
}

/** Starts drawing a Pokémon's cry from the game's sound archive, a little each frame (`pumpCries`), unless it is drawn or being drawn. */
function askCry(species: number | null) {
  if (species === null || !cryArchive || cries.has(species) || cryJobs.some((job) => job.species === species)) return;
  try {
    const task = cryArchive.cryTask(crySequence, species, sampleRate);
    if (task) cryJobs.push({ species, task });
    else cries.set(species, null);
  } catch { cries.set(species, null); }
}

/** Spends a moment of this frame on the cries being drawn. */
function pumpCries() {
  if (!cryJobs.length) return;
  const until = performance.now() + CRY_MS_PER_FRAME;
  while (cryJobs.length && performance.now() < until) {
    const job = cryJobs[0];
    let next: IteratorResult<void, Float32Array | null>;
    try { next = job.task.next(); } catch { next = { done: true, value: null }; }
    if (next.done) {
      cryJobs.shift();
      cries.set(job.species, next.value && next.value.length ? next.value : null);
    }
  }
}

/** A Pokémon's cry (null when this game has no archive or no cry for it). Asked for before it is wanted it is drawn by then; if not (the Pokémon was only just met) it is finished now. */
function cryOf(species: number | null): Float32Array | null {
  if (species === null || !cryArchive) return null;
  askCry(species);
  const at = cryJobs.findIndex((job) => job.species === species);
  if (at >= 0) {
    const [job] = cryJobs.splice(at, 1);
    let next: IteratorResult<void, Float32Array | null> = { done: false, value: undefined };
    try { while (!next.done) next = job.task.next(); } catch { next = { done: true, value: null }; }
    cries.set(species, next.done && next.value && next.value.length ? next.value : null);
  }
  return cries.get(species) ?? null;
}

/** What the picture's depth says this frame: the model of the game's depth values, and a way to read them (null when the core does not keep the depth, or no ground could be seen). */
let depthNow: { model: DepthModel; at: (x: number, y: number) => number } | null = null;
const scratch = typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(128, 128);
const scratchDraw = scratch?.getContext("2d", { willReadFrequently: true }) ?? null;

/** Whether the game drew something over its 3D at a pixel of the top screen this picture (a menu, a message box), when the core says (see layers.ts). */
const menus = { ready: false, covers: (_x: number, _y: number) => false };

function readLayers(layers: Layers | null) {
  menus.ready = false;
  fadeNow = 1;
  if (!core || !layers) return;
  const bytes = core.HEAPU8;
  const picture = core._getSymbol(4);
  const colour = layers.colour;
  const fade = pictureFade(bytes, picture, colour, 0);
  fadeNow = fade;
  menus.ready = true;
  menus.covers = (x, y) => coveredBy2D(bytes, picture + (y * 256 + x) * 4, colour, (y * 256 + x) * 4, fade);
}

/** The last good fit of how the game's depth values go with distance, and the camera it was fitted for. The relation belongs to the game's projection, which does not change from place to
 *  place (measured: the same to a fraction of a percent in a town and on a route), but it can only be fitted where the ground is in view: in tall grass or under trees it cannot, and
 *  without it the figures would be drawn whole on one frame and hidden on the next. So a fit that works is kept, eased toward the next that works, and used when one does not. */
let fitted: { model: DepthModel; cot: number; reach: number } | null = null;
/** How many fits in a row disagreed with the kept one (so many that the kept one is the wrong one). */
let disagreed = 0;

function readDepth(view: View, layers: Layers | null) {
  depthNow = null;
  if (!core || !layers) return;
  const depth = layers.depth;
  const at = (x: number, y: number) => depth[y * 256 + x];
  const reach = Math.hypot(view.camera.eye[0] - view.camera.target[0], view.camera.eye[1] - view.camera.target[1], view.camera.eye[2] - view.camera.target[2]);
  // Another camera (another game, a closer view) is another projection: what was fitted for the old is not used.
  if (fitted && (Math.abs(fitted.cot - view.camera.cot) > 0.01 * fitted.cot || Math.abs(fitted.reach - reach) > 0.02 * fitted.reach)) fitted = null;
  const fresh = fitDepth(groundSamples(view, at));
  // A fit far from the kept one is a bad one (a figure in front of the ground, a wall): it does not move the kept.
  const agrees = !!fresh && (!fitted || Math.abs(fresh.b / fitted.model.b - 1) < 0.03);
  disagreed = fresh && !agrees ? disagreed + 1 : 0;
  // Fits that agree ease the kept one toward them; so many that do not, in a row, mean the kept one is the wrong one: the new is taken whole.
  if (fresh && (agrees || disagreed > 20)) {
    const eased = fitted && agrees ? { a: fitted.model.a + (fresh.a - fitted.model.a) * 0.25, b: fitted.model.b + (fresh.b - fitted.model.b) * 0.25 } : fresh;
    fitted = { model: eased, cot: view.camera.cot, reach };
    disagreed = 0;
  }
  if (fitted) depthNow = { model: fitted.model, at };
}

/** Draws one thing over the game, leaving out every pixel where the game drew something nearer than it (a tree, a wall, a person), so it goes behind them as the game's own
 *  pictures do. Without depth it is drawn whole. */
function paintOne(thing: Drawable) {
  if (!context) return;
  // Nothing drawn over a screen that is black (the game is between two screens: the field fading in again): the Pokémon would be alone on the black.
  if (fadeNow < 0.02) return;
  const lit = (!thing.unlit && (light.r < 0.995 || light.g < 0.995 || light.b < 0.995 || light.r > 1.005 || light.g > 1.005 || light.b > 1.005)) || fadeNow < 0.995;
  // What the game's light and the screen's fade leave of each colour.
  const tone = thing.unlit ? { r: fadeNow, g: fadeNow, b: fadeNow } : { r: light.r * fadeNow, g: light.g * fadeNow, b: light.b * fadeNow };
  if ((!depthNow && !lit && !menus.ready) || !scratch || !scratchDraw) {
    context.save();
    context.scale(factor, factor);
    thing.paint(context);
    context.restore();
    return;
  }
  const { left, top, size } = thing.box;
  scratchDraw.clearRect(0, 0, size, size);
  scratchDraw.save();
  scratchDraw.translate(-left, -top);
  thing.paint(scratchDraw);
  scratchDraw.restore();
  const picture = scratchDraw.getImageData(0, 0, size, size);
  const data = picture.data;
  const limit = thing.w - (figureSpec?.hidingMargin ?? 0);
  for (let y = 0; y < size; y++) {
    const screenY = top + y;
    for (let x = 0; x < size; x++) {
      const at = 4 * (y * size + x);
      if (!data[at + 3]) continue;
      const screenX = left + x;
      const on = screenX >= 0 && screenX <= 255 && screenY >= 0 && screenY <= 191;
      // Left out where the game drew something nearer than it (a tree, a wall, a person), so it goes behind them as the game's own pictures do.
      if (!thing.flat && depthNow && on) {
        const raw = depthNow.at(screenX, screenY);
        const hero = thing.hero;
        if (hero && screenX >= hero.left && screenX <= hero.right && screenY >= hero.top && screenY <= hero.bottom && isHeroPixel(hero.profile, screenY, raw)) {
          // The player's own picture: a thing a tile behind the player is behind them and one in front of them is in front, whatever the heights (a stair) make of the distances.
          if (hero.behind) {
            data[at + 3] = 0;
            cost.hiddenByDepth += 1;
            continue;
          }
        } else if (distanceOf(depthNow.model, raw) < limit) {
          data[at + 3] = 0;
          cost.hiddenByDepth += 1;
          continue;
        }
      }
      // Left out where the game drew something over its 3D (a menu, a message box).
      if (on && menus.covers(screenX, screenY)) {
        data[at + 3] = 0;
        cost.hiddenBy2D += 1;
        continue;
      }
      // Lit as the game lights its people.
      if (lit) {
        data[at] *= tone.r;
        data[at + 1] *= tone.g;
        data[at + 2] *= tone.b;
      }
    }
  }
  scratchDraw.putImageData(picture, 0, 0);
  context.save();
  context.scale(factor, factor);
  context.imageSmoothingEnabled = false;
  context.drawImage(scratch, 0, 0, size, size, left, top, size, size);
  context.restore();
}

/** Measures the light the game puts on its people, from the player's own picture on the screen (tint.ts), a few times a second and the moment the map changes; only a good match
 *  counts, and it changes by degrees (so one bad frame, the player under a roof or in a menu, does nothing). */
function updateLight(view: View, now: number) {
  if (!core || !characterPictures) return;
  // Another map is lit afresh: nothing is known of it until the player's own picture has been measured (an interior is not lit at all by the game's sun).
  if (mapSince !== lightSince) {
    light = { r: 1, g: 1, b: 1 };
    lightSince = mapSince;
    lightKnown = false;
    lightAt = -Infinity;
  }
  if (view.state !== 0 || now - lightAt < LIGHT_EVERY_MS) return;
  // Not while the screen is fading (every colour is darker by the fade then, which is not the light): the figures are faded with it, and measured again when it is over.
  if (fadeNow < 0.97) return;
  const spec = figureSpec;
  const spot = partnerOnScreen(view, { map: view.map }, view.at);
  if (!spot || !spec) return;
  const k = drawScale(spot.scale);
  // The player's own pictures for the way they face, walking or running, of the character they are once known (before that, of both).
  const own = characterOwn ? [characterOwn] : (["boy", "girl"] as const);
  const candidates: { rgba: Uint8ClampedArray }[] = [];
  const of: ("boy" | "girl")[] = [];
  for (const kind of own) {
    for (const base of [view.facing * spec.perFacing, spec.runningOffset + view.facing * spec.perFacing]) {
      for (let n = 0; n < spec.perFacing; n++) {
        candidates.push(characterPictures[kind][base + n]);
        of.push(kind);
      }
    }
  }
  lightAt = now;
  const measure = measureLight(core.HEAPU8.subarray(core._getSymbol(4), core._getSymbol(4) + WIDTH * HEIGHT * 4), WIDTH, Math.round(spot.x - spec.feet[0] * k), Math.round(spot.y - spec.feet[1] * k), candidates, spec.picture, k);
  if (!measure || measure.error > MOST_ERROR) return;
  characterOwn = of[measure.index];
  const target = clampLight(measure.light);
  light = lightKnown ? easeLight(light, target, 0.4) : target;
  lightKnown = true;
}

/** The partner and the Pokémon that follow, over the picture: each at its distance from the camera, the further ones first, each hidden where the game drew something nearer; then the
 *  partner's name plate, which is never hidden. */
function drawOverlays(view: View, layers: Layers | null) {
  if (!context) return;
  const now = performance.now();
  standing.self = null;
  standing.partner = null;
  // Not while the game's world is not on the screen (a battle, the party screen): nothing of it is where the camera says.
  if (!view.running) return;
  // A change of map is a warp (a door, a fly) only when the player's place jumps: walking over the border between two maps of the open world (a route and a town) is not one, and nothing
  // is hidden, reset or measured again for it.
  if (view.map !== seenMap) {
    if (seenMap < 0 || isWarp(seenMap, view.map, seenAt ? Math.hypot(view.at.x - seenAt.x, view.at.z - seenAt.z) : Infinity)) mapSince = now;
    seenMap = view.map;
  }
  seenAt = { x: view.at.x, z: view.at.z };
  readLayers(layers);
  readDepth(view, layers);
  if (depthNow) cost.withDepth += 1;
  if (menus.ready) cost.withLayers += 1;
  cost.depth += performance.now() - now;
  const lightFrom = performance.now();
  updateLight(view, now);
  cost.light += performance.now() - lightFrom;
  const spec = figureSpec;
  if (!spec) return;
  const things: Drawable[] = [];
  // Where the player's own picture is in the game's depth, so that a Pokémon a tile behind them is behind them on a stair as on the flat (see sideOnGround).
  let heroGuard: { profile: HeroProfile; left: number; top: number; right: number; bottom: number } | null = null;
  const heroSpot = depthNow ? partnerOnScreen(view, { map: view.map }, view.at) : null;
  const heroLine = depthNow && heroSpot ? heroProfile(depthNow.at, heroSpot) : null;
  if (heroSpot && heroLine) {
    const k = drawScale(heroSpot.scale);
    // The player's picture and two pixels round it: from the left of the picture, to its right, to the top, and to its bottom less the same two.
    const [feetLeft, feetUp] = spec.feet;
    heroGuard = { profile: heroLine, left: Math.floor(heroSpot.x - (feetLeft + 2) * k), right: Math.ceil(heroSpot.x + (spec.picture - feetLeft) * k), top: Math.floor(heroSpot.y - (feetUp + 2) * k), bottom: Math.ceil(heroSpot.y + (spec.picture - feetUp - 2) * k) };
  }

  // Where each owner is, exactly, a frame at a time: this player from the game's memory (and nothing follows them on a bike or surfing), the partner from their steps.
  selfTrail.push(view.map, view.at.x, view.at.z, view.facing, now, view.height, !!view.hidden);
  if (partnerMotion.present) {
    const at = partnerMotion.at(now);
    partnerTrail.push(partnerMotion.map, at.x, at.z, partnerMotion.facing, now, partnerMotion.height(now) ?? view.height, partnerMotion.hidden(now));
  }
  if (now - mapSince < MAP_SETTLE_MS) return;
  const partnerHere = partnerOn() && partnerMotion.present && now - partnerHeardAt <= PARTNER_STALE_MS;
  if (followersShown) {
    const follower = (placed: ReturnType<typeof placeFollower>, who: "self" | "partner") => {
      if (!placed) return;
      standing[who] = { map: who === "self" ? view.map : partnerMotion.map, x: placed.place.x, z: placed.place.z };
      // Talked to: it moves as it does when it is happy, wary, sleepy... and a bubble (a heart, a smile, a note...) shows over its head.
      const mine = talkLock.current && talkLock.current.who === who ? talkLock.current : null;
      const emote = mine?.emote ?? undefined;
      const age = mine ? gameMs() - mine.since : 0;
      const pose = mine?.motion ? poseOf(mine.motion, age, placed.facing) : null;
      const { lift, dx, dy } = pose ?? { lift: 0, dx: 0, dy: 0 };
      // Turning (a spin, a look round, turning away) shows the picture for the way it turns.
      const turned = pose?.facing != null ? followerFrame(pose.facing, false, placed.art.count) : null;
      const shown = turned ? { frame: turned.frame, flip: turned.flip, facing: pose!.facing! } : { frame: placed.frame, flip: placed.flip, facing: placed.facing };
      const side = sideOnGround(view.camera, view.at, placed.place);
      things.push({
        w: placed.spot.depth - spec.billboardNearer,
        hero: heroGuard && side !== 0 ? { ...heroGuard, behind: side === 1 } : undefined,
        box: { left: Math.round(placed.spot.x) - placed.art.size, top: Math.round(placed.spot.y) - (placed.art.size > 32 ? 96 : 44), size: placed.art.size * 2 },
        paint: (draw) => drawFollower(draw, { ...placed.spot, spec, sheet: placed.art.sheet, size: placed.art.size, frame: shown.frame, bottom: placed.art.bottom, centre: placed.art.centres[shown.frame], flip: shown.flip, lift, dx, dy, facing: shown.facing }),
      });
      if (emote) {
        const k = drawScale(placed.spot.scale);
        const headY = Math.round(placed.spot.y + dy * k + 4 - placed.art.bottom * k) + Math.round(placed.art.head * k) - Math.round(lift * k);
        const headX = Math.round(placed.spot.x + dx * k);
        things.push({
          w: -1e9,
          flat: true,
          unlit: true,
          box: { left: headX - 32, top: headY - 28, size: 64 },
          paint: (draw) => drawEmote(draw, emote, headX, headY - 1, age),
        });
      }
    };
    if (view.state === 0 && ownFollowerAllowed) follower(placeFollower(view, selfTrail, followerSelf, now, talking === "self" ? view.at : null), "self");
    if (partnerHere && partnerState === 0) follower(placeFollower(view, partnerTrail, followerPartner, now, talking === "partner" ? view.at : null), "partner");
  }

  if (partnerHere) {
    const spot = partnerOnScreen(view, { map: partnerMotion.map }, partnerMotion.at(now), partnerMotion.height(now) ?? view.height);
    if (spot && spot.x >= -30 && spot.x <= 286 && spot.y >= -10 && spot.y <= 262) {
      const stride = partnerMotion.stride(now);
      const frames = characterFrames ? (partnerFemale ? characterFrames.girl : characterFrames.boy) : null;
      const frame = frames?.[spriteFrame(spec, partnerMotion.facing, stride.moving, stride.secondHalf, stride.odd, stride.running)];
      const figure = { ...spot, spec, facing: partnerMotion.facing, name: partnerName, female: partnerFemale, walking: stride.moving, now, canMeet: canMeet(view, partnerMotion.tile), frame, lettering };
      things.push({
        w: spot.depth - spec.billboardNearer,
        box: { left: Math.round(spot.x) - 32, top: Math.round(spot.y) - 44, size: 64 },
        paint: (draw) => drawFigure(draw, { ...figure, part: "body" }),
      });
      // The name plate is above everything of the game's 3D (never hidden by a tree), but not above what the game draws in 2D (its menus and message boxes), and it is not lit.
      things.push({
        w: -1e9,
        flat: true,
        unlit: true,
        box: { left: Math.round(spot.x) - 64, top: Math.round(spot.y) - 96, size: 128 },
        paint: (draw) => drawFigure(draw, { ...figure, part: "plate" }),
      });
      figureBox = figureBounds(spot);
    }
  }

  things.sort((a, b) => b.w - a.w);
  const paintFrom = performance.now();
  for (const thing of things) paintOne(thing);
  const done = performance.now();
  cost.paint += done - paintFrom;
  cost.overlay += done - now;
}

/** The player's character pictures out of the game file (a problem with them is not one for the game: the stand-in is drawn instead). */
function readCharacterFrames(rom: ArrayBuffer, game: (typeof READER_GAMES)[number] | undefined): typeof characterFrames {
  characterPictures = null;
  characterOwn = null;
  if (!game?.sprites || !game.figure || typeof OffscreenCanvas === "undefined") return null;
  try {
    const found = loadPlayerSprites(new Uint8Array(rom), game.sprites, game.figure);
    if (!found) return null;
    characterPictures = found;
    const canvases = (set: typeof found.boy) => set.map((picture) => {
      const canvas = new OffscreenCanvas(picture.width, picture.height);
      canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(picture.rgba), picture.width, picture.height), 0, 0);
      return canvas;
    });
    return { boy: canvases(found.boy), girl: canvases(found.girl) };
  } catch {
    return null;
  }
}

function step(wantDraw: boolean) {
  runFrame(wantDraw);
  pumpCries();
  // Behind the curtain (partyView.ts is driving the game's menus): once the screen is black, as many frames as fit are run at once, so the screen the player asked for is there soon.
  // Not while the fade is still going down: frames run at once would leave no moment to paint its steps (and saving, which does not fade, runs at the game's own speed).
  const until = performance.now() + HIDDEN_BURST_MS;
  // (Not when the sound goes on behind it: frames run faster than the game would make its music would jump it ahead, or pile up in the speakers.)
  while (core && !effectMask && looking?.hiding && curtain.state === "black" && performance.now() < until) runFrame(false);
}

function runFrame(wantDraw: boolean) {
  if (!core) return;
  // The trade's scene moves the game's task on between frames (tradeScene.ts), and so does a battle's (battleScene.ts): before every frame, fast forward too, for it reads the game's menus.
  scene?.next();
  battle?.next();
  // Looking at the partner's party, choosing, saving: the controller has the keys while it drives the menus, and reads the picture (which must then be drawn, shown or not).
  const lookFrame = looking && looking.active ? looking.next(uiScreen ? 0 : keys) : null;
  const draw = (wantDraw && shown) || !!lookFrame?.picture;
  const seen = draw && overlaysWanted() ? readView(peek, readerGame!) : undefined;
  const controlled = !!lookFrame?.control;
  // A Pokémon that follows has been talked to: the player is held where they are (as the game's own script holds them) until it is over, then it is the player's again.
  if (!uiScreen && talkLock.expire(gameMs())) {
    talking = null;
    suppressKeys |= keys & ((1 << BIT.a) | (1 << BIT.b));
  }
  const held = performance.now() < tradeHoldUntil || uiScreen !== null || talkLock.holds;
  const playerKeys = keys & ~suppressKeys & ~(lookFrame?.mask ?? 0);
  // No touching while one of the game's screens is up for looking or choosing: nothing on the bottom screen is needed there, and nothing should be movable by it.
  const touched = !held && !controlled && !lookFrame && touch ? touch : null;
  // The game's own sound effects (what its menus say when the controller presses them) are left out of what is heard for as long as the menus are driven unseen.
  const muting = effectMask !== 0 && !!looking?.active && looking.hiding;
  if (muting !== effectsMuted) {
    effectsMuted = muting;
    core._setSpuMute?.(muting ? effectMask : 0);
  }
  core._runFrame(draw ? 1 : 0, controlled ? lookFrame!.keys : held ? 0 : playerKeys, touched ? 1 : 0, touched?.x ?? 0, touched?.y ?? 0);
  // The keys go back to the player: what they happen to be holding is not theirs to press again.
  if (lookHadKeys && !controlled) suppressKeys = keys;
  lookHadKeys = controlled;
  statFrames += 1;
  totalFrames += 1;
  const hidden = !!looking?.active && looking.hides(draw ? core.HEAPU8.subarray(core._getSymbol(4), core._getSymbol(4) + WIDTH * HEIGHT * 4) : null);
  // The sound of the frame, always asked for (the emulator's sound queue must be emptied), and kept to be played (also in Fast Forward: it is played as fast as it comes). The sound of
  // menus the player is not shown is not played either.
  audioCarry += sampleRate / DS_FPS;
  const wanted = Math.floor(audioCarry);
  audioCarry -= wanted;
  const got = core._fillAudioBuffer(wanted);
  const now = performance.now();
  // With the game's sound effects left out of the mix behind the curtain (below), the sound goes on as the game makes it: the music does not stop for a menu. Without that (a core or a
  // game that cannot), the sound goes down over the fade of the picture and comes back with it (a cut would be heard as a click), and once it is down, hidden frames make silence.
  const fadeMs = lookSpec?.fade.ms ?? 0;
  const fading = effectMask ? { from: 1, to: 1 } : audioFade.step(hidden, 1000 / DS_FPS, fast ? fadeMs / 3 : fadeMs);
  if (audioPort && got > 0 && (!hidden || effectMask !== 0 || fading.from > 0)) {
    const block = new Int16Array(core.HEAPU8.buffer, core._getSymbol(6), got * 2).slice();
    ramp(block, fading.from, fading.to);
    // Our own sounds (the menus') are laid over after the fade, so that nothing the curtain does to the game's sound touches them.
    sfx.mixInto(block);
    audioBlocks.push(block);
  } else if (audioPort && hidden) {
    // Silence for the time that really passed (not for the frames, which run faster than that): the speakers must not run dry, or the page says the sound is breaking up.
    const length = Math.round((Math.min(100, now - soundAt) * sampleRate) / 1000);
    if (length > 0) {
      const quiet = new Int16Array(length * 2);
      // (A sound of ours that began before the curtain closed goes on to its end at its own pace, as it would for the speakers.)
      sfx.mixInto(quiet);
      audioBlocks.push(quiet);
    }
  }
  soundAt = now;
  // The 3D that goes with the picture (the core's own, or the copy of the frame before's when that was drawn too: layers.ts), and a copy of the core's for the next.
  const live = draw && overlaysWanted() ? liveLayers() : null;
  // The page does not warn of breaking sound over the stretches that are not shown.
  if (hidden !== wasHidden) {
    wasHidden = hidden;
    post({ type: "quiet" });
  }
  // What goes on the canvas: the new picture, or the one before under a fade made as the game's own are (curtain.ts). Saving only holds the picture: the game does not fade for it.
  const drawn = draw;
  const faded = curtain.step(hidden, looking?.mode === "save", performance.now(), () => (drawn ? topBrightness() : null), fast ? fadeMs / 3 : fadeMs);
  if (faded.keep) keepPicture();
  if (faded.show === "frame" && draw) {
    present(seen, overlaysWanted() ? (live ? layerKeeper.forPicture(live) : null) : undefined);
    cover(faded.black);
    lastDraw = performance.now();
    drawTimes.push(lastDraw);
    drawFrames.push(totalFrames);
    if (drawTimes.length > 120) { drawTimes.shift(); drawFrames.shift(); }
  } else if (faded.show === "held" && keptPicture && context) {
    context.drawImage(keptPicture, 0, 0);
    cover(faded.black);
  }
  layerKeeper.after(draw, live);
}

/** Whether the last frame was one the player is not shown. */
let wasHidden = false;
/** The sound's own fade, going with the curtain's (audioFade.ts): only for a game whose sound effects cannot be left out. */
const audioFade = new AudioFade();
/** The channels of the sound chip the game's sound effects are played on (effectMute.ts), 0 if they cannot be left out; and whether they are left out now. */
let effectMask = 0;
let effectsMuted = false;
/** When sound was last handed to the speakers. */
let soundAt = 0;
/** How long hidden frames may be run at a time before the worker looks at its messages again. */
const HIDDEN_BURST_MS = 70;
/** The fade over the menus driven unseen, and the picture kept under it. */
let curtain = new Curtain(null);
let keptPicture: OffscreenCanvas | null = null;

/** Keeps what is on the canvas now, to fade out from. */
function keepPicture() {
  if (!screen || typeof OffscreenCanvas === "undefined") return;
  if (!keptPicture || keptPicture.width !== screen.width || keptPicture.height !== screen.height) keptPicture = new OffscreenCanvas(screen.width, screen.height);
  keptPicture.getContext("2d")?.drawImage(screen, 0, 0);
}

function cover(black: number) {
  if (black <= 0 || !context || !screen) return;
  context.save();
  context.fillStyle = `rgba(0,0,0,${black})`;
  context.fillRect(0, 0, screen.width, screen.height);
  context.restore();
}

/** The mean brightness of the top screen of the frame just drawn (a sample of it). */
function topBrightness(): number | null {
  if (!core) return null;
  const at = core._getSymbol(4);
  const heap = core.HEAPU8;
  let total = 0;
  let count = 0;
  for (let y = 4; y < 192; y += 8) {
    for (let x = 4; x < WIDTH; x += 8) {
      const pixel = at + (y * WIDTH + x) * 4;
      total += heap[pixel] + heap[pixel + 1] + heap[pixel + 2];
      count += 3;
    }
  }
  return total / count;
}

function sendAudio() {
  if (!audioBlocks.length) return;
  const total = audioBlocks.reduce((sum, block) => sum + block.length, 0);
  const all = new Int16Array(total);
  let at = 0;
  for (const block of audioBlocks) {
    all.set(block, at);
    at += block.length;
  }
  audioBlocks = [];
  audioPort?.postMessage(all, [all.buffer]);
}

function tick() {
  scheduled = false;
  if (!running || paused || !core) return;
  const now = performance.now();
  if (fast) {
    // As fast as the computer goes, in whole pictures on the beat of the screen: the same number of frames of the game for each, so the movement is even.
    for (let i = 1; i < beat.frames; i++) step(false);
    const framesDone = performance.now();
    step(true);
    const pictureDone = performance.now();
    // While the page drives the game's menus unseen (a look at the other player's party) the time is not the game's alone (step() runs hidden frames in a burst): not learned from.
    beat.finish(now, framesDone, pictureDone, pictureDone, !looking?.active);
  } else {
    const { frames } = pacer.due(now, 8);
    for (let i = 0; i < frames; i++) step(i === frames - 1 && (scale <= 1 || now - lastDraw >= DRAW_EVERY_MS));
  }
  sendAudio();
  schedule();
}

function schedule() {
  if (!running || paused || scheduled) return;
  scheduled = true;
  if (fast) {
    const wait = beat.waitMs(performance.now());
    if (wait > 3) timer = setTimeout(tick, wait - 2);
    else loop.port2.postMessage(0);
    return;
  }
  const wait = pacer.waitMs(performance.now());
  // A timer for the long part, then the message channel (no minimum delay) for the last couple of milliseconds, so frames land on time.
  if (wait > 3) timer = setTimeout(tick, wait - 2);
  else loop.port2.postMessage(0);
}

function restartPacing() {
  clearTimeout(timer);
  scheduled = false;
  beat.reset();
  pacer = new Pacer(performance.now(), scale);
  schedule();
}

// The game's save -------------------------------------------------------------------------

function currentSave(): Uint8Array | null {
  if (!core) return null;
  const size = core._savGetSize();
  if (size <= 0) return null;
  const at = core._savGetPointer(0);
  return core.HEAPU8.slice(at, at + size);
}

function watchSave() {
  if (!core) return;
  if (core._savUpdateChangeFlag()) saveDirtyAt = performance.now();
  if (saveDirtyAt && performance.now() - saveDirtyAt >= SAVE_QUIET_MS) {
    saveDirtyAt = 0;
    const bytes = currentSave();
    if (bytes) post({ type: "save", bytes, at: Date.now() }, [bytes.buffer]);
  }
}

// Save states -----------------------------------------------------------------------------
// A snapshot is the whole machine (emulator/stubs.cpp): the core makes it in about ten milliseconds, about eleven megabytes; squeezing it to two takes a tenth of a second, so
// that is not done here (it held the game for six or seven frames of every automatic save) but on a thread of its own, once this has handed the snapshot over (see squeeze.ts).

/** What the game was a moment before the last state was put back, as the core makes it (not packed), for undoing. */
let undo: Uint8Array | null = null;

function snapshot(): Uint8Array | null {
  if (!core) return null;
  // A copy of the game must never hold the other player's party (partyView.ts): put back later, by Undo say, it would be the player's own. So a look is ended first, which puts
  // their own party back. (A state taken for keeping is refused before it gets here, see takeState: only loading and undoing end a look.)
  if (looking?.swapped) looking.abort("A save state was loaded, so their POKéMON were put away.");
  const size = core._stateSave(0);
  if (size <= 0) return null;
  // The pointer, then the memory: the core's memory may have grown while it made the snapshot.
  const at = core._stateGetPointer(0);
  return core.HEAPU8.slice(at, at + size);
}

function restore(raw: Uint8Array): boolean {
  if (!core) return false;
  // The whole game is replaced. Whatever was being driven or shown is ended first, so that the page that asked for it hears (a menu left waiting for a screen that will never close).
  looking?.abort("A save state was loaded.");
  looking?.forget();
  curtain.reset();
  audioFade.reset();
  if (scene?.active) {
    scene.forget();
    post({ type: "tradeSceneDone", ticket: sceneTicket, ok: false, why: "A save state was loaded.", species: null, changed: false });
  }
  // (The partner's page is told, and neither game goes on with it: this is not put back to where the battle began, the game is replaced.)
  battleDrop("A save state was loaded.", true);
  const at = core._stateGetPointer(raw.length);
  core.HEAPU8.set(raw, at);
  return core._stateLoad(raw.length) === 1;
}

/** A JPEG of the two screens as they are now, side by side (the top one left), small enough to list a dozen states. The screens are drawn before anything is waited for, so
 *  the picture is of this moment. */
function pictureOfScreens(): Promise<Blob | null> {
  if (!core || typeof OffscreenCanvas === "undefined") return Promise.resolve(null);
  const canvas = new OffscreenCanvas(WIDTH * 2, HEIGHT / 2);
  const draw = canvas.getContext("2d");
  if (!draw) return Promise.resolve(null);
  const image = new ImageData(new Uint8ClampedArray(core.HEAPU8.buffer as ArrayBuffer, core._getSymbol(4), WIDTH * HEIGHT * 4), WIDTH, HEIGHT);
  draw.putImageData(image, 0, 0, 0, 0, WIDTH, HEIGHT / 2);
  draw.putImageData(image, WIDTH, -HEIGHT / 2, 0, HEIGHT / 2, WIDTH, HEIGHT / 2);
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.72 }).catch(() => null);
}

async function takeState(ticket: number, picture: boolean) {
  // Never a state of a game that holds the other player's party: it would bring it back as the player's.
  if (looking?.swapped || sceneUp()) {
    // (Nor in the middle of a trade's scene or a battle: a state of it could not be carried on from.)
    post({ type: "state", ticket, bytes: null, picture: null, at: Date.now(), saveHash: null });
    return;
  }
  const raw = snapshot();
  const at = Date.now();
  if (!raw) {
    post({ type: "state", ticket, bytes: null, picture: null, at, saveHash: null });
    return;
  }
  // The game's save as it is in this snapshot: the state brings it back, so it has to be told apart from the save kept apart (see resumableState).
  const kept = currentSave();
  const saveHash = kept ? hashBytes(kept) : null;
  const shot = picture ? pictureOfScreens() : Promise.resolve(null);
  // Not packed here: that would hold the game for a tenth of a second. The page has it packed on a thread of its own (squeeze.ts).
  const screens = await shot;
  post({ type: "state", ticket, bytes: raw, picture: screens, at, saveHash }, [raw.buffer as ArrayBuffer]);
}

/** After the game was put back: what was about to be played is stale, and the screen should show where the game now is, also while it is paused. */
function afterRestore() {
  audioBlocks = [];
  audioCarry = 0;
  step(true);
  audioBlocks = [];
  if (running && !paused) restartPacing();
}

async function putStateBack(ticket: number, bytes: Uint8Array) {
  // Not in a battle with the partner (from its start to the game being back on the field): it would be left half-played, the other page waiting, and Undo would bring back a game
  // that nothing steers.
  if (battleRun) { post({ type: "stateLoaded", ticket, ok: false, canUndo: !!undo }); return; }
  const raw = await unpackState(bytes);
  const before = raw && core ? snapshot() : null;
  if (!raw || !before || !restore(raw)) {
    // A state the core refused at its header leaves the game as it was; one that failed later leaves it reset, so put back what it was.
    if (before) restore(before);
    post({ type: "stateLoaded", ticket, ok: false, canUndo: !!undo });
    return;
  }
  undo = before;
  afterRestore();
  post({ type: "stateLoaded", ticket, ok: true, canUndo: true });
}

function undoLoad(ticket: number) {
  if (battleRun) { post({ type: "stateLoaded", ticket, ok: false, canUndo: !!undo }); return; }
  const back = undo;
  const now = back ? snapshot() : null;
  if (!back || !restore(back)) {
    if (now) restore(now);
    post({ type: "stateLoaded", ticket, ok: false, canUndo: !!undo });
    return;
  }
  // Undoing is itself undone by doing it again.
  undo = now;
  afterRestore();
  post({ type: "stateLoaded", ticket, ok: true, canUndo: !!undo });
}

// Reading the game for the tracker ---------------------------------------------------------

function startUplink(who: string) {
  const uploader = createUploader(who, "emulator");
  const sync = createSync({ send: uploader.send, hash: uploader.hash });
  const positions = new PositionQueue();
  const reader = new GameReader(peek, READER_GAMES);
  let state: string | null = null;
  let lastPosition: string | null = null;
  let lastPositionAt = 0;
  let lastStatus = "";
  let stopped = false;

  // The game, about every three seconds (the script's pace). Nothing is sent for a game the tracker has no table for, or while the game is paused.
  const snapshots = setInterval(async () => {
    if (paused || !core || looking?.swapped) return;
    const reading = reader.snapshot();
    if (!reading || reading.state === "wrong_game") return;
    state = reading.state;
    await sync.observe(reading.text, Date.now());
  }, 3000);
  // The player's position, twice a second, sent when it changes (and every few seconds if it does not, so the partner sees the player is still there).
  const steps = setInterval(() => {
    // Down the live line when it is up (see startRoom); this is the way for when it is not.
    if (paused || !core || room?.connected) return;
    const text = reader.position();
    const now = Date.now();
    if (text && (text !== lastPosition || now - lastPositionAt >= 4000)) {
      lastPosition = text;
      lastPositionAt = now;
      positions.add(text, now);
      void positions.flush(uploader.sendPosition);
    }
  }, 500);
  // What the site has heard: uploads and heartbeats go from here, one at a time.
  (async function poll() {
    while (!stopped) {
      await sync.tick(Date.now()).catch(() => undefined);
      const status = sync.status(Date.now());
      const key = JSON.stringify([status.hasFile, status.pending, status.problem, state]);
      if (key !== lastStatus) {
        lastStatus = key;
        post({ type: "uplink", status, state });
      }
      await new Promise((done) => setTimeout(done, 500));
    }
  })();
  // The first reading as soon as the game has had a moment to start.
  setTimeout(() => void (async () => {
    const reading = core && !looking?.swapped && reader.snapshot();
    if (reading && reading.state !== "wrong_game") {
      state = reading.state;
      await sync.observe(reading.text, Date.now());
    }
  })(), 1500);

  stopUplink = () => {
    stopped = true;
    clearInterval(snapshots);
    clearInterval(steps);
  };
}

// Messages ---------------------------------------------------------------------------------

async function init(message: InitMessage) {
  audioPort = message.audioPort;
  sampleRate = message.sampleRate;
  sfx = new SfxMixer(sampleRate);
  player = message.player;
  roomUrl = message.roomUrl;
  screen = message.canvas;
  factor = 1;
  message.canvas.width = WIDTH;
  message.canvas.height = HEIGHT;
  context = message.canvas.getContext("2d", { alpha: false });
  if (!context) {
    post({ type: "failed", code: -3 });
    return;
  }
  // The core's start-up calls a function the page is meant to provide; there is nothing for it to do here.
  (globalThis as { wasmReady?: () => void }).wasmReady = () => undefined;
  const { default: create } = await import(/* @vite-ignore */ message.coreUrl);
  core = (await create({ print: () => undefined, printErr: () => undefined })) as Core;
  core._setSampleRate(sampleRate);
  post({ type: "ready" });
}

async function load(rom: ArrayBuffer, save: Uint8Array | null, state: Uint8Array | null) {
  if (!core) return;
  const info = describeRom(new Uint8Array(rom, 0, Math.min(rom.byteLength, 0x200)), rom.byteLength);
  const game = findGame(READER_GAMES, info?.code) ?? undefined;
  // Playing together in the game reads its camera and writes into its memory, so it is on only for a program it was checked on: a hack that keeps the game's code keeps things
  // elsewhere. Such a game is still played and tracked. (Worked out first, so nothing below waits between the game starting and running.)
  const print = game ? await programPrint(new Uint8Array(rom)) : null;
  const together = game && print && game.programs.includes(print) ? game : undefined;
  // Say why in the console, so that a file of another version or a hack can be tried without a terminal: its print is what `tools/rom_probe.py ROM program` shows.
  if (game && !together) {
    console.info(print
      ? `[soul link] Playing together is off: this game file's program is ${print}, which is not on the checked list (tools/data/reader_*.json, "programs"). The add-multiplayer skill says how to check it and add it.`
      : globalThis.crypto?.subtle
        ? "[soul link] Playing together is off: this game file is too short to fingerprint."
        : "[soul link] Playing together is off: this page cannot fingerprint the game (browsers only hash on https or on 127.0.0.1, not on another address).");
  }
  // The pointer first, then the memory: asking for room can make the core's memory grow, which replaces the view of it (an old one stops working).
  const romAt = core._prepareRomBuffer(rom.byteLength);
  core.HEAPU8.set(new Uint8Array(rom), romAt);
  // The save goes in before the game starts: the core reads it as the game's backup memory when the ROM is loaded.
  if (save) {
    const saveAt = core._savGetPointer(save.length);
    core.HEAPU8.set(save, saveAt);
  }
  const result = core._loadROM(rom.byteLength);
  if (result !== 0) {
    post({ type: "failed", code: result });
    return;
  }
  // Starting from a state: it brings the game's own save with it, so the one given above is only for a game that fails to take it.
  if (state) {
    const raw = await unpackState(state);
    const ok = !!raw && restore(raw);
    post({ type: "stateLoaded", ticket: 0, ok, canUndo: false });
    if (!ok) return;
  }
  readerGame = together;
  lookSpec = together?.look ?? null;
  uiStyle = together?.uiStyle ?? null;
  figureSpec = together?.figure ?? null;
  followersAllowed = !!together?.followers;
  ownFollowerAllowed = together?.ownFollower ?? true;
  // A game with following Pokémon of its own gets none of ours: neither player's is drawn, whatever the page asks.
  if (!followersAllowed) followersShown = false;
  talkLock = new TalkLock(lookSpec?.talk ?? null);
  curtain = new Curtain(lookSpec?.fade ?? null);
  try { personal = together?.personal ? readPersonal(new Uint8Array(rom), together.personal) : null; } catch { personal = null; }
  setOpenWorld(together?.openWorld ?? []);
  characterFrames = readCharacterFrames(rom, together);
  iconSet = null;
  iconCanvases.clear();
  menuLook = null;
  // The menus' sounds are the game's own, drawn from its sound archive now (a hitch while the game is running would be heard); a game without them gets tones.
  try { sfx.useGameSounds(together?.sounds ? loadSounds(new Uint8Array(rom), together.sounds, sampleRate) : null); } catch { sfx.useGameSounds(null); }
  effectsMuted = false;
  core._setSpuMute?.(0);
  try { effectMask = together?.sounds && core._setSpuMute ? effectChannels(new Uint8Array(rom), together.sounds) : 0; } catch { effectMask = 0; }
  // The archive is kept (a copy: the game file itself is let go of) for the cries.
  cryArchive = null;
  cries.clear();
  cryJobs.length = 0;
  crySequence = together?.sounds?.cry ?? "";
  try {
    const file = crySequence && together?.sounds ? findRomFile(new Uint8Array(rom), together.sounds.archive) : null;
    if (file) cryArchive = new Sdat(file.slice());
  } catch { cryArchive = null; }
  if (together?.menuArt && typeof OffscreenCanvas !== "undefined") {
    try {
      const art = loadMenuArt(new Uint8Array(rom), together.menuArt);
      menuLook = art && menuPictures(art, (picture) => {
        const canvas = new OffscreenCanvas(picture.width, picture.height);
        canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(picture.rgba), picture.width, picture.height), 0, 0);
        return canvas;
      });
    } catch { menuLook = null; }
  }
  lettering = pixelLettering;
  if (together?.font && typeof OffscreenCanvas !== "undefined") {
    try { lettering = GameFont.load(new Uint8Array(rom), together.font) ?? pixelLettering; } catch { lettering = pixelLettering; }
  }
  if (together?.icons && typeof OffscreenCanvas !== "undefined") {
    try { iconSet = loadIcons(new Uint8Array(rom), together.icons); } catch { iconSet = null; }
  }
  post({ type: "loaded", title: info?.title ?? "", code: info?.code ?? "", tracked: !!game, together: !!together, followers: followersAllowed, ownFollower: followersAllowed && ownFollowerAllowed });
  running = true;
  statSince = performance.now();
  restartPacing();
  intervals.push(setInterval(watchSave, 500), setInterval(reportStats, 500));
  // Every write into the game goes through this reader: without it nothing is traded, shown or met.
  ownReader = together ? new GameReader(peek, READER_GAMES) : null;
  lastParty = "";
  gameScreen = null;
  screenWatch.forget();
  if (together) intervals.push(setInterval(watchParty, PARTY_EVERY_MS), setInterval(watchScreen, SCREEN_EVERY_MS));
  if (game) startRoom();
  if (player && game) startUplink(player);
}

// Trading (docs/MULTIPLAYER_PLAN.md, Phase 3; the writes are in tradeStorage.ts) -----------------------

const fromHex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));

/** The player's party as the game keeps it now (each Pokémon as 236 bytes; none while it cannot be read). */
function partyMons(layout: Layout): Uint8Array[] {
  const header = memory.read(layout.partyHeader, 8);
  if (!header) return [];
  const count = (header[4] | (header[5] << 8) | (header[6] << 16) | (header[7] << 24)) >>> 0;
  const mons: Uint8Array[] = [];
  for (let slot = 0; slot < Math.min(count, layout.partySlots); slot++) {
    const mon = memory.read(layout.party + slot * PARTY_SIZE, PARTY_SIZE);
    if (mon) mons.push(mon);
  }
  return mons;
}

/** A boxed Pokémon (136 bytes) as a whole party Pokémon, the way the game makes it when it is taken out of the box (partyForm.ts). */
function partyFormFor(layout: Layout, raw: Uint8Array): { ok: true; party: Uint8Array } | { ok: false; why: string } {
  if (!personal) return { ok: false, why: "This game's own data on its Pokémon could not be read." };
  const keepsakes = blankKeepsakes(partyMons(layout));
  if (!keepsakes) return { ok: false, why: "The game's own empty mail could not be found in your party." };
  const made = partyFormOf(raw, personal, keepsakes);
  return made.ok ? { ok: true, party: made.party } : { ok: false, why: made.why };
}
const memory: Ram = {
  read: (address, length) => { const raw = peek(address, length); return raw ? raw.slice() : null; },
  write: (address, bytes) => {
    const offset = address - RAM_START;
    if (!core || offset < 0 || offset + bytes.length > RAM_BYTES) return false;
    core.HEAPU8.set(bytes, core._getSymbol(7) + offset);
    return true;
  },
};

/** The trade's place in the game's memory, and the reader that says whether the game is in a state for it; null when this is not a game with trading (or a title screen). */
function tradeGround() {
  const base = ownReader?.saveBase();
  const layout = base ? layoutFor(base.game, base.save) : null;
  return ownReader && layout ? { reader: ownReader, layout } : null;
}

/** What the party was when it was last told to the page (as text, to see a change). */
let lastParty = "";

/** The Pokémon that follows is read from the game's memory here, a few times a second, not waited for from the site (which hears of a party change in seconds): the page is told the
 *  moment the one in front changes, and which others are in the party so that their pictures are ready. Cheap: a few words of memory and a Pokémon or six. */
function watchParty() {
  // Not while the other player's party is in the game's memory: it is not the player's.
  if (paused || !core || looking?.swapped) return;
  const ground = tradeGround();
  if (!ground) return;
  const look = partyLook(memory, ground.layout);
  if (!look) return;
  const text = `${look.lead}|${look.species.join(",")}`;
  if (text === lastParty) return;
  lastParty = text;
  post({ type: "party", species: look.species, lead: look.lead });
}

function tradeList(ticket: number) {
  const ground = tradeGround();
  const mons = ground ? ownedPokemon(memory, ground.layout).map((one) => ({ key: one.mon.key, spot: one.spot, hex: toHex(one.raw) })) : [];
  post({ type: "tradeOwned", ticket, idle: !!ground?.reader.fieldIdle(), mons });
}

/** The last trade written, kept for the scene that shows it (tradeScene.ts): what went and what came, as 236 bytes, the other player's trainer block and the party slot. */
let lastTrade: { spot: Spot; slot: number; sent: Uint8Array; received: Uint8Array; trainer: Uint8Array } | null = null;
/** The game's own trade animation and evolution, while it plays. */
let scene: TradeScene | null = null;

function tradeTerms(terms: TradeTerms) {
  return { give: { spot: terms.give.spot, raw: fromHex(terms.give.hex) }, received: asReceived(fromHex(terms.incoming)), trainer: fromHex(terms.trainer) };
}

function tradeCheck(ticket: number, terms: TradeTerms) {
  const answer = (ok: boolean, why: string) => post({ type: "tradeChecked", ticket, ok, why });
  const ground = tradeGround();
  if (!ground) return answer(false, "this game cannot trade");
  if (!ground.reader.fieldIdle()) return answer(false, "close the menu and stand in the game first");
  const { give, received } = tradeTerms(terms);
  if (!received) return answer(false, "what was sent is not a whole Pokémon");
  const result = checkTrade(memory, ground.layout, give, received.raw, personal);
  // One going into a box is shown to the game as the whole Pokémon it makes of it: that must be possible before anything is written.
  if (result.ok && give.spot.kind === "box") {
    const whole = partyFormFor(ground.layout, received.raw.subarray(0, BOX_SIZE));
    if (!whole.ok) return answer(false, whole.why);
  }
  // Held from now: the player's keys do not reach the game until the trade is written or called off.
  if (result.ok) tradeHoldUntil = performance.now() + TRADE_HOLD_MS;
  answer(result.ok, result.ok ? "" : result.why);
}

/** Writes the player's Pokédex, when this game's table says where it is. */
function registerInPokedex(species: number, female: boolean) {
  const base = ownReader?.saveBase();
  if (base?.game.scene) registerCaught(memory, base.save + base.game.scene.pokedex, species, female);
}

function tradeApply(ticket: number, terms: TradeTerms) {
  const ground = tradeGround();
  const failed = (why: string) => { tradeHoldUntil = 0; post({ type: "tradeApplied", ticket, ok: false, why, gave: null, got: null }); };
  if (!ground) return failed("this game cannot trade");
  if (!ground.reader.fieldIdle()) return failed("the game was not in a state to trade");
  const { give, received, trainer } = tradeTerms(terms);
  if (!received) return failed("what was sent is not a whole Pokémon");
  // What the game was a moment ago, to go back to if the other player's game could not take its half.
  tradeUndo = snapshot();
  // What goes away, as the whole Pokémon the game's animation needs: a party Pokémon as it is, one from a box as the game makes it when it is taken out.
  const goes = give.spot.kind === "party" ? memory.read(ground.layout.party + give.spot.slot * PARTY_SIZE, PARTY_SIZE) : null;
  const sentForm = goes ? { ok: true as const, party: goes } : partyFormFor(ground.layout, give.raw);
  const result = applyTrade(memory, ground.layout, give, received.raw, personal);
  tradeHoldUntil = 0;
  if (!result.ok || !sentForm.ok) {
    tradeUndo = null;
    return failed(result.ok ? (sentForm.ok ? "the party could not be read" : sentForm.why) : result.why);
  }
  // As the game does for a Pokémon that arrives: into the Pokédex.
  if (!received.isEgg) registerInPokedex(received.species, received.female);
  // What comes, for the scene: as written for a party place; for a box slot, made whole here from its box form (what the other page sent beyond that is not used).
  const arrived = give.spot.kind === "box" ? partyFormFor(ground.layout, received.raw.subarray(0, BOX_SIZE)) : { ok: true as const, party: received.raw };
  lastTrade = { spot: result.spot, slot: result.slot, sent: sentForm.party, received: arrived.ok ? arrived.party : received.raw, trainer };
  post({ type: "tradeApplied", ticket, ok: true, why: "", gave: result.gave.key, got: result.got.key });
}

function tradeRollback(ticket: number) {
  const back = tradeUndo;
  tradeUndo = null;
  tradeHoldUntil = 0;
  lastTrade = null;
  const ok = !!back && restore(back);
  if (ok) afterRestore();
  post({ type: "tradeRolledBack", ticket, ok });
}

/** Runs `then` once the player stands in the field with nothing open (a menu opened at the wrong moment must not lose the trade its scene), or `gaveUp` after a minute. */
function whenOnField(then: () => void, gaveUp: () => void, since = performance.now()) {
  if (core && !scene?.active && !battle?.active && !looking?.active && ownReader?.fieldIdle()) return then();
  if (!core || performance.now() - since > 60_000) return gaveUp();
  setTimeout(() => whenOnField(then, gaveUp, since), 200);
}

/** The number the page's request for the scene came with. */
let sceneTicket = 0;

/** The game's trade animation, and its trade evolution, for the trade just written. The Pokémon that comes out (evolved, if it did) takes the received one's place. */
function tradeShowScene(ticket: number) {
  sceneTicket = ticket;
  whenOnField(() => playScene(ticket), () => post({ type: "tradeSceneDone", ticket, ok: false, why: "The game was not free to show the trade.", species: null, changed: false }));
}

function playScene(ticket: number) {
  const answer = (ok: boolean, why: string, species: number | null = null, changed = false) => post({ type: "tradeSceneDone", ticket, ok, why, species, changed });
  const base = ownReader?.saveBase();
  const host = lookHost();
  const table = base?.game.scene;
  const trade = base?.game.trade;
  const spec = base?.game.position;
  const played = lastTrade;
  if (!base || !host || !table || !trade || !spec || !played) return answer(false, "This game cannot show the trade.");
  if (sceneUp() || looking?.active) return answer(false, "The game is busy.");
  scene = new TradeScene(memory, { ...table, fieldTask: trade.field_task }, () => {
    const pointer = wordAt(base.game.basePointer);
    return pointer ? wordAt(pointer + spec.field_system) : null;
  });
  // The sky behind the animation, by the clock as the game has it: day, evening from five, night from eight until four.
  const hour = new Date().getHours();
  const background = hour >= 20 || hour < 4 ? 2 : hour >= 17 ? 1 : 0;
  const started = scene.begin({ sent: played.sent, received: played.received, trainer: played.trainer, background }, (after) => {
    const ground = tradeGround();
    const kept = !ground ? null : played.spot.kind === "box"
      ? (personal ? keepShownInBox(memory, ground.layout, played.spot, played.received, after, personal) : null)
      : keepShown(memory, ground.layout, played.slot, played.received, after);
    if (kept?.evolved) registerInPokedex(kept.species, asReceived(after)?.female ?? false);
    lastTrade = null;
    // Changed (it evolved, or learned a move): worth saving again.
    answer(true, "", kept?.species ?? null, !!kept && after.some((byte, i) => byte !== played.received[i]));
  });
  if (!started.ok) answer(false, started.why);
}

/** Saves the game through its own menu, as the game saves after a trade. */
function tradeSave(ticket: number) {
  const answer = (ok: boolean, why: string) => post({ type: "tradeSaved", ticket, ok, why });
  whenOnField(() => {
    const host = lookHost();
    if (!host) return answer(false, "The game could not be saved now.");
    const before = currentSave();
    const was = before ? hashBytes(before) : null;
    looking = new LookController(host);
    const started = looking.save((done) => {
      // Believed only when the game's save memory really changed.
      const after = currentSave();
      const changed = !!after && hashBytes(after) !== was;
      answer(done.ok && changed, done.ok ? (changed ? "" : "The game did not write its save.") : done.why);
    });
    if (!started.ok) answer(false, started.why);
  }, () => answer(false, "The game could not be saved now."));
}

/** What the player would offer from a party place: all the server and the partner's page need. Null if it cannot be read. */
function offerOf(place: number): TradeOffer | null {
  const ground = tradeGround();
  const base = ownReader?.saveBase();
  const trainerAt = base?.game.fields.trainer;
  if (!ground || !base || !trainerAt) return null;
  const party = memory.read(ground.layout.party + place * PARTY_SIZE, PARTY_SIZE);
  const trainer = memory.read(base.save + trainerAt[0], trainerAt[1]);
  const read = party ? readBoxMon(party.subarray(0, BOX_SIZE)) : null;
  if (!party || !trainer || !read || read.kind !== "mon") return null;
  return { spot: { kind: "party", slot: place }, hex: toHex(party.subarray(0, BOX_SIZE)), party: toHex(party), trainer: toHex(trainer), key: read.mon.key, species: read.mon.species, egg: read.mon.isEgg };
}

/** What the player would offer from a place in a PC box: the Pokémon made whole as the game makes it when it is taken out of the box (the server and the partner's page get its party form). */
function offerOfBox(box: number, slot: number): { offer: TradeOffer | null; why: string } {
  const ground = tradeGround();
  const base = ownReader?.saveBase();
  const trainerAt = base?.game.fields.trainer;
  if (!ground || !base || !trainerAt) return { offer: null, why: "This game cannot trade." };
  if (!ground.reader.fieldIdle()) return { offer: null, why: "Stand in the game with nothing open to trade." };
  const spot: Spot = { kind: "box", box, slot };
  if (!Number.isInteger(box) || !Number.isInteger(slot) || box < 0 || box >= ground.layout.boxes || slot < 0 || slot >= ground.layout.slotsPerBox) return { offer: null, why: "That is not a place in a box." };
  const raw = readSpot(memory, ground.layout, spot);
  const read = raw ? readBoxMon(raw) : null;
  if (!raw || !read || read.kind !== "mon") return { offer: null, why: "There is no POKéMON there." };
  const whole = partyFormFor(ground.layout, raw);
  if (!whole.ok) return { offer: null, why: whole.why };
  const trainer = memory.read(base.save + trainerAt[0], trainerAt[1]);
  if (!trainer) return { offer: null, why: "Your game could not be read." };
  return { offer: { spot, hex: toHex(raw), party: toHex(whole.party), trainer: toHex(trainer), key: read.mon.key, species: read.mon.species, egg: read.mon.isEgg }, why: "" };
}

/** Opens the player's own party screen for them to choose what to trade (partyView.ts "choose"): A on a Pokémon tells the page, which asks what to do with it. */
function tradeChoose(ticket: number) {
  const answer = (ok: boolean, why: string) => post({ type: "tradeChoosing", ticket, ok, why });
  const host = lookHost();
  if (!host) return answer(false, "This game cannot trade.");
  if (looking?.active || sceneUp()) return answer(false, "The game is busy.");
  looking = new LookController(host);
  const started = looking.choose(
    (place) => post({ type: "tradePick", place, offer: offerOf(place) }),
    (done) => post({ type: "tradeChosen", ok: done.ok, why: done.why, offer: done.picked === undefined ? null : offerOf(done.picked) }),
  );
  answer(started.ok, started.why);
}

/** The partner's offered Pokémon in the game's own summary screen (a party of one, shown and put away as their party is). */
function tradeShowOffer(ticket: number, party: string) {
  const answer = (ok: boolean, why: string) => post({ type: "lookAsked", ticket, ok, why });
  const host = lookHost();
  if (!host || looking?.active || sceneUp()) return answer(false, "The game is busy.");
  const mon = fromHex(party);
  const one = new Uint8Array(1 + mon.length);
  one[0] = 1;
  one.set(mon, 1);
  looking = new LookController(host);
  const started = looking.begin(one, (done) => post({ type: "lookEnded", ok: done.ok, why: done.why }), { summary: true });
  answer(started.ok, started.why);
}

// Battling the partner (docs/MULTIPLAYER_PLAN.md, Phase 4; battleScene.ts, battleParty.ts, tracker/battles.py) ------------------------------------------

/** The game's own battle, while it is played (it points the game's trainer-battle task at data and carries the partner's answers into the battle's message ring). */
let battle: BattleScene | null = null;
/** The battle the site started, from its `start` until the game is on the field again: its number, the game as it was just before it began (to put back when it cannot go on), the
 *  partner's answers that came before the scene began, and whether the game has its result (from then on a call-off no longer puts the game back: it carries on to the map). */
let battleRun: { id: number; mine: number; undo: Uint8Array | null; pending: { ask: number; word: number }[]; ended: boolean } | null = null;
/** The turn clock of the battle that is being played (battleClock.ts), and the timer that looks at it once a second (not in the frame loop: a paused game must run out too). */
let battleClock: TurnClock | null = null;
let battleTimer: ReturnType<typeof setInterval> | null = null;

function battleClockStop() {
  battleClock?.stop();
  battleClock = null;
  if (battleTimer) clearInterval(battleTimer);
  battleTimer = null;
}

/** What the turn clock shows over the game now: the player's own time while they are choosing, else the partner's while they are waited for; null when nobody is. */
function battleClockNow(): ClockPlate | null {
  const shown = battleRun && !battleRun.ended ? battleClock?.shown(performance.now()) : null;
  if (!shown) return null;
  return { label: shown.side === "own" ? "Your move" : `${partnerName || "Partner"}'s move`, time: clockText(shown.seconds) };
}

/** The words for a call-off that came from a turn running out (null for any other reason). */
const turnText = (code: string, mine: number) => turnWhy(code, mine)?.replace("{partner}", partnerName || "Your partner") ?? null;

/** Once a second: a side whose time is out calls the battle off for both (the player's own page at 0, the partner's page a few seconds later for a side that has not), and the game is put back. */
function battleTick(id: number) {
  const run = battleRun;
  if (!run || run.id !== id || run.ended || !battleClock) return;
  const side = battleClock.expired(performance.now());
  if (!side) {
    if (paused && battleClock.shown(performance.now())) present();
    return;
  }
  const code = TURN_CODE + (side === "own" ? run.mine : 1 - run.mine);
  battleUndo(turnText(code, run.mine) ?? "The battle took too long, so it was called off.", true, code);
}

/** Whether a scene of ours has the game (the trade's animation, or a battle from its start until its end): nothing else is begun, no state is kept. */
const sceneUp = () => !!scene?.active || !!battleRun;

const fieldSystemOf = (): number | null => {
  const base = ownReader?.saveBase();
  const pointer = base ? wordAt(base.game.basePointer) : null;
  return pointer && base?.game.position ? wordAt(pointer + base.game.position.field_system) : null;
};

/** Why this game cannot battle the partner right now (words for the player), or "" when it can. */
function battleWhyNot(): string {
  const base = ownReader?.saveBase();
  const game = base?.game;
  if (!core || !base || !game?.battle || !game.scene || !game.trade || !game.position || !appTableOf(game.screens)) return "This game cannot battle.";
  if (!personal) return "This game's own data on its Pokémon could not be read.";
  if (!BattleScene.supported(memory, game.battle, { ...game.scene, fieldTask: game.trade.field_task })) return "This game file cannot battle.";
  if (battleRun) return "A battle is already being set up or played.";
  if (sceneUp() || looking?.active || performance.now() < tradeHoldUntil) return "The game is busy.";
  if (!ownReader?.fieldIdle()) return "Stand in the game with nothing open to battle.";
  return "";
}

/** The player's challenge, or their taking of the partner's: their party and trainer block go up the line (the site checks them, and starts the battle for both when it is taken). */
function battleOffer(ticket: number, what: "challenge" | "accept", number?: number) {
  const answer = (ok: boolean, why: string) => post({ type: "battleOffered", ticket, ok, why });
  const why = battleWhyNot();
  if (why) return answer(false, why);
  const ground = tradeGround();
  const base = ownReader?.saveBase();
  const trainerAt = base?.game.fields.trainer;
  if (!ground || !base || !trainerAt || !personal || !room?.connected) return answer(false, "The line to your partner is not up.");
  const team = ownTeam(partyMons(ground.layout), personal);
  if (!team.ok) return answer(false, team.why);
  const trainer = memory.read(base.save + trainerAt[0], TRAINER_BYTES);
  if (!trainer) return answer(false, "Your game could not be read.");
  const sent = room.sendBattle({ what, party: toHex(team.team), trainer: toHex(trainer), ...(what === "accept" && number !== undefined ? { battle: number } : {}) });
  answer(sent, sent ? "" : "The line to your partner is not up.");
}

/** The battle is over for this page without the game being touched: the scene is let go (it steers nothing any more), the partner's page is told unless it said so, and the player hears. */
function battleDrop(why: string, tell: boolean, wire = why) {
  const run = battleRun;
  if (!run) return;
  battleRun = null;
  battleClockStop();
  battle?.forget();
  battle = null;
  // `wire` is what goes up the line (a code the other page words for itself), `why` what this player is told.
  if (tell && !run.ended) room?.sendBattle({ what: "abort", battle: run.id, why: wire });
  post({ type: "battleEnded", battle: run.id, ok: false, why });
}

/** The battle cannot go on: as `battleDrop`, and the game is put back to the moment before it began (the field is alive again and the save the same). */
function battleUndo(why: string, tell: boolean, wire = why) {
  const back = battleRun?.undo ?? null;
  battleDrop(why, tell, wire);
  if (back && restore(back)) afterRestore();
}

/** Put off to after the frame being run (the scene's events come from inside it, and the game must not be replaced in the middle of a frame). */
const afterFrame = (run: () => void) => { setTimeout(run, 0); };

function onBattleEvent(id: number, event: BattleEvent) {
  const run = battleRun;
  if (!run || run.id !== id) return;
  // A step that did not go leaves the partner's game waiting for it for ever: the battle cannot go on.
  const said = (step: Record<string, unknown>) => {
    if (!room?.sendBattle({ ...step, battle: id })) afterFrame(() => { if (battleRun?.id === id && !battleRun.ended) battleUndo("The line to your partner broke.", false); });
  };
  if (event.kind === "answer") said({ what: "answer", ask: event.ask, word: event.word });
  else if (event.kind === "check") said({ what: "check", battler: event.battler, ask: event.ask, hash: event.hash });
  else if (event.kind === "asked") battleClock?.asked(event.mine ? "own" : "their", performance.now());
  else if (event.kind === "decided") battleClock?.decided(event.mine ? "own" : "their", event.final, performance.now());
  else if (event.kind === "ended") { run.ended = true; battleClockStop(); said({ what: "over" }); }
  else if (event.kind === "done") {
    battleClockStop();
    battleRun = null;
    battle = null;
    post({ type: "battleEnded", battle: id, ok: true, why: "" });
  } else if (event.kind === "failed") afterFrame(() => { if (battleRun?.id === id) battleUndo(event.why, true); });
}

/** Starts the game's battle (the player is on the field with nothing open, or `whenOnField` waited for it). */
function battleBegin(id: number, setup: BattleSetup) {
  const run = battleRun;
  if (!run || run.id !== id) return;
  const base = ownReader?.saveBase();
  const game = base?.game;
  const app = appTableOf(game?.screens);
  if (!base || !game?.battle || !game.scene || !game.trade || !game.position || !app) return battleDrop("This game cannot battle.", true);
  // Our menus are gone from the screen, and the keys and touches are the game's.
  if (uiScreen) { uiScreen = null; talking = null; talkLock.closed(); suppressKeys = keys; }
  run.undo = snapshot();
  if (!run.undo) return battleDrop("The game could not be kept to go back to.", true);
  battle = new BattleScene(memory, game.battle, { ...game.scene, fieldTask: game.trade.field_task }, app, fieldSystemOf);
  const started = battle.begin(setup, (event) => onBattleEvent(id, event));
  if (!started.ok) return battleDrop(started.why, true);
  // The guest is timed first and the host after (battleClock.ts says why): on the guest's page the player's own side comes first, on the host's the partner's.
  battleClock = new TurnClock(undefined, undefined, run.mine === 1 ? ["own", "their"] : ["their", "own"]);
  battleTimer = setInterval(() => battleTick(id), 1000);
  post({ type: "battleBegan", battle: id });
  for (const word of run.pending.splice(0)) battle.partnerAnswered(word.ask, word.word);
}

/** The site's one start for the battle, the same for both pages: everything the other page sent is checked whole before the game is given any of it. */
function battleStart(message: Record<string, unknown>) {
  const id = message.battle;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1) return;
  const refuse = (why: string) => { room?.sendBattle({ what: "abort", battle: id, why }); post({ type: "battleEnded", battle: id, ok: false, why }); };
  if (battleRun) return refuse("A battle is already being set up or played.");
  const { role, seed } = message;
  const parties = Array.isArray(message.parties) ? message.parties : [];
  const trainers = Array.isArray(message.trainers) ? message.trainers : [];
  if ((role !== "host" && role !== "guest") || typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || parties.length !== 2 || trainers.length !== 2) {
    return refuse("The site's word on the battle was not understood.");
  }
  const seen = [readTeam(parties[0]), readTeam(parties[1])];
  const info = [readTrainer(trainers[0]), readTrainer(trainers[1])];
  const [host, guest] = seen;
  if (!host.ok) return refuse(host.why);
  if (!guest.ok) return refuse(guest.why);
  if (!info[0] || !info[1]) return refuse("A trainer is not whole.");
  const setup: BattleSetup = { role, seed, parties: [host.mons, guest.mons], trainers: [info[0], info[1]] };
  battleRun = { id, mine: role === "host" ? 0 : 1, undo: null, pending: [], ended: false };
  post({ type: "battleLine", message: { t: "battle", what: "start", battle: id, role } });
  whenOnField(() => battleBegin(id, setup), () => { if (battleRun?.id === id) battleDrop("The game was not free for the battle.", true); });
}

/** A battle word came down the line from the site. */
function onBattleLine(message: Record<string, unknown>) {
  const what = message.what;
  if (what === "start") return battleStart(message);
  if (what !== "answer" && what !== "abort") {
    // What the player is shown: a challenge, an answer to it, a refusal.
    post({ type: "battleLine", message });
    return;
  }
  const run = battleRun;
  if (!run || message.battle !== run.id) return;
  if (what === "answer") {
    const { ask, word } = message;
    if (typeof ask !== "number" || typeof word !== "number") return;
    // Before the scene began (the player's game was not free yet) the answers wait: they are given to the game in the order they came.
    if (battle?.active) battle.partnerAnswered(ask, word);
    else if (run.pending.length < 1200) run.pending.push({ ask, word });
  } else if (!run.ended) {
    // The site called it off (the other game did not stay the same battle, the other player left, it took too long...): the game goes back to before it began.
    const said = typeof message.why === "string" ? message.why : "";
    battleUndo(turnText(said, run.mine) ?? (said || "The battle was called off."), false);
  }
}

// Looking at the partner's party in the game's own screens (partyView.ts; docs/MULTIPLAYER_PLAN.md, "The game's own screens") ---------------------

/** A look waiting for the partner's page to show its party (the page asked for it). */
let lookWaiting: { ticket: number; timer: ReturnType<typeof setTimeout> } | null = null;

const wordAt = (address: number) => {
  const raw = peek(address, 4);
  return raw ? (raw[0] | (raw[1] << 8) | (raw[2] << 16) | (raw[3] << 24)) >>> 0 : null;
};

/** What the controller needs of this game: the memory, where the party and the bag are, the field system's two flags and the picture; null for a game with no table or a title screen. */
function lookHost(): LookHost | null {
  const ground = tradeGround();
  const base = ownReader?.saveBase();
  const game = base?.game;
  const bag = game?.fields.bag;
  if (!core || !ground || !base || !game || !game.trade || !game.position || !bag || !game.look) return null;
  const trade = game.trade;
  const spec = game.position;
  return {
    look: game.look,
    ram: memory,
    layout: ground.layout,
    bag: { address: base.save + bag[0], length: bag[1] },
    flags: () => {
      const pointer = wordAt(game.basePointer);
      const field = pointer ? wordAt(pointer + spec.field_system) : null;
      const task = field ? wordAt(field + trade.field_task) : null;
      const running = field ? wordAt(field + trade.field_running_map) : null;
      return task === null || running === null ? null : { task, running };
    },
    picture: () => (core ? core.HEAPU8.subarray(core._getSymbol(4), core._getSymbol(4) + WIDTH * HEIGHT * 4) : null),
  };
}

/** The player chose to look at the partner's party: ask for it (the partner's game answers by itself), and open the game's own screens for it when it comes. */
function lookAsk(ticket: number) {
  const fail = (why: string) => post({ type: "lookAsked", ticket, ok: false, why });
  const who = partnerName || "Your partner";
  if (!room?.connected || !partnerOnline) return fail(`${who} is not playing now.`);
  if (looking?.active || lookWaiting) return fail("Already looking.");
  if (!lookHost()) return fail("This game cannot show a party.");
  const timer = setTimeout(() => {
    if (lookWaiting?.ticket !== ticket) return;
    lookWaiting = null;
    fail(`${who}'s game did not answer.`);
  }, 8_000);
  lookWaiting = { ticket, timer };
  if (!room.sendLook({ what: "ask" })) {
    clearTimeout(timer);
    lookWaiting = null;
    fail("The line to your partner is down.");
  }
}

function lookStop() {
  if (lookWaiting) {
    clearTimeout(lookWaiting.timer);
    post({ type: "lookAsked", ticket: lookWaiting.ticket, ok: false, why: "Stopped." });
    lookWaiting = null;
  }
  looking?.abort("Stopped.");
}

/** A word of the look came down the line from the partner's page. */
function onLook(message: Record<string, unknown>) {
  const who = partnerName || "Your partner";
  if (message.what === "ask") {
    // The partner wants to see this player's party: it is read from the game's memory and sent (never while the memory holds someone else's).
    const ground = tradeGround();
    const own = !looking?.swapped && ground ? readOwnParty(memory, ground.layout) : null;
    if (own) room?.sendLook({ what: "show", party: toHex(own) });
    else room?.sendLook({ what: "none", why: !ownReader ? "has a version of the game that can't show a party yet" : looking?.swapped ? "is looking at a party right now" : "has no party to show yet" });
    return;
  }
  const waiting = lookWaiting;
  if (!waiting) return;
  lookWaiting = null;
  clearTimeout(waiting.timer);
  if (message.what === "none") {
    post({ type: "lookAsked", ticket: waiting.ticket, ok: false, why: `${who} ${typeof message.why === "string" ? message.why : "cannot show it"}.` });
    return;
  }
  const host = lookHost();
  const party = message.what === "show" && typeof message.party === "string" ? fromHex(message.party) : null;
  if (!host || !party) {
    post({ type: "lookAsked", ticket: waiting.ticket, ok: false, why: "The party could not be shown." });
    return;
  }
  looking = new LookController(host);
  const outcome = looking.begin(party, (done) => post({ type: "lookEnded", ok: done.ok, why: done.why }));
  post({ type: "lookAsked", ticket: waiting.ticket, ok: outcome.ok, why: outcome.why });
}

const reportRoom = () => post({ type: "room", line: !!room?.connected, partnerOnline });

/** The live line to the site (room.ts): the player's steps go up it, the partner's come down it. */
function startRoom() {
  if (!roomUrl) return;
  const reader = new GameReader(peek, READER_GAMES);
  room = new RoomClient(roomUrl, {
    line: (up) => {
      reportRoom();
      // The battle is played in step with the other page: with the line down, a word of it may be lost.
      if (!up && battleRun && !battleRun.ended) battleUndo("The line to your partner broke.", false);
    },
    presence: (online) => {
      partnerOnline = online;
      if (!online) partnerMotion.clear();
      reportRoom();
      if (!online && battleRun && !battleRun.ended) battleUndo("Your partner left the game.", false);
    },
    partner: (position) => {
      // The game reports tile 0, 0 for the moment a door or a stair changes the map (an older page says it too): not a place, and the figure must not flash there.
      if (position.x === 0 && position.z === 0) return;
      partnerState = position.state ?? 0;
      partnerMotion.push(position, performance.now());
      partnerHeardAt = performance.now();
    },
    trade: (message) => post({ type: "tradeLine", message }),
    look: (message) => onLook(message),
    battle: (message) => onBattleLine(message),
  });
  room.start();
  intervals.push(setInterval(() => {
    if (paused || !core) return;
    const here = reader.where();
    if (!here || !room?.connected) return;
    // Tile 0, 0 is what the game says while a door or a stair changes the map: not a place (the partner would see the figure flash far off), so nothing is said until there is one.
    if (here.x === 0 && here.z === 0) return;
    // Where the player is between the tiles (where the camera has them), with the time and the game's frame: the partner's page plays the walk back from these (partner.ts TimedTrack).
    const view = readerGame ? readView(peek, readerGame) : null;
    const exact = view?.running && view.map === here.map ? view.at : null;
    const hundredths = (value: number) => Math.round(value * 100) / 100;
    room.sendPosition({ ...here, fx: exact ? hundredths(exact.x) : here.x, fz: exact ? hundredths(exact.z) : here.z, ms: Math.round(performance.now()), f: totalFrames, hid: exact && view?.hidden ? 1 : 0, ...(exact && view ? { hy: hundredths(view.height) } : {}) });
  }, POSITION_EVERY_MS));
}

/** How even the last pictures were: from the times they were made and the frames of the game between them (see `Stats.smooth`). */
function smoothness(): Stats["smooth"] {
  if (drawTimes.length < 20) return null;
  const gaps: number[] = [];
  const frames: number[] = [];
  for (let i = 1; i < drawTimes.length; i++) {
    gaps.push(drawTimes[i] - drawTimes[i - 1]);
    frames.push(drawFrames[i] - drawFrames[i - 1]);
  }
  const mean = (values: number[]) => values.reduce((sum, one) => sum + one, 0) / values.length;
  const spread = (values: number[]) => { const m = mean(values); return Math.sqrt(mean(values.map((one) => (one - m) ** 2))); };
  return { gapMs: mean(gaps), gapSd: spread(gaps), frames: mean(frames), framesSd: spread(frames) };
}

function reportStats() {
  const now = performance.now();
  const seconds = (now - statSince) / 1000;
  if (seconds < 0.4 || paused) {
    statFrames = 0;
    statSince = now;
    return;
  }
  const fps = statFrames / seconds;
  statFrames = 0;
  statSince = now;
  const wanted = DS_FPS * scale;
  const ratio = fps / wanted;
  const per = (total: number) => (cost.pictures ? total / cost.pictures : 0);
  post({ type: "stats", stats: { fps, ratio, lagging: !fast && ratio < 0.94, smooth: smoothness(), cost: { present: per(cost.present), overlay: per(cost.overlay), depth: per(cost.depth), light: per(cost.light), paint: per(cost.paint), frame: beat.costs.frame, picture: beat.costs.picture, beatFrames: beat.frames, withDepth: per(cost.withDepth), withLayers: per(cost.withLayers), hiddenByDepth: per(cost.hiddenByDepth), hiddenBy2D: per(cost.hiddenBy2D), fade: fadeNow, tone: [light.r, light.g, light.b], lightKnown } } });
  Object.assign(cost, { pictures: 0, present: 0, overlay: 0, depth: 0, light: 0, paint: 0, withDepth: 0, withLayers: 0, hiddenByDepth: 0, hiddenBy2D: 0 });
}

function stop() {
  lookStop();
  battleDrop("Stopped.", true);
  running = false;
  clearTimeout(timer);
  intervals.forEach(clearInterval);
  stopUplink?.();
  room?.stop();
  core = null;
  loop.port1.close();
  close();
}

onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    switch (data.type) {
      case "init": await init(data); break;
      case "load": await load(data.rom, data.save, data.state); break;
      case "input": {
        // A pressed next to the partner (the game takes the press too, and does nothing with an empty tile): open the window about them.
        const newly = data.keys & ~keys;
        const pressed = (newly & (1 << BIT.a)) !== 0;
        keys = data.keys;
        touch = data.touch;
        // Buttons let go since a menu went away are the game's again.
        suppressKeys &= keys;
        if (uiScreen) {
          // A menu of the game's is up: its buttons go to the page, which decides what they do; the game gets nothing.
          // The words of a Pokémon that was talked to are still coming out, or it has not yet done what it does: the buttons do nothing (as in the game, where the message waits to be
          // printed before a button can close it).
          if (uiScreen.kind === "message" && uiScreen.typed && !talkLock.mayClose(gameMs())) break;
          for (const button of UI_BUTTONS) {
            if (!(newly & (1 << BIT[button]))) continue;
            if (button === "up" || button === "down") sfx.play("move");
            else if (button === "a") sfx.play("select");
            else if (button === "b") sfx.play("back");
            post({ type: "uiPress", button });
          }
          break;
        }
        // Only on the field with nothing open: an A pressed in one of the game's own menus (its party screen, its Start menu, a message) is the game's, wherever the partner stands.
        const onField = pressed && !!ownReader?.fieldIdle() && !looking?.active;
        if (onField && partnerOn() && partnerMotion.present && performance.now() - partnerHeardAt < PARTNER_STALE_MS) {
          const here = ownReader?.where();
          if (here && menusOn() && canMeet(here, partnerMotion.tile)) { post({ type: "meet" }); break; }
        }
        if (onField && followersShown && menusOn()) {
          const here = ownReader?.where();
          const who = here ? followerFacing(here) : null;
          if (who) {
            // Still busy being talked to: nothing happens (the player cannot start it again until it is over).
            if (!talkLock.press(who, gameMs())) break;
            talking = who;
            // It turns to the player and cries at once; what else it does comes from the page a moment later (`followerReact`).
            // It answers with its own cry (the game's recording), not a menu sound.
            const cry = cryOf(who === "self" ? followerSelf : followerPartner);
            talkCried = !!cry;
            if (cry) sfx.playSamples(cry);
            post({ type: "followerTalk", who });
          }
        }
        break;
      }
      case "click": if (menusOn() && !uiScreen && figureBox && !looking?.active && ownReader?.fieldIdle() && hits(figureBox, data.x, data.y)) post({ type: "meet" }); break;
      case "ui": {
        const was = uiScreen !== null;
        // The cursor's animation starts again when it moves to another entry (with the swell the game gives an icon it arrives on), or the menu changes.
        const before = uiScreen && "cursor" in uiScreen ? uiScreen : null;
        const after = data.screen && "cursor" in data.screen ? data.screen : null;
        if (!after || !before || before.kind !== after.kind || before.cursor !== after.cursor) {
          uiSince = totalFrames;
          uiArrived = !!before && !!after && before.kind === after.kind;
        }
        uiScreen = data.screen;
        if (uiScreen && !was && !(talking && talkCried)) sfx.play("open");
        if (!uiScreen) { talking = null; talkLock.closed(); }
        // The words begin to be printed (once for these words), and the reaction lasts until they are closed.
        else if (uiScreen.kind === "message" && uiScreen.typed) talkLock.wordsUp(lettersOf(uiScreen.lines), totalFrames, gameMs());
        if (!uiScreen && was) suppressKeys = keys;
        break;
      }
      case "speed":
        scale = data.scale;
        fast = data.fast;
        if (running) restartPacing();
        break;
      case "shown": shown = data.shown; break;
      case "notice": {
        if (!menusOn()) break;
        const now = performance.now();
        if (noticeTab.set(data.notice, now)) sfx.play("notice");
        // The game stops drawing while it is paused: draw the slide as it goes, and once more when it is over.
        if (data.notice) fieldFree = ownReader?.fieldIdle() ?? false;
        if (paused && shown) {
          present();
          if (noticeTab.settling(now)) setTimeout(() => { if (paused && shown) present(); }, SLIDE_MS + 30);
        }
        break;
      }
      case "followerArt": {
        // The lowest row with anything in it, to stand the Pokémon's feet on the tile.
        const scratch = new OffscreenCanvas(data.bitmap.width, data.bitmap.height);
        const draw = scratch.getContext("2d", { willReadFrequently: true });
        const { size, count } = sheetCut(data.bitmap.width, data.bitmap.height);
        let bottom = size - 4;
        let head = 4;
        const centres: number[] = [];
        if (draw) {
          draw.drawImage(data.bitmap, 0, 0);
          const pixels = draw.getImageData(0, 0, scratch.width, scratch.height).data;
          bottom = 0;
          for (let y = scratch.height - 1; y > 0 && !bottom; y--) for (let x = 0; x < scratch.width; x++) if (pixels[(y * scratch.width + x) * 4 + 3] > 0) { bottom = y; break; }
          centres.push(...frameCentres(pixels, scratch.width, count, size));
          head = scratch.height;
          for (let y = 0; y < scratch.height && head === scratch.height; y++) for (let x = 0; x < scratch.width; x++) if (pixels[(y * scratch.width + x) * 4 + 3] > 0) { head = y; break; }
        }
        followerArt.set(data.species, { sheet: data.bitmap, size, count, bottom, head, centres });
        break;
      }
      case "followers":
        followersShown = data.shown && followersAllowed;
        followerSelf = data.self;
        followerPartner = data.partner;
        // Their cries are drawn from now on, a little in each frame (a hitch while the game's sound goes on would be heard).
        if (followersShown) { if (ownFollowerAllowed) askCry(followerSelf); askCry(followerPartner); }
        break;
      case "resolution": setResolution(data.factor); break;
      case "partner":
        partnerShown = !!data.partner;
        partnerName = data.partner?.name ?? "";
        partnerFemale = data.partner?.female ?? false;
        break;
      case "pause":
        paused = data.paused;
        if (paused) {
          clearTimeout(timer);
          scheduled = false;
          const bytes = currentSave();
          if (bytes) post({ type: "save", bytes, at: Date.now() }, [bytes.buffer]);
        } else {
          restartPacing();
        }
        break;
      case "takeSave": {
        const bytes = currentSave();
        if (bytes) post({ type: "savedCopy", ticket: data.ticket, bytes }, [bytes.buffer]);
        break;
      }
      case "saveState": await takeState(data.ticket, data.picture); break;
      case "loadState": await putStateBack(data.ticket, data.bytes); break;
      case "undoLoad": undoLoad(data.ticket); break;
      case "tradeList": tradeList(data.ticket); break;
      case "tradeSay": room?.sendTrade(data.step); break;
      case "tradeCheck": tradeCheck(data.ticket, data); break;
      case "tradeApply": tradeApply(data.ticket, data); break;
      case "tradeRollback": tradeRollback(data.ticket); break;
      case "tradeRelease": tradeHoldUntil = 0; break;
      case "plates": plates = { cap: data.cap, links: data.links }; break;
      case "followerReact": {
        // What the Pokémon that was talked to does: a movement and a bubble; with no words it is over after its movement (and no sooner than the least time).
        if (data.motion in MOTION_MS) talkLock.react(data.who, data.emote as Emote, data.motion as Motion, data.quiet);
        break;
      }
      case "tradeScene": tradeShowScene(data.ticket); break;
      case "tradeSave": tradeSave(data.ticket); break;
      case "tradeChoose": tradeChoose(data.ticket); break;
      // The menu about the partner from anywhere on the field (a key or the button under the game): as when A is pressed beside them, only when the game is free for it.
      case "meetMenu": if (menusOn() && partnerName && !uiScreen && ownReader && !looking?.active && !sceneUp() && performance.now() >= tradeHoldUntil && ownReader.fieldIdle()) post({ type: "meet" }); break;
      case "tradeBoxOffer": { const made = offerOfBox(data.box, data.slot); post({ type: "tradeBoxOffered", ticket: data.ticket, offer: made.offer, why: made.why }); break; }
      case "tradeAnswer": looking?.answer(data.choice, data.place); break;
      case "battleOffer": battleOffer(data.ticket, data.what, data.battle); break;
      case "battleSay": room?.sendBattle({ what: data.what }); break;
      case "tradeShow": tradeShowOffer(data.ticket, data.party); break;
      case "lookAsk": lookAsk(data.ticket); break;
      case "lookStop": lookStop(); break;
      case "stop": stop(); break;
    }
  } catch (problem) {
    console.error("The emulator stopped:", problem);
    post({ type: "failed", code: -1 });
  }
};
