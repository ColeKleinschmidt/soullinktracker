// The table's per-game specs (tools/data/reader_<game>.json): that Platinum's say what was measured on its screens when they were still numbers in partyView.ts, ui.ts, curtain.ts and
// emotes.ts (a copy of those numbers is held here, so a slip in moving them shows), and that a game whose table leaves a block out, or does not take a feature, has that feature off.
import { describe, expect, it } from "vitest";
import { findGame, parseGame } from "./gameReader";
import { READER_GAMES } from "./games";
import { parseFigure } from "./figureSpec";
import { parseLook } from "./lookSpec";
import { parseUiStyle } from "./uiStyle";
import { FIGURE, GAME, LOOK, STYLE } from "./testGame";

const platinum = READER_GAMES.find((game) => game.code === "CPUE")!;
const tables = import.meta.glob<Record<string, unknown>>("../../../tools/data/reader_platinum.json", { eager: true, import: "default" });
const raw = Object.values(tables)[0];

describe("Platinum's look, as measured", () => {
  it("is what partyView.ts, curtain.ts and the talk lock held", () => {
    expect(LOOK.menuButton).toBe("x");
    expect(LOOK.slack).toBe(6);
    expect(LOOK.startMenu).toEqual({
      column: 246, band: [165, 231, 222], edge: [49, 74, 99], edgeBelow: 3, scanFrom: 40, scanTo: 186, bottomPad: 9, rowHeight: 24, minRows: 3, maxRows: 8, firstRowTop: 7, outlineFrom: 150, outlineTo: 256,
      entriesBelowPokemon: 5, entriesBelowSave: 2,
    });
    expect(LOOK.outline).toEqual({ redOver: 230, greenOver: 80, greenUnder: 130, blueUnder: 50, count: 60 });
    expect(LOOK.submenu).toEqual({ frame: [74, 99, 123], dialog: [148, 115, 90], left: [148, 170], right: [251, 170], dialogAt: [136, 170] });
    expect(LOOK.switching).toEqual({ ink: [82, 82, 82], white: [255, 255, 255], inkAt: [[208, 7], [223, 7], [229, 7]], whiteAt: [[226, 3], [235, 3]] });
    expect(LOOK.partyList).toEqual({ cancelAt: [230, 176], cancel: [0, 90, 255], cancelChosen: [132, 198, 247], places: [[0, 3], [128, 11], [0, 51], [128, 59], [0, 99], [128, 107]], placeWidth: 128 });
    expect(LOOK.topBlack).toEqual({ start: 4, step: 8, perChannel: 6 });
    expect(LOOK.bottomBlue).toEqual({ start: 4, step: 7, lead: 40, share: 0.5 });
    expect(LOOK.fade).toEqual({ ms: 200, steps: 6, mostBlackMs: 1200, steadyFrames: 3, blackBelow: 6 });
    expect(LOOK.talk).toEqual({ framesPerLetter: 4, leastMs: 1200 });
    expect(LOOK.timing).toEqual({
      openTap: [3, 0], commitTap: [4, 0], menuWait: 90, settle: 1, aimWait: 150, cursorTap: [4, 6], cursorTries: 10, appearWait: 600, stopWait: 240, backFor: 3, watch: 40, steadyFrames: 12, listTries: 4,
      pressGap: 3, pressTap: [4, 8], submenuTries: 3, submenuBack: [4, 12], answerWait: 24, closeWait: 300, closeAfter: 4, closeBack: [4, 6], unwindWait: 240, unwindBack: [5, 8], saveHide: 24,
      saveTap: [5, 2], saveStart: [6, 20], saveWait: 3600, saveEvery: 40,
    });
  });
});

describe("Platinum's windows, as measured", () => {
  it("are what ui.ts held", () => {
    expect(STYLE.colours).toEqual({
      ink: "#52525a", inkShadow: "#a5a5ad", dimInk: "#a5a5ad", dimShadow: "#d6d6de", white: "#ffffff", edge: "#314a63", green: "#a5e7de", orange: "#ff6b10",
      dialogEdge: "#293129", brown: "#94735a", brownLight: "#b5a594", brownPale: "#ded6ce", arrowShadow: "#423121",
    });
    expect(STYLE.panel).toEqual({ frame: 5, edge: 2, corner: [2, 1] });
    expect(STYLE.outline).toEqual({ bar: 2, side: 3, over: 1, pad: 2 });
    expect(STYLE.dialog).toEqual({
      x: 2, y: 146, w: 252, h: 44, textX: 14, textY: 5, lineStep: 16, textRoom: 40, outerCorner: [1], innerCorner: [1], border: 3,
      leftBands: [{ at: 3, width: 4, colour: "#94735a" }, { at: 7, width: 1, colour: "#b5a594" }, { at: 8, width: 2, colour: "#ded6ce" }],
      rightBands: [{ at: 20, width: 2, colour: "#ded6ce" }, { at: 18, width: 2, colour: "#b5a594" }, { at: 16, width: 13, colour: "#94735a" }],
      arrow: { widths: [8, 8, 6, 6, 4, 4, 2, 2], fromRight: 9, top: 32, shadow: [1, 0] },
    });
    expect(STYLE.rows).toEqual({
      row: 24, iconRow: 32, pad: 2, textLift: 5, labelY: 1, subY: 17, iconSize: 32, iconX: 3, iconY: 1, iconTextX: 40, bareTextX: 10, textRoom: 12, emptyX: 8, emptyY: 8, emptyRoom: 16,
      scrollInset: 11, scrollRows: 4, scrollTop: 3, scrollBottom: 7,
    });
    expect(STYLE.choices).toEqual({ minWidth: 66, textX: 12, widthPad: 24, margin: 2, gap: 2, wideGap: 6 });
    expect(STYLE.startMenu).toEqual({ x: 154, y: 2, w: 100, iconX: 20, iconY: 18, textX: 34, textRight: 14 });
    expect(STYLE.screen).toEqual({ margin: 2, listGap: 4 });
    expect(STYLE.plates).toEqual({ top: 3, capPad: 20, capHeight: 18, capTextX: 10, capTextY: 1, clockTop: 3, clockInset: 3, noticeTop: 3, noticeInset: 3, linkInset: 4, linkHeight: 34, linkIconX: 3, linkIconY: 1, linkTextX: 40, linkBareX: 10, linkRoom: 8, linkSubY: 17 });
  });
});

describe("Platinum's figure, as measured", () => {
  it("is what playerSprites.ts, partnerFigure.ts, occlusion.ts and the worker held", () => {
    expect(FIGURE).toEqual({
      picture: 32, feet: [15, 27], perFacing: 4, runningOffset: 16, standing: 2, stepEven: 1, stepOdd: 3, defaultFacing: 1, billboardNearer: 13.3, hidingMargin: 3.5,
      shadowRows: [7, 13, 15, 17, 17, 17, 15, 13, 7], shadowAbove: 2, shadowColour: "#424242", shadowAlpha: 0.6,
    });
  });
});

describe("a game's table that leaves things out", () => {
  const without = (key: string) => parseGame({ ...raw, [key]: undefined });

  it("has the menus, looking and the timing off when its `look` or `ui` is missing", () => {
    expect(without("look").look).toBeNull();
    expect(without("look").uiStyle).not.toBeNull();
    expect(without("ui").uiStyle).toBeNull();
    expect(without("ui").look).not.toBeNull();
  });

  it("does not draw the partner or the following Pokémon without a `figure` block, and refuses one that is incomplete", () => {
    expect(without("figure").figure).toBeNull();
    expect(without("figure").followers).toBe(false);
    expect(without("figure").look).not.toBeNull();
    const figure = structuredClone(raw.figure) as Record<string, unknown>;
    delete figure.billboard_nearer;
    expect(parseFigure(figure)).toBeNull();
    expect(parseFigure({ ...(raw.figure as object), feet: [15] })).toBeNull();
    expect(parseFigure({ ...(raw.figure as object), shadow_colour: "424242" })).toBeNull();
    expect(parseFigure(undefined)).toBeNull();
  });

  it("refuses a block with one number missing or of the wrong kind, as a whole", () => {
    const look = structuredClone(raw.look) as Record<string, Record<string, unknown>>;
    delete look.timing.save_wait;
    expect(parseLook(look)).toBeNull();
    const text = structuredClone(raw.look) as Record<string, Record<string, unknown>>;
    text.start_menu.column = "246";
    expect(parseLook(text)).toBeNull();
    const ui = structuredClone(raw.ui) as Record<string, Record<string, unknown>>;
    ui.colours.ink = "52525a";
    expect(parseUiStyle(ui)).toBeNull();
    const band = structuredClone(raw.ui) as Record<string, Record<string, unknown>>;
    band.dialog.left_bands_colours = ["brown", "mauve", "brown_pale"];
    expect(parseUiStyle(band)).toBeNull();
    expect(parseLook(undefined)).toBeNull();
  });

  it("does not draw our own following Pokémon unless its table says so", () => {
    expect(platinum.followers).toBe(true);
    expect(parseGame({ ...raw, features: { followers: false } }).followers).toBe(false);
    expect(parseGame({ ...raw, features: {} }).followers).toBe(false);
    expect(without("features").followers).toBe(false);
    expect(without("features").ownFollower).toBe(true);
    // (A game with its own following Pokémon, as HeartGold and SoulSilver have: its table says false and everything else of playing together can stay.)
    const own = parseGame({ ...raw, game_code: "IPKE", features: { followers: false } });
    expect(own.followers).toBe(false);
    expect(own.look).not.toBeNull();
  });

  it("draws only the partner's following Pokémon where the game has its own for the player", () => {
    expect(platinum.ownFollower).toBe(true);
    // HeartGold and SoulSilver: ours are on, for the other player; the player's own is the game's.
    const hgss = parseGame({ ...raw, game_code: "IPKE", features: { followers: true, own_follower: false } });
    expect(hgss.followers).toBe(true);
    expect(hgss.ownFollower).toBe(false);
    expect(parseGame({ ...raw, features: { followers: true } }).ownFollower).toBe(true);
  });

  it("is found by its game code among the tables", () => {
    expect(findGame(READER_GAMES, "CPUE")).toBe(GAME);
  });
});
