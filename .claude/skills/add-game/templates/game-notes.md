# <Game name>

- Game id: `<id>` (stored on runs, keys the map pack)
- Game codes and regions seen: `<code>` (<region>, revision <n>, SHA-1 <hash>, tested yes/no)
- Program fingerprint (`tools/rom_probe.py ROM program`): `<hash>`; in `programs.checked`, so playing together is on: <yes/no>
- Generation and engine family: <e.g. Gen 4, shares formats with Platinum>
- Based on: <vanilla game, for a hack; with version>
- Decompilation and sources: <pret repo, PKHeX classes, docs>
- Status: <phase reached; date>

Mark every fact **expected** until checked, then **verified (how)**.

## Files

| What | Path / place | Row size × count | Status |
|---|---|---|---|
| Map header table | | | |
| Map count | | | |
| Matrices | | | |
| Land data | | | |
| Area data / textures / buildings | | | |
| Events | | | |
| Scripts | | | |
| Wild encounters | | | |
| Species stats | | | |
| Learnsets | | | |
| Evolutions | | | |
| Moves | | | |
| Items | | | |
| Trainers (data, parties) | | | |
| Trainer pictures | | | |
| Text banks (places, items, classes, names) | | | |
| Hidden item table | | | |
| Berry table | | | |
| Type chart | | | |

## Reader

Where the save is in RAM (pointer, offset), each block's offset and size, game code address, what differs per region, which regions were tested, lag check result.

**Where the player is:** the offset of the saved Location (map, warp, x, z, facing), what proved it, and which of its parts are live (see `reference/02-live-reader.md`).

## Pokémon format

Sizes, encryption, block order, field differences from the previous game; which hard cases were checked on summary screens.

## Game data

Baseline source, extractor, result of the vanilla comparison, any explained differences, the type chart.

## Encounters

Layout, slot counts and odds, methods and times. Areas checked against the oracle (list them).

## Specials

Source, kinds found, ones added by hand (with source), starters.

## Map

Matrices used, special drawing, hand-placed areas (and why), squares left for the map editor.

## Items

Ground, hidden, berry and given counts; how each was found; missing pictures fixed.

Gifts: how many are placed by a person, a trigger tile or a sign, how many have no spot and why (`tools/find_gift.py ROM --all --pack DB`); the script file shared by several maps, if any (Platinum's Pal Pad); the hand-written file `tools/data/item_sources_<game>.json` (gifts, `noSource` with each reason and where it was checked).

Prizes: the stores that sell for something other than money (coins, Battle Points) and where their tables are; the hidden items' flag base and how it was proven.

## Trainers

Key classes, scripted places, double battles, milestone order, defeated flag base and how it was found, rivals decision.

## Web

Profile fields, theme, starters, new rules or filters.

## Known gaps

What is unverified or not done, in plain words.

## Checklist

- [ ] Notes complete
- [ ] Reader works, region(s) tested, speed-up unaffected
- [ ] Player location found and proved with a dump (or listed under Known gaps)
- [ ] Item pickup flags (balls, hidden items) found and checked against a save; item notes fetched
- [ ] Gifts placed (`tools/find_gift.py`); prize shops read; unobtainable items explained
- [ ] Live position chain found and watched through doors (or listed under Known gaps)
- [ ] Pokémon decode matches summary screens
- [ ] Game data equals baseline on vanilla
- [ ] Encounters match oracle (10+ areas)
- [ ] Specials listed, starters set
- [ ] Map checked edge to edge
- [ ] Empty map squares decided (sea, rock, forest or snow: `terrain` in `tools/data/layout_<id>.json`)
- [ ] Items counted, all pictures present
- [ ] Trainers checked, milestones ordered, flags verified
- [ ] Web profile, run creation, no Platinum assumptions
- [ ] Mock run seeded
- [ ] Published (mock, then live by the owner), TODO updated
