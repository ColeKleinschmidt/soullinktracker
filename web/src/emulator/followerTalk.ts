// What a Pokémon that follows a player does when they talk to it (A while facing it): what it does, what it says (or that it says nothing and only shows how it feels), and the little
// bubble over its head (the emotes of HeartGold and SoulSilver's walking Pokémon). In those games a reaction is a short run of steps (a cry, a movement, a bubble, a line or none at all,
// a wait) picked from a table by how the Pokémon feels, so it is not the same thing every time; this is the same idea written fresh: which it is depends on how fond of the player the
// Pokémon is, how hurt, whether it is unwell or asleep, whether it is shiny or carries something, what kind it is, how strong, and the time of day. Pure: `variant` (a number the page
// draws at random) picks among what fits, and the one it did last time is left out so it never does the same twice running.

export type Emote = "heart" | "note" | "bang" | "dots" | "sweat" | "sleep" | "sparkle" | "smile" | "grin" | "question" | "anger" | "sad";

/** What its body does (emotes.ts `poseOf` has the shape and the time of each). */
export type Motion = "hop" | "hop2" | "bounce" | "spin" | "wiggle" | "nuzzle" | "sway" | "shiver" | "nod" | "turnAway" | "lookAround" | "proud";

/** A Pokémon that follows a player, as far as what it says needs. */
export interface Lead {
  name: string;
  friendship: number | null;
  level?: number;
  hp?: number | null;
  maxHp?: number | null;
  /** "poisoned", "asleep" and so on, as the tracker names it; null or missing when well. */
  status?: string | null;
  shiny?: boolean;
  item?: string | null;
  /** Its types ("Fire", "Water"). */
  types?: string[];
}

export interface Talk {
  /** What tells this reaction from the others (so the next is not the same). */
  id: string;
  /** The words in the box: one line, or none when it only shows how it feels (no box, then). */
  lines: string[];
  emote: Emote;
  motion: Motion;
  /** No box, only the cry, the movement and the bubble. */
  quiet: boolean;
}

/** One thing it can do: with a `line` it says it, without one it only shows it. */
interface Entry {
  line?: string;
  emote: Emote;
  motion: Motion;
}

const say = (line: string, emote: Emote, motion: Motion): Entry => ({ line, emote, motion });
const show = (emote: Emote, motion: Motion): Entry => ({ emote, motion });

const MINE = {
  love: [
    say("{s} is looking up at you happily!", "smile", "hop"),
    say("{s} is so happy to be with you!", "heart", "hop2"),
    say("{s} nuzzles up to you.", "heart", "nuzzle"),
    say("{s} snuggles up close.", "heart", "nuzzle"),
    say("{s} can't stop smiling at you!", "grin", "bounce"),
    say("{s} wiggles with delight!", "grin", "wiggle"),
    say("{s} twirls around happily!", "smile", "spin"),
    show("heart", "hop2"),
    show("grin", "bounce"),
    show("heart", "spin"),
  ],
  happy: [
    say("{s} is walking along with you.", "note", "sway"),
    say("{s} seems to be enjoying the walk.", "smile", "sway"),
    say("{s} looks at you and waits.", "smile", "nod"),
    say("{s} follows along cheerfully.", "note", "hop"),
    say("{s} hums a little tune.", "note", "sway"),
    say("{s} glances at you and grins.", "grin", "nod"),
    show("note", "hop"),
    show("smile", "nod"),
    show("smile", "wiggle"),
  ],
  wary: [
    say("{s} is keeping an eye on you.", "dots", "lookAround"),
    say("{s} is staying close.", "dots", "nod"),
    say("{s} looks around.", "question", "lookAround"),
    say("{s} doesn't seem to trust you much yet.", "dots", "turnAway"),
    say("{s} gives you a puzzled look.", "question", "nod"),
    show("question", "lookAround"),
    show("dots", "turnAway"),
  ],
  // Hardly knows the player at all.
  cold: [say("{s} is giving you the cold shoulder.", "anger", "turnAway"), show("anger", "shiver")],
};
const THEIRS: Entry[] = [
  say("{s} looks at you.", "note", "nod"),
  say("{s} seems happy to see you.", "smile", "hop"),
  say("{s} stays close to {p}.", "note", "sway"),
  say("{s} gives you a curious look.", "question", "lookAround"),
  say("{s} is walking along with {p}.", "note", "sway"),
  say("{s} sniffs your hand.", "smile", "nuzzle"),
  show("smile", "hop"),
  show("question", "lookAround"),
];

const BY_TYPE: Record<string, Entry[]> = {
  fire: [say("{s} gives off a gentle warmth.", "smile", "sway"), say("{s}'s flame flickers.", "bang", "wiggle")],
  water: [say("{s} is splashing about happily.", "grin", "wiggle"), say("{s} is still a little damp.", "smile", "sway")],
  grass: [say("{s} soaks up the sun.", "smile", "sway"), say("{s} sways in the breeze.", "note", "sway")],
  electric: [say("{s}'s fur crackles with sparks.", "bang", "shiver"), say("{s} is full of static.", "sparkle", "wiggle")],
  ice: [say("{s} is as cool as ever.", "smile", "proud"), say("{s} gives off a chill.", "sweat", "shiver")],
  flying: [say("{s} flaps and hops about.", "grin", "bounce"), say("{s} looks up at the sky.", "question", "lookAround")],
  ground: [say("{s} scrapes at the ground.", "bang", "nod"), say("{s} is covered in dust.", "sweat", "wiggle")],
  rock: [say("{s} is solid as a rock.", "smile", "proud"), say("{s} clatters about.", "note", "bounce")],
  bug: [say("{s} chirps along.", "note", "wiggle"), say("{s} is on the lookout for something.", "question", "lookAround")],
  poison: [say("{s} gives a sly look.", "grin", "nod"), say("{s} sniffs at the air.", "question", "nod")],
  psychic: [say("{s} stares into the distance.", "dots", "lookAround"), say("{s} seems to know what you are thinking.", "sparkle", "nod")],
  ghost: [say("{s} giggles at nothing.", "grin", "wiggle"), say("{s} stares at something you cannot see.", "question", "lookAround")],
  dark: [say("{s} gives you a sideways glance.", "dots", "lookAround"), say("{s} is up to something.", "grin", "turnAway")],
  steel: [say("{s} gleams in the light.", "sparkle", "proud"), say("{s} stands firm.", "bang", "proud")],
  fighting: [say("{s} is raring to train!", "bang", "bounce"), say("{s} throws a few punches at the air.", "bang", "wiggle")],
  dragon: [say("{s} lets out a proud cry.", "bang", "proud"), say("{s} holds its head high.", "smile", "proud")],
  normal: [say("{s} looks up at you.", "smile", "nod"), say("{s} bounces along.", "note", "bounce")],
};

const lineFor = (template: string, subject: string, partner: string) => template.replace(/\{s\}/g, subject).replace(/\{p\}/g, partner);

/** What it does when talked to. `hour` is the hour of the day on the player's clock (0 to 23). `avoid` is what it did last time (its `id`): it does something else now when it can. */
export function talkTo(lead: Lead, whose: "self" | "partner", partner: string, variant: number, hour: number, avoid?: string): Talk {
  const subject = whose === "self" ? lead.name : `${partner}'s ${lead.name}`;
  const idOf = (entry: Entry) => entry.line ?? `quiet:${entry.emote}:${entry.motion}`;
  const pick = (entries: Entry[]): Talk => {
    const fresh = entries.filter((entry) => idOf(entry) !== avoid);
    const from = fresh.length ? fresh : entries;
    const entry = from[Math.abs(Math.floor(variant)) % from.length];
    return { id: idOf(entry), lines: entry.line ? [lineFor(entry.line, subject, partner)] : [], emote: entry.emote, motion: entry.motion, quiet: !entry.line };
  };
  const status = (lead.status ?? "").toLowerCase();
  const hurt = !!lead.maxHp && lead.hp !== null && lead.hp !== undefined && lead.hp > 0 && lead.hp / lead.maxHp < 0.35;
  // Being unwell or hurt is what it shows first.
  if (/sleep|asleep/.test(status)) return pick([say("{s} is dozing off on its feet.", "sleep", "sway"), say("{s} yawns and blinks slowly.", "sleep", "nod"), show("sleep", "sway")]);
  if (status) return pick([say("{s} doesn't look well.", "sweat", "shiver"), say("{s} is shivering a little. It could use some care.", "sweat", "shiver"), show("sweat", "shiver")]);
  if (hurt) return pick([say("{s} looks worn out.", "sweat", "sway"), say("{s} is tired and hurting a little.", "sad", "nod"), say("{s} looks like it could use a rest.", "sweat", "sway"), show("sad", "sway")]);

  const entries: Entry[] = [];
  if (whose === "self") {
    const f = lead.friendship;
    const tier = f === null ? MINE.happy : f >= 200 ? MINE.love : f >= 100 ? MINE.happy : MINE.wary;
    // What it feels is most of what it does.
    entries.push(...tier, ...tier);
    if (f !== null && f < 50) entries.push(...MINE.cold);
  } else {
    entries.push(...THEIRS, ...THEIRS);
  }
  // Now and then it is only startled by being spoken to: a start and the "!", with no words (the game's own script does just that).
  entries.push(show("bang", "hop"));
  if (lead.shiny) entries.push(say("{s}'s coat is glittering in the light!", "sparkle", "spin"), say("{s} sparkles. It is so rare!", "sparkle", "hop2"));
  if (lead.item) entries.push(say(`{s} is carrying ${/^[aeiou]/i.test(lead.item) ? "an" : "a"} ${lead.item}.`, "note", "nod"));
  const kind = (lead.types?.[0] ?? "").toLowerCase();
  entries.push(...(BY_TYPE[kind] ?? []));
  if ((lead.level ?? 0) >= 50) entries.push(say("{s} looks strong and proud.", "bang", "proud"));
  if (hour >= 21 || hour < 5) entries.push(say("{s} yawns.", "sleep", "nod"), say("{s} looks sleepy under the night sky.", "sleep", "sway"));
  else if (hour >= 5 && hour < 10) entries.push(say("{s} is full of energy this morning!", "bang", "bounce"));
  else if (hour >= 17) entries.push(say("{s} watches the evening sky.", "note", "sway"));
  return pick(entries);
}
