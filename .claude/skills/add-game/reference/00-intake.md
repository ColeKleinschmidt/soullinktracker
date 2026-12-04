# Phase 0: intake

Goal: know exactly which game files you are dealing with, give the game an id, and open the notes file that will hold everything learned.

## 1. Identify each ROM

```
.venv/Scripts/python -X utf8 tools/rom_probe.py "<rom>" info
```

Record for each file:

- **Game code**: 4 letters at header offset 0x0C, shown by `info`. The last letter is the region/language (`E` US English, `P` Europe English, `D` German, `F` French, `I` Italian, `S` Spanish, `J` Japanese, `K` Korean). Platinum is `CPU?`, HeartGold `IPK?`, SoulSilver `IPG?`, Diamond `ADA?`, Pearl `APA?`, Black `IRB?`, White `IRA?`, Black 2 `IRE?`, White 2 `IRD?`. Verify these against the header; never trust the file name. (The owner's file named "Platinum (Europe)" reports `CPUE`.)
- **Revision**: header byte 0x1E, also shown by `info`. Different revisions can move code addresses.
- **SHA-1 of the file**: `certutil -hashfile "<rom>" SHA1` (Windows) or `sha1sum`. Lets you say exactly which copy was tested.
- **Size**, and for a hack its name and version.

A ROM hack almost always keeps its base game's code. Telling them apart is done by the map pack's fingerprint (a hash of everything extracted), never by the code alone.

## 2. Choose the game id

The id is stored on every run and keys the map pack (`<id>:<fingerprint>`), the web profile and the data files. Lower case, words joined by hyphens, no region: `platinum`, `heartgold`, `soulsilver`, `diamond`, `pearl`, `black`, `white`, `black2`, `white2`, `renegade-platinum`.

Paired versions (HeartGold and SoulSilver, Black and White) share almost everything, but their wild Pokémon differ, so they get separate ids and separate map packs. Their code can be shared.

## 3. Open the notes file

Copy [../templates/game-notes.md](../templates/game-notes.md) to `docs/games/<id>.md` and fill in the header. `docs/games/platinum.md` is the worked example: read it to see the level of detail expected.

Before opening the ROM, write an **Expected** subsection under each heading from:

- what Platinum does (the Platinum notes),
- the decompilation for that game, if there is one (see [12-game-families.md](12-game-families.md)),
- PKHeX's save classes for that game (save offsets and block layouts),
- Bulbapedia and Project Pokémon for formats and data,
- for a hack, the hack's own documentation.

Mark everything "expected" until checked. Wrong expectations are fine; unmarked guesses are not.

## 4. Gather the oracles now

You will need an independent source for every piece. List them in the notes file before you start:

| Piece | Oracle |
|---|---|
| Species, moves, abilities, items, type chart | PokeAPI (vanilla), the hack's docs (hack) |
| Wild encounters | Bulbapedia or Serebii area pages, PokeAPI encounters |
| Specials (gifts, statics, trades) | PokeAPI encounter methods, Bulbapedia |
| Items on the map | The decompilation's item tables, Bulbapedia's item lists per area |
| Trainers | The decompilation's trainer data, Bulbapedia's gym and Elite Four pages, the hack's trainer docs |
| Save layout | PKHeX source, the decompilation's save structs |
| The Pokémon format | The game's own summary screens on a real save |

## 5. Plan the work

Copy the checklist from the notes template into the notes file. Note which phases need the owner (phase 2 needs DeSmuME and a save; phase 10 needs them to run the live database update). Ask for those early.
