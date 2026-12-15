// What a Pokémon that follows a player does when they talk to it (A while facing it): what it says, and the little bubble over its head (the emotes of HeartGold and SoulSilver's
// walking Pokémon). Which it is depends on how it is: how fond of the player it is, how hurt, whether it is unwell or asleep, whether it is shiny or carries something, what kind it
// is, how strong, and the time of day, so it is not the same thing every time. Pure: `variant` (a number the page draws at random) picks among what fits.

export type Emote = "heart" | "note" | "bang" | "dots" | "sweat" | "sleep" | "sparkle";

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
  lines: string[];
  emote: Emote;
}

interface Entry {
  line: string;
  emote: Emote;
}

const MINE = {
  love: [
    "{s} is looking up at you happily!",
    "{s} is so happy to be with you!",
    "{s} nuzzles up to you.",
    "{s} snuggles up close.",
    "{s} can't stop smiling at you!",
  ],
  happy: ["{s} is walking along with you.", "{s} seems to be enjoying the walk.", "{s} looks at you and waits.", "{s} follows along cheerfully."],
  wary: ["{s} is keeping an eye on you.", "{s} is staying close.", "{s} looks around.", "{s} doesn't seem to trust you much yet."],
};
const THEIRS = ["{s} looks at you.", "{s} seems happy to see you.", "{s} stays close to {p}.", "{s} gives you a curious look.", "{s} is walking along with {p}."];

const BY_TYPE: Record<string, string[]> = {
  fire: ["{s} gives off a gentle warmth.", "{s}'s flame flickers."],
  water: ["{s} is splashing about happily.", "{s} is still a little damp."],
  grass: ["{s} soaks up the sun.", "{s} sways in the breeze."],
  electric: ["{s}'s fur crackles with sparks.", "{s} is full of static."],
  ice: ["{s} is as cool as ever.", "{s} gives off a chill."],
  flying: ["{s} flaps and hops about.", "{s} looks up at the sky."],
  ground: ["{s} scrapes at the ground.", "{s} is covered in dust."],
  rock: ["{s} is solid as a rock.", "{s} clatters about."],
  bug: ["{s} chirps along.", "{s} is on the lookout for something."],
  poison: ["{s} gives a sly look.", "{s} sniffs at the air."],
  psychic: ["{s} stares into the distance.", "{s} seems to know what you are thinking."],
  ghost: ["{s} giggles at nothing.", "{s} stares at something you cannot see."],
  dark: ["{s} gives you a sideways glance.", "{s} is up to something."],
  steel: ["{s} gleams in the light.", "{s} stands firm."],
  fighting: ["{s} is raring to train!", "{s} throws a few punches at the air."],
  dragon: ["{s} lets out a proud cry.", "{s} holds its head high."],
  normal: ["{s} looks up at you.", "{s} bounces along."],
};

const lineFor = (template: string, subject: string, partner: string) => template.replace(/\{s\}/g, subject).replace(/\{p\}/g, partner);

/** What it does when talked to. `hour` is the hour of the day on the player's clock (0 to 23). */
export function talkTo(lead: Lead, whose: "self" | "partner", partner: string, variant: number, hour: number): Talk {
  const subject = whose === "self" ? lead.name : `${partner}'s ${lead.name}`;
  const say = (entries: Entry[]): Talk => {
    const pick = entries[Math.abs(Math.floor(variant)) % entries.length];
    return { lines: [lineFor(pick.line, subject, partner)], emote: pick.emote };
  };
  const status = (lead.status ?? "").toLowerCase();
  const hurt = !!lead.maxHp && lead.hp !== null && lead.hp !== undefined && lead.hp > 0 && lead.hp / lead.maxHp < 0.35;
  // Being unwell or hurt is what it shows first.
  if (/sleep|asleep/.test(status)) return say([{ line: "{s} is dozing off on its feet.", emote: "sleep" }, { line: "{s} yawns and blinks slowly.", emote: "sleep" }]);
  if (status) return say([{ line: "{s} doesn't look well.", emote: "sweat" }, { line: "{s} is shivering a little. It could use some care.", emote: "sweat" }]);
  if (hurt) return say([{ line: "{s} looks worn out.", emote: "sweat" }, { line: "{s} is tired and hurting a little.", emote: "sweat" }, { line: "{s} looks like it could use a rest.", emote: "sweat" }]);

  const entries: Entry[] = [];
  if (whose === "self") {
    const tier = lead.friendship === null ? MINE.happy : lead.friendship >= 200 ? MINE.love : lead.friendship >= 100 ? MINE.happy : MINE.wary;
    const emote: Emote = tier === MINE.love ? "heart" : tier === MINE.happy ? "note" : "dots";
    // What it feels is most of what it does.
    for (const line of tier) entries.push({ line, emote }, { line, emote });
  } else {
    for (const line of THEIRS) entries.push({ line, emote: "note" }, { line, emote: "note" });
  }
  if (lead.shiny) entries.push({ line: "{s}'s coat is glittering in the light!", emote: "sparkle" }, { line: "{s} sparkles. It is so rare!", emote: "sparkle" });
  if (lead.item) entries.push({ line: `{s} is carrying ${/^[aeiou]/i.test(lead.item) ? "an" : "a"} ${lead.item}.`, emote: "note" });
  const kind = (lead.types?.[0] ?? "").toLowerCase();
  for (const line of BY_TYPE[kind] ?? []) entries.push({ line, emote: "note" });
  if ((lead.level ?? 0) >= 50) entries.push({ line: "{s} looks strong and proud.", emote: "bang" });
  if (hour >= 21 || hour < 5) entries.push({ line: "{s} yawns.", emote: "sleep" }, { line: "{s} looks sleepy under the night sky.", emote: "sleep" });
  else if (hour >= 5 && hour < 10) entries.push({ line: "{s} is full of energy this morning!", emote: "bang" });
  else if (hour >= 17) entries.push({ line: "{s} watches the evening sky.", emote: "note" });
  return say(entries);
}
