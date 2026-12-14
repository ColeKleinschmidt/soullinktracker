// The screens and windows that are not the first page, each fetched as a file of its own, so the first download is only what Home and the frame need (the owner, 2026-12-14: "as smooth
// as possible without affecting performance"). Nothing is waited for in the ordinary case: once the page has settled, every one of them is fetched in the background, one at a time and
// only while the browser is idle, and a tab's own is fetched the moment the pointer is over it. A screen that has come is drawn like any other component, with nothing between the press
// and the screen (React's own `lazy` would stop once at its first use even when the file is already here). One that has not come yet holds back the page, which keeps showing the screen
// you were on until the next is ready (PreviewApp.tsx). The files have their contents in their names, so the browser keeps them for good: a return visit fetches none.
import type { ComponentType } from "react";
import { fetchOverviews, warmOverviews } from "./mapPack";

interface Piece {
  /** Starts fetching it (once), and says when it has come. */
  fetch: () => Promise<void>;
  loaded: () => boolean;
}

const pieces: Piece[] = [];

/** One file, fetched once. */
const once = <T,>(load: () => Promise<T>) => {
  let started: Promise<T> | null = null;
  return () => (started ??= load());
};

/** A component that is in a file of its own: it is drawn straight away once the file has come, and until then it suspends (its nearest Suspense boundary waits for it). */
function piece<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let ready: ComponentType<Props> | null = null;
  let coming: Promise<void> | null = null;
  let failure: unknown = null;
  let failed = false;
  const fetch = () => (coming ??= load().then((found) => {
    if (found) ready = found;
    else { failure = new Error("The screen's file had nothing in it."); failed = true; }
  }, (error) => { failure = error; failed = true; }));
  pieces.push({ fetch, loaded: () => ready !== null });
  function Screen(props: Props) {
    if (!ready) {
      if (failed) {
        // The file could not be fetched: the screen's error message says so, and the next time it is asked for the file is asked for again.
        const error = failure;
        failure = null;
        failed = false;
        coming = null;
        throw error;
      }
      throw fetch();
    }
    const Ready = ready;
    return <Ready {...props} />;
  }
  return { Screen, piece: pieces[pieces.length - 1] };
}

const trainersFile = once(() => import("./Trainers"));
const teamFile = once(() => import("./TeamBuilder"));
const boxesFile = once(() => import("./Boxes"));
const journalFile = once(() => import("./Journal"));
const mapFile = once(() => import("./MapScreen"));
const pokedexFile = once(() => import("./Pokedex"));
const pagesFile = once(() => import("./Pages"));
const itemSheetFile = once(() => import("./ItemSheet"));
const moveSheetFile = once(() => import("./MoveSheet"));
const settingsFile = once(() => import("./SettingsMenu"));
const ruleSetupFile = once(() => import("./RuleSetup"));
const linkerFile = once(() => import("./Linker"));
const pairSheetFile = once(() => import("./PairSheet"));

const map = piece(() => mapFile().then((found) => found.MapScreen));
const trainers = piece(() => trainersFile().then((found) => found.Trainers));
const team = piece(() => teamFile().then((found) => found.TeamBuilder));
const boxes = piece(() => boxesFile().then((found) => found.Boxes));
const journal = piece(() => journalFile().then((found) => found.Journal));
const pokemon = piece(() => pokedexFile().then((found) => found.Pokemon));
const species = piece(() => pokedexFile().then((found) => found.SpeciesSheet));
const items = piece(() => pagesFile().then((found) => found.Items));
const moves = piece(() => pagesFile().then((found) => found.Moves));
const itemModal = piece(() => itemSheetFile().then((found) => found.ItemModal));
const moveModal = piece(() => moveSheetFile().then((found) => found.MoveModal));
const settings = piece(() => settingsFile().then((found) => found.SettingsMenu));
const ruleSetup = piece(() => ruleSetupFile().then((found) => found.RuleSetup));
const linker = piece(() => linkerFile().then((found) => found.Linker));
const pairSheet = piece(() => pairSheetFile().then((found) => found.PairSheet));

export const MapScreen = map.Screen;
export const Trainers = trainers.Screen;
export const TeamBuilder = team.Screen;
export const Boxes = boxes.Screen;
export const Journal = journal.Screen;
export const Pokemon = pokemon.Screen;
export const SpeciesSheet = species.Screen;
export const Items = items.Screen;
export const Moves = moves.Screen;
export const ItemModal = itemModal.Screen;
export const MoveModal = moveModal.Screen;
export const SettingsMenu = settings.Screen;
export const RuleSetup = ruleSetup.Screen;
export const Linker = linker.Screen;
export const PairSheet = pairSheet.Screen;

/** What each tab of the bar needs (Home and Party are in the first download). */
const NEEDS: Record<string, readonly { piece: Piece }[]> = {
  map: [map], boxes: [boxes], pokemon: [pokemon], items: [items, itemModal], moves: [moves, moveModal], trainers: [trainers], team: [team], journal: [journal],
};

/** Whether this tab's screen is here already, so that opening it needs no waiting at all. */
export const tabIsHere = (tab: string) => (NEEDS[tab] ?? []).every((one) => one.piece.loaded());

const quietly = (piece: Piece) => piece.fetch().then(() => undefined, () => undefined);

/** The moment the pointer is over a tab (or it has the keyboard, or a finger is on it): fetch its screen now, if it has not been. */
export function prefetchTab(tab: string) {
  for (const one of NEEDS[tab] ?? []) void quietly(one.piece);
  // The map's big overview picture is decoded now, off to the side, so its first frame has it.
  if (tab === "map") warmOverviews();
}

const whenIdle = (run: () => void) => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 400);
};

let started = false;

/** Fetches every screen and window in the background: one at a time, each only when the browser has nothing else to do, so nothing the player is doing waits for them. */
export function prefetchScreens() {
  if (started) return;
  started = true;
  const queue = [...pieces];
  const next = () => {
    const one = queue.shift();
    // The last thing: the map's overview picture is fetched into the browser's cache (not decoded: that waits for the pointer to be over the Map tab).
    if (!one) { fetchOverviews(); return; }
    void quietly(one).then(() => whenIdle(next));
  };
  whenIdle(next);
}
