// Pictures come from PokeAPI's public sprite repository.
import type { Pokemon } from "../types";

const SPRITES = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/";
const ANIMATED = "pokemon/versions/generation-v/black-white/animated/";
// The Black and White animations stop at the last Pokémon of that generation.
const LAST_ANIMATED = 649;

const shiny = (mon: Pokemon) => (mon.is_shiny ? "shiny/" : "");

// Pictures drawn from the game's own files, for the Pokémon a ROM hack redrew: species number to a data address. PokeAPI only has
// the vanilla game's pictures, which would be the wrong ones for these. Empty for the vanilla game. Set when the game's data loads.
let own: Record<string, string> = {};
export const setOwnPictures = (pictures: Record<string, string> | undefined) => { own = pictures ?? {}; };
/** The game's own picture of a species, if a hack redrew it. */
export const ownPicture = (species: number): string | undefined => own[String(species)];

// Forms that have their own entry in the game's data (Deoxys, Wormadam, Giratina, Shaymin, Rotom) have a picture with a number of its own
// (PokeAPI numbers them from 10001): "species:form" to that number. Set when the game's data loads, from the dex's forms.
let formArt: Record<string, number> = {};
export const setFormPictures = (forms: Record<string, { forms: { art: number }[] }> | undefined) => {
  formArt = {};
  for (const [species, entry] of Object.entries(forms ?? {})) entry.forms.forEach((one, index) => { formArt[`${species}:${index + 1}`] = one.art; });
};

// Forms that only change how a Pokémon looks have no entry of their own: PokeAPI names their pictures after the species and the form
// ("201-b.png"), in the order the game numbers the forms (the first, empty, is the picture with no suffix).
const LOOKS: Record<number, string[]> = {
  201: ["", ...[..."bcdefghijklmnopqrstuvwxyz"].map((letter) => `-${letter}`), "-exclamation", "-question"], // Unown
  412: ["", "-sandy", "-trash"], // Burmy
  421: ["", "-sunshine"], // Cherrim
  422: ["", "-east"], // Shellos
  423: ["", "-east"], // Gastrodon
};

/** What names a Pokémon's picture: its number, or the form's own number or name, when it is in a form that looks different. */
export const pictureName = (species: number, form?: number): string =>
  !form ? String(species) : formArt[`${species}:${form}`]?.toString() ?? (LOOKS[species]?.[form] ? `${species}${LOOKS[species][form]}` : String(species));

export const spriteUrl = (mon: Pokemon) =>
  // An egg looks the same whether or not what's inside is shiny.
  (!mon.is_egg && ownPicture(mon.species_id))
  || `${SPRITES}pokemon/${mon.is_egg ? "egg" : `${shiny(mon)}${pictureName(mon.species_id, mon.form)}`}.png`;

// A form's picture has a number of its own (PokeAPI numbers them from 10001), and it is animated too.
const FIRST_FORM = 10000;

export const animatedUrl = (mon: Pokemon): string | null =>
  mon.is_egg || (mon.species_id > LAST_ANIMATED && mon.species_id < FIRST_FORM) || ownPicture(mon.species_id)
    ? null : `${SPRITES}${ANIMATED}${shiny(mon)}${pictureName(mon.species_id, mon.form)}.gif`;

// Still sprites are drawn on a square canvas this many pixels wide.
const CANVAS = 96;

/**
 * Animations are cropped to each Pokémon, so stretching them to fill the space
 * would make small ones huge. This keeps them at the still sprite's scale and
 * only shrinks the ones too big to fit. Returns percentages of the space.
 */
export function animatedSize(width: number, height: number) {
  const space = Math.max(CANVAS, width, height);
  return { width: `${(100 * width) / space}%`, height: `${(100 * height) / space}%` };
}

// Items whose picture isn't named after them.
const ITEM_FILES: Record<string, string> = {
  Upgrade: "up-grade",
  Leek: "stick",
  "S.S. Ticket": "ss-ticket",
  "Parlyz Heal": "paralyze-heal",
  Thunderstone: "thunder-stone",
  "X Defend": "x-defense",
  "X Special": "x-sp-atk",
  Itemfinder: "dowsing-machine",
};

export function itemFile(name: string): string {
  // Machines share one picture for TMs and one for HMs.
  if (/^TM\d+$/.test(name)) return "tm-normal";
  if (/^HM\d+$/.test(name)) return "hm05"; // the blue disc
  // The game writes some names as one word (TinyMushroom, SilverPowder).
  return ITEM_FILES[name] ?? name.replace(/([a-z])([A-Z])/g, "$1 $2")
    .normalize("NFKD")
    .replace(/[̀-ͯ'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export const itemUrl = (name: string) => `${SPRITES}items/${itemFile(name)}.png`;
