# Game families: what each next game shares with Platinum

Everything here is **expected** from community knowledge; confirm each line with `rom_probe.py` and the sources named, and record the result in the game's notes file. Recommended order after Platinum: HeartGold/SoulSilver (most shared), then Diamond/Pearl (nearly free once the code is per-game), then Black/White, then Black 2/White 2.

## Diamond / Pearl (Gen 4, Sinnoh)

- **Shares with Platinum**: almost everything. Same Pokémon format (`pk4.py`; met location at the older offsets 0x7E/0x80, which `decode` already reads), same file formats, same overworld (minus Platinum's changes), same script ranges.
- **Differs**: file names (no `pl_` prefix: `poketool/personal/personal.narc`, `fielddata/encountdata/d_enc_data.narc` / `p_enc_data.narc`, `msgdata/msg.narc`), save layout and the RAM pointer (different addresses and block offsets: take them from PKHeX `SAV4DP`), wild tables (Diamond and Pearl differ from each other and from Platinum), trainers and gym teams, no Distortion World, a different Champion team and Elite Four levels.
- **Decompilation**: pret/pokediamond.
- **Game codes**: `ADA?` (Diamond), `APA?` (Pearl).
- **Watch for**: the location list and some areas differ from Platinum; Platinum-only hand-placed tables (Spear Pillar art, Distortion World marker) must not apply.

## HeartGold / SoulSilver (Gen 4, Johto and Kanto)

- **Shares with Platinum**: the Pokémon format (`pk4.py`), text format (`text_bank`), model and texture formats (`nds_models.py`), event file layout (expected), trainer record layout (expected; verify the 20-byte record).
- **Differs**: numbered file paths (`a/0/x/y`), so map each by content and size: personal data, learnsets, moves, items, trainer data, encounter data, map matrices, land data, events, scripts, text. Encounter layout (morning/day/night species for every grass slot, rock smash, Headbutt in its own data, radio slots, Bug-Catching Contest, Safari Zone). Two regions (Johto and Kanto). Save layout and RAM pointer (PKHeX `SAV4HGSS`). Larger PC? (check; Gen 4 boxes are 18 × 30 in all, expected). Following Pokémon (no data impact). Pokéwalker (ignore).
- **Decompilation**: pret/pokeheartgold (well documented `files/` tree names each numbered archive).
- **Game codes**: `IPK?` (HeartGold), `IPG?` (SoulSilver).
- **Key trainers**: 16 gym leaders, Elite Four twice (Lance as Champion), Team Rocket executives, Red. Rival (Silver) battles. The level cap order needs thought: Kanto gyms can be done in any order.
- **Starters**: 152, 155, 158.

## Black / White (Gen 5, Unova)

- **Differs from Platinum in nearly every format.** New Pokémon format (`pk5`: 136 box, 220 party, nature byte, hidden ability flag); 24 PC boxes; text format (different encryption, also numbered archives); map container and map header format; seasons; item numbers (TMs and HMs at different numbers); 649 species, 164 abilities; new encounter methods (dark grass, shaking grass, rippling water, dust clouds, bridge shadows).
- **Shares**: NDS file system, NARCs, BMD0/TEX0 basics (check for new texture formats), the soul link app itself.
- **Sources**: no complete pret decompilation (check the current state); PKHeX `SAV5BW`, `PK5`; Project Pokémon's Gen 5 research; the community map tools for Gen 5.
- **Game codes**: `IRB?` (Black), `IRA?` (White).
- **Starters**: 495, 498, 501.
- **Plan**: expect a new decoder, a new text reader, a new encounter reader, a new map reader. Do the per-game refactor first (`docs/ADDING_A_GAME.md`, "Code structure").

## Black 2 / White 2 (Gen 5)

- **Shares with Black/White**: formats (Pokémon, text, maps), mostly.
- **Differs**: map and areas (new areas, changed Unova), hidden grottoes, PWT, a different save layout (PKHeX `SAV5B2W2`), Key System (difficulty modes change trainer levels: decide which mode the level cap follows).
- **Game codes**: `IRE?` (Black 2), `IRD?` (White 2).
- **Starters**: 495, 498, 501 (Unova starters again).

## ROM hacks

Most popular soul link hacks are Platinum or HeartGold/SoulSilver based (Renegade Platinum, Sacred Gold / Storm Silver), or Black 2/White 2 based (Blaze Black 2 / Volt White 2). Use the `add-rom-hack` skill: the base game must be fully supported first.
