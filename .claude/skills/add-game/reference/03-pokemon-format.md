# Phase 3: the Pokémon format

Goal: every Pokémon in the party and PC decodes to exactly what the game's own summary screen shows.

## Generation 4 (Diamond, Pearl, Platinum, HeartGold, SoulSilver): `tracker/pk4.py`

Already written and checked against pret/pokeplatinum and PKHeX. HeartGold/SoulSilver should need no decoder change, only checks.

- **Sizes**: 136 bytes in a box (`BOX_SIZE`), 236 in the party (`PARTY_SIZE`: the box part plus 100 bytes of battle stats).
- **Header** (8 bytes, plain): PID u32, flags u16, checksum u16.
- **Four 32-byte blocks** (A, B, C, D), stored shuffled. The order is `BLOCK_ORDER[((PID >> 13) & 31) % 24]`.
- **Encryption**: blocks XOR'd with the game's LCRNG seeded by the checksum (`crypt`); the party stats seeded by the PID.
- **Checksum**: 16-bit sum of the 64 decrypted words of the blocks. A slot whose checksum fails is `CorruptPokemon`.
- **Half-decrypted memory**: the game flips the "decrypted" flags (bit 0 party, bit 1 box) before it finishes, so a snapshot can catch it mid-way. `_either_way` tries both readings and keeps the one that validates. Keep this for every generation.
- **Fields after unshuffling** (offsets in the 136-byte structure): species 0x08, held item 0x0A, TID 0x0C, SID 0x0E, experience 0x10, friendship 0x14 (steps to hatch for an egg), ability 0x15, EVs 0x18 to 0x1D, moves 0x28 (4 × u16), IV word 0x38 (5 bits per stat, bit 30 egg, bit 31 nicknamed), gender and form at 0x40, nickname 0x48, egg location 0x44 and met location 0x46 (Platinum and later; Diamond/Pearl only had 0x7E and 0x80, so read both), OT name 0x68, met level 0x84 & 0x7F.
- **Identity** (`Pokemon.key`): PID plus SID and TID. It survives evolving, moving, levelling and renaming, and is what links are keyed by.
- **Level**: from the party stats when in the party; from experience and the species' growth curve in a box (`GameData.level_for`).
- **HP in a box**: the PC does not store HP, so `GameData.full_hp` works out the maximum.
- **Species cap**: `decode` rejects species above 493. A hack that adds species must raise this from its data (the species count of its personal NARC), not by editing the constant.

## Generation 5 (Black, White, Black 2, White 2)

Expected (verify against PKHeX's `PK5.cs` and Project Pokémon before writing code):

- Same block shuffle and encryption scheme as Gen 4; 136 bytes in a box, but the party size is 220 bytes, not 236.
- Field changes: nature has its own byte (it is no longer only PID % 25), hidden abilities flag, different location numbering (Unova's location list).
- Write `tracker/pk5.py` beside `pk4.py` with the same `decode` contract (None for empty, `CorruptPokemon` for bad), sharing the crypt and checksum helpers if they are truly the same. Do not fork `pk4.py`.

## How to check (the oracle is the game itself)

1. On a real save, open each party Pokémon's summary in the game and compare every value the dashboard shows: species, nickname, level, nature, ability, held item, moves, HP, OT, met place and level, gender, shiny.
2. Cover the hard cases: a shiny, an egg, a nicknamed one, a traded one (different OT), one holding an item, a female and a genderless one, one with a form (Unown, Shellos, Burmy, Rotom in Platinum), one met in a gift or trade (its met place matters for soul linking), one caught by a non-English trainer if possible.
3. Box the party and compare again (box decoding takes the other path: no party stats, level from experience).
4. Note anything that differs in the notes file, fix, repeat.

`tools/fake_snapshot.py` and `tools/seed_mock_run.py` build encrypted Pokémon the same way the game does; use them to write a regression test for any tricky case once it is understood.

## What the server sends the screens

`tracker/game_data.py` `describe()` turns a decoded Pokémon into the dashboard's fields (names, types, nature effects, move details, met location name). Names come from the game data file (phase 4). For a new generation, `GameData` must load that generation's data file; do not merge generations into one file.

## Gate

Every party and box Pokémon on two different saves matches the summary screens, including the hard cases above, and no slot is unreadable.
