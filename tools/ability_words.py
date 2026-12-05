"""What each Generation 4 ability does, in the fewest words that say the point of it, for the Pokémon pages.

PokeAPI's short effects (tools/fetch_ability_text.py) run to corner cases ("redirects that move to itself if this Pokémon
is not the target of a single-target Electric-type move used by another Pokémon"). These are written for a player picking
a Pokémon: a number a player can use, or the plain rule ("Immune to Ground moves."). Numbers are marked {+...} when they
help the Pokémon that has the ability and {-...} when they hurt it; the page shows them green and light red.

Rules the owner set (also in .claude/skills/add-game/reference/11-ui-conventions.md):
  - weather is "sun", "rain", "hail" and "a sandstorm", never "strong sunlight";
  - "one-hit KO" is hyphenated, and the page links it to the Moves tab showing just those moves (Sturdy, Anticipation; Liquid Ooze links "drain" the same way);
  - an ability says when it makes the Pokémon immune (Lightning Rod and Storm Drain only redirect in this generation, and say so);
  - an ability with a chance says it (Honey Gather and Pickup: the page adds the numbers from the game itself);
  - Simple says what it does, not the cap on stat stages.
Abilities this module doesn't name keep PokeAPI's wording (a hack can add abilities; they have no text here).
"""

from __future__ import annotations

WORDS: dict[int, str] = {
    1: "Has no effect in battle.",
    2: "Makes it rain when it enters battle, until another weather replaces it.",
    3: "Raises Speed {+one stage} every turn.",
    4: "Can't be hit by critical hits.",
    5: "Immune to one-hit KO moves.",
    6: "Stops Self-Destruct, Explosion and Aftermath while it is in battle.",
    7: "Can't be paralyzed.",
    8: "Evasion {+1.25×} in a sandstorm, and takes no sandstorm damage.",
    9: "{+30%} chance to paralyze an attacker that makes contact.",
    10: "Immune to Electric moves; they heal it {+1/4 max HP} instead.",
    11: "Immune to Water moves; they heal it {+1/4 max HP} instead.",
    12: "Can't be infatuated or hit by Captivate.",
    13: "Cancels the effects of weather while it is in battle.",
    14: "Its moves are {+1.3×} as accurate.",
    15: "Can't fall asleep.",
    16: "Becomes the type of the move that hit it.",
    17: "Can't be poisoned.",
    18: "Immune to Fire moves; each one blocked powers up its own Fire moves {+1.5×}.",
    19: "Blocks the extra effects of moves that hit it.",
    20: "Can't be confused.",
    21: "Can't be forced out of battle.",
    22: "Lowers the opponents' Attack {+one stage} when it enters battle.",
    23: "Opponents can't flee or switch out.",
    24: "Hurts an attacker that makes contact for {+1/8} of its max HP.",
    25: "Only super-effective moves, Fire Fang and indirect damage can hurt it.",
    26: "Immune to Ground moves.",
    27: "{+30%} chance to poison, paralyze or put to sleep an attacker that makes contact.",
    28: "Passes burn, paralysis or poison on to whoever caused it.",
    29: "Other Pokémon can't lower its stats.",
    30: "Cures any status condition when it switches out.",
    31: "In double battles, draws single-target Electric moves to itself. It is not immune to them.",
    32: "{+Doubles} the chance of its moves' extra effects.",
    33: "{+Doubles} Speed in rain.",
    34: "{+Doubles} Speed in sun.",
    35: "Has no effect in battle.",
    36: "Copies a random opponent's ability when it enters battle.",
    37: "{+Doubles} Attack.",
    38: "{+30%} chance to poison an attacker that makes contact.",
    39: "Can't flinch.",
    40: "Can't be frozen.",
    41: "Can't be burned.",
    42: "Steel-type opponents can't flee or switch out.",
    43: "Immune to sound-based moves.",
    44: "Heals {+1/16 max HP} every turn in rain.",
    45: "Brings a sandstorm when it enters battle, until another weather replaces it.",
    46: "Moves used on it cost {+1 extra PP}.",
    47: "Takes {+half} damage from Fire and Ice moves.",
    48: "Wakes from sleep {+twice as fast}.",
    49: "{+30%} chance to burn an attacker that makes contact.",
    50: "Always escapes from wild battles.",
    51: "Its accuracy can't be lowered.",
    52: "Its Attack can't be lowered by other Pokémon.",
    53: "{+10%} chance after a battle to pick up an item, if it holds none.",
    54: "Only attacks every other turn.",
    55: "Physical moves do {+1.5×} damage but are only {-0.8×} as accurate.",
    56: "{+30%} chance to infatuate an attacker that makes contact.",
    57: "{+1.5×} Sp. Atk if an ally has Minus.",
    58: "{+1.5×} Sp. Atk if an ally has Plus.",
    59: "Castform changes type and form with the weather.",
    60: "Its held item can't be taken.",
    61: "{+30%} chance each turn to cure a status condition.",
    62: "{+1.5×} Attack with a status condition.",
    63: "{+1.5×} Defense with a status condition.",
    64: "Moves that drain its HP hurt the user instead of healing it.",
    65: "Grass moves do {+1.5×} damage at 1/3 HP or less.",
    66: "Fire moves do {+1.5×} damage at 1/3 HP or less.",
    67: "Water moves do {+1.5×} damage at 1/3 HP or less.",
    68: "Bug moves do {+1.5×} damage at 1/3 HP or less.",
    69: "Takes no recoil damage.",
    70: "Brings sun when it enters battle, until another weather replaces it.",
    71: "Opponents can't flee or switch out, unless they fly or levitate.",
    72: "Can't fall asleep.",
    73: "Other Pokémon can't lower its stats.",
    74: "{+Doubles} Attack.",
    75: "Can't be hit by critical hits.",
    76: "Cancels the effects of weather while it is in battle.",
    77: "{+Doubles} evasion while confused.",
    78: "Immune to Electric moves; one raises its Speed {+one stage}.",
    79: "{+1.25×} damage against the same gender, {-0.75×} against the opposite.",
    80: "Raises Speed {+one stage} when it flinches.",
    81: "Evasion {+1.25×} in hail, and takes no hail damage.",
    82: "Eats its low-HP Berry at 1/2 HP instead of 1/4.",
    83: "A critical hit raises its Attack by {+6} stages.",
    84: "{+Doubles} Speed once its held item is used or lost.",
    85: "Takes {+half} damage from Fire moves and burns.",
    86: "{+Doubles} its stat changes.",
    87: "Immune to Water moves, which heal it {+1/4 max HP}; Fire moves do {-1.25×}. Loses {-1/8 max HP} each turn in sun, heals {+1/8 max HP} in rain.",
    88: "Raises Attack or Sp. Atk {+one stage} when it enters battle, whichever the opponents defend worse.",
    89: "Punching moves do {+1.2×} damage.",
    90: "Heals {+1/8 max HP} each turn when poisoned, instead of taking damage.",
    91: "Same-type moves do {+2×} damage instead of 1.5×.",
    92: "Multi-hit moves always hit five times.",
    93: "Cures status conditions each turn in rain.",
    94: "{+1.5×} Sp. Atk in sun, but loses {-1/8 max HP} each turn.",
    95: "{+1.5×} Speed with a status condition.",
    96: "All its moves become Normal-type.",
    97: "Critical hits do {+3×} damage instead of 2×.",
    98: "Only moves can hurt it, no other damage.",
    99: "Every move used by or against it hits.",
    100: "Always moves last within its priority bracket.",
    101: "Moves with 60 power or less do {+1.5×} damage.",
    102: "Can't get a status condition in sun.",
    103: "Can't use its held item, and the item does nothing.",
    104: "Its moves ignore the target's ability.",
    105: "Critical hits are more likely ({+one stage}).",
    106: "If a contact move knocks it out, the attacker loses {+1/4} of its max HP.",
    107: "Shivers when it enters battle if an opponent has a super-effective, one-hit KO, Self-Destruct or Explosion move.",
    108: "Shows the opponent's strongest move when it enters battle.",
    109: "Ignores the opponent's stat changes.",
    110: "Not-very-effective moves do {+double} damage.",
    111: "Takes {+1/4} less damage from super-effective moves.",
    112: "Attack and Speed are {-halved} for five turns after it enters battle.",
    113: "Normal and Fighting moves can hit Ghost-types.",
    114: "In double battles, draws single-target Water moves to itself. It is not immune to them.",
    115: "Heals {+1/16 max HP} each turn in hail, and takes no hail damage.",
    116: "Takes {+1/4} less damage from super-effective moves.",
    117: "Brings hail when it enters battle, until another weather replaces it.",
    118: "May pick up Honey after a battle.",
    119: "Shows an opponent's held item when it enters battle.",
    120: "Recoil moves do {+1.2×} damage.",
    121: "Arceus changes type and form to match its held Plate.",
    122: "Itself and its allies get {+1.5×} Attack and Sp. Def in sun.",
    123: "Sleeping opponents lose {+1/8} of their max HP each turn.",
}

# What an ability does outside battle in Platinum, which the Pokémon page shows only when "Show non-combat effects" is on. Every one is
# read from the game's own code (pret/pokeplatinum: src/overlay006/wild_encounters.c, src/pokemon.c, src/overlay005/daycare.c); a hack
# that changes one is not noticed here. "Leading your party" is the Pokémon in the first slot (an Egg does not count).
NONCOMBAT: dict[int, str] = {
    1: "Leading your party, {+halves} the wild encounter rate.",
    8: "Leading your party, {+halves} the wild encounter rate in a sandstorm.",
    9: "Leading your party, {+50%} of wild encounters are Electric-type (when the place has any).",
    22: "Leading your party, {+half} of the wild Pokémon 5 or more levels below it stay away (once it is over Lv 5).",
    28: "Leading your party, a wild Pokémon has its nature in {+50%} of encounters.",
    35: "Leading your party, {+doubles} the wild encounter rate.",
    40: "Anywhere in your party, Eggs hatch {+twice as fast}.",
    14: "Leading your party, wild Pokémon hold items more often: {+60%} the common one and {+20%} the rare one, instead of 50% and 5%.",
    42: "Leading your party, {+50%} of wild encounters are Steel-type (when the place has any).",
    46: "Leading your party, {+50%} of wild Pokémon are at the highest level they come at in that place.",
    49: "Anywhere in your party, Eggs hatch {+twice as fast}.",
    51: "Leading your party, {+half} of the wild Pokémon 5 or more levels below it stay away (once it is over Lv 5).",
    55: "Leading your party, {+50%} of wild Pokémon are at the highest level they come at in that place.",
    56: "Leading your party, wild Pokémon of the other gender appear {+2/3} of the time (when they have a gender).",
    71: "Leading your party, {+doubles} the wild encounter rate.",
    72: "Leading your party, {+50%} of wild Pokémon are at the highest level they come at in that place.",
    73: "Leading your party, {+halves} the wild encounter rate.",
    81: "Leading your party, {+halves} the wild encounter rate in snow.",
    95: "Leading your party, {+halves} the wild encounter rate.",
    99: "Leading your party, {+doubles} the wild encounter rate.",
}

# The wording PokeAPI uses for a Pokémon that has no entry above (a hack's new ability) is tidied the same way.
SAYINGS = [("strong sunlight", "sun"), ("One Hit KO", "one-hit KO"), ("one hit KO", "one-hit KO"), ("one-hit KO", "one-hit KO"),
           ("Pokemon", "Pokémon"), ("inflcting", "inflicting")]


def tidy(text: str) -> str:
    for old, new in SAYINGS:
        text = text.replace(old, new)
    return text
