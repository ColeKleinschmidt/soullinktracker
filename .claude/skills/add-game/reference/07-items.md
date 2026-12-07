# Phase 7: items on the map

Goal: every item a player can pick up, find, or be handed is listed with its area, its spot on the overworld when it is outdoors, and its picture. The map shows them by kind (Items, Poké Balls, TMs, HMs, Berries, Key items) and Hidden as its own choice, and each area's panel lists "Items here".

All four sources are read by `read_items()` in `tools/build_map_pack.py`. Each pack row is `[area, x, y, item, count, how]`: `x`/`y` in overworld tiles or null inside, `how` 0 on the ground, 1 hidden, 2 given by someone. `itemNames` maps the item numbers used to names.

## 1. Items lying on the ground (item balls)

- **What they are**: people in the zone's event file (`zone_event.narc`), drawn with picture `ITEM_BALL` (87), whose script is `FIRST_ITEM_SCRIPT` (7000) + n.
- **Where the item is**: script n is the n-th script in one script file (Platinum: `scr_seq.narc` file 404, 328 scripts). Each starts `28 00 08 80 <item u16> 28 00 09 80 <count u16>` (SetVar 0x8008 item, SetVar 0x8009 count), then jumps to the shared pick-up routine. The builder finds the file as the one with over 100 scripts whose first five all start that way.
- **Find it in a new game**: `rom_probe.py ROM scripts 28000880` lists files containing SetVar 0x8008; the one with hundreds is it. Confirm the 7000 base in the decompilation's `script_ranges.h`.
- **Platinum**: 324 items, 168 outdoors.

## 2. Hidden items

- **What they are**: background events (the first list in the event file, 20 bytes each: u16 script, u16 type, i32 x, i32 z, i32 y, u16 facing, padding) of type `HIDDEN_ITEM_EVENT` (2), script `FIRST_HIDDEN_SCRIPT` (8000) + n.
- **Where the item is**: not in a script. Every 8000+ script is the same shared routine (scr_seq file 408 in Platinum: 284 entries pointing at one script that reads VAR 0x8000 to 0x8002). The game fills those from a table built into the main program: 8-byte rows `u16 item, u8 count, u8 reach (0 to 2), u16 padding (0), u16 number` (`HiddenItem` in the decompilation's `include/data/field/hidden_items.h`). The row whose `number` is n is the item for script 8000+n.
- **Find it in a new game**: `rom_probe.py ROM table "H:1-467 B:1-9 B:0-2 H:0 H:0-1000" --min 100 --where arm9` (raise the item cap for games with more items). `hidden_item_table()` finds it by the first six rows numbering 0 to 5 in order.
- **Platinum**: table at ARM9 0xea378, 257 rows (numbers 0 to 283 with gaps); 262 hidden spots, 143 outdoors.

## 3. Berry patches

- **What they are**: people with picture `SOFT_SOIL` (100), script 2800 in Platinum; field 7 of the person record is the patch number (0 to 117).
- **The berry**: a table in an overlay, one 4-byte row per patch (`u16 berry, u8 count, u8 0`). Platinum: overlay 57 at 0x220, 118 rows of berries 149 to 174 (`berry_patches()`; it refuses the table unless every row is a berry). The count's meaning is unconfirmed, so the app shows ×1.
- **Find it in a new game**: `rom_probe.py ROM table "H:149-212 B:1-9 B:0" --min 50 --where overlays`.

## 4. Items people give

- **What they are**: scripts in the zone's own script file (map header field 3) that set `28 00 04 80 <item u16> 28 00 05 80 <count u16>` (SetVar 0x8004 item, SetVar 0x8005 count) and call the common give-item routine.
- **The spot**: the builder finds which script holds the pattern (the largest script start before it) and the person in the zone who runs it. **A person's script is numbered from 1 in the order of the zone's own script file (index + 1); only a few (Cynthia's outdoors) use `FIRST_LOCAL_SCRIPT` (10000) + index, and 10201 is the shop clerk.** (An earlier build looked only for 10000 + index and found the giver of 6 of 94 scripts: the Explorer Kit and most gifts had no room or spot until this was fixed; the owner: "underground kit does not show as a gift item in eterna city".) A giver indoors puts the item in that room (`sub`), outdoors on the overworld; a note keyed by the old spot follows the item to its new one.
- **Leftover test scripts are not gifts.** A script that gives out many *different* items at once is the developers' test menu, not a person: Eterna City's script 10000 (zone script file 92) gives the Explorer Kit and then a Master Ball, Full Restore, Revive, balls, Moomoo Milk, the fossils, the evolution stones and the unused item "???". The builder keeps only the first give of any script with `TEST_MENU_GIVES` (15) or more gives (Eterna's has 19; the busiest real one, Hearthome's shard trader, has 11) and drops items named "???" (the game's unused numbers). The owner confirmed these are leftovers. Check a new game's longest scripts for the same thing. **A few real-looking gifts are also dead:** `NEVER_GIVEN` in `build_map_pack.py` ({(place name number, item): why}) drops the two Eterna City hand-overs no one can get in Platinum: the **Up-Grade** (Professor Oak's visit, whose Eterna building is left over from Diamond and Pearl; his speech about the Pokédex and the Kanto birds is in the zone's own text) and a **TM04 copy of the Condominiums woman** whose speech still says Recycle. Found by reading each zone script's own text bank (`headers[zone][5]` is its bank in `pl_msg.narc`) beside Serebii's Platinum item list. Check a new game's gifts the same way: print each gift script's first lines of text.
- **Platinum**: about 108 given items once those are gone, including the Bicycle, Town Map, Coin Case, Poffin Case, Explorer Kit, Super Rod, Works Key, Old Charm, SecretPotion and HMs. Some gifts use other patterns (the Old Rod, Good Rod); add patterns as they are found and list misses in the notes.

## TMs and HMs: which move, and its type

A TM or HM is shown as "TM27 - Return", with a disc coloured by the move's type (PokeAPI has `tm-<type>.png` for every type and `hm-<type>.png` for the types HMs have). The move each one teaches is a table in the main program: **100 different move numbers in a row, 92 TMs then 8 HMs** (Platinum: ARM9 0xf0bfc, TM01 Focus Punch ... TM24 Thunderbolt, TM27 Return ... HM01 Cut ... HM08 Rock Climb). `machine_moves()` in `build_map_pack.py` finds it by shape (the last 100 of a run of valid move numbers with at least 98 different ones), so a hack that changes TM moves is read correctly. The item numbers are `FIRST_TM_ITEM` (328) onward and `FIRST_HM_ITEM` (420) onward in Gen 4; the pack stores `machines: {item number: [move, type]}` and the web names and colours TMs from it (`groundItems` in `mapItems.ts`). Searching for "return" therefore finds TM27. Gen 5 numbers its TMs and HMs differently (95 TMs, 6 HMs, at other item numbers): redo the constants and the table size per game.

## Item kinds and pictures (web)

- `kindOfItem()` in `web/src/preview/mapItems.ts` sorts by the Gen 4 item numbers: balls 1 to 16, berries 149 to 212, TMs 328 to 419, HMs 420 to 427, key items 428 and up, everything else "item". Gen 5 numbers differ (more items, TMs and HMs at other numbers, key items scattered): make the ranges come from the game's profile or from the item data's pocket field, not from new hard-coded numbers.
- Pictures come from PokeAPI's sprite repository (`itemUrl` / `itemFile` in `web/src/lib/sprites.ts`): the name is lower-cased and hyphenated; camel-case game names are split first (TinyMushroom becomes tiny-mushroom); `ITEM_FILES` maps the names that differ (Parlyz Heal to paralyze-heal, Thunderstone to thunder-stone, X Defend to x-defense, X Special to x-sp-atk, Itemfinder to dowsing-machine); TMs share `tm-normal`, HMs use the blue `hm05`.
- **Check every picture exists** after building a pack: take every name in `itemNames`, apply the same name rules, and request `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/<file>.png` (a HEAD request each, in parallel). Add each missing one to `ITEM_FILES`. Platinum had ten misses.

## Picked up, and notes (what the website does with the rows)

- **Picked up, automatically, for items on the ground.** An item ball is a person on the map whose own **hide flag** (the fifth number of its 16-number record, `person[4]`) the game sets when it is picked up. The builder puts it on the row as a seventh number: `[area, x, y, item, count, how, flag]`. The reader already sends all the game's event flags; the server keeps the ones in `platinum.ITEM_FLAGS` that are set (`item_flags`), the page ticks the rows whose flag is set (`taken.ts`). Platinum: 329 balls, flags 1014 to 1339, all inside the flags already read; checked against a real save (only early-game areas set). For another game find the equivalent flag range and its first picked-up item in a real save. Hidden items (their own flag is `HIDDEN_ITEM_FLAGS_START + number`, base not yet found) and items people hand over have no known flag, so the player ticks those by hand (kept in the browser, per run).
- **Notes** ("Obtained from the Clown located between Poké Mart and Pokémon Center after answering his question correctly"): `tools/fetch_item_notes.py --database soullink_mock` reads Bulbapedia's item list of each area's page and writes `tools/data/item_notes.json`, keyed `area:item:x:y`; the builder and `tools/update_trainers.py` put it in the pack as `itemNotes`. A note is kept only when the match is certain (the page lists exactly one such item and the area has exactly one), and a handed-over item takes only a note about someone giving it, a lying one only a note about where it lies. **Only items someone hands over have a note** (the owner: "only gifted items should have description"; the tool skips ground and hidden ones, the page shows a note only for those). Platinum: 46 of the 105 handed-over items. The rest have none, not a guess; add a hand-written note by editing the JSON after the fetch.
- **A cost is shown only for what a shop sells** (the owner): an item no shop stocks has "---" where its price would be (the item page's heading and the Items tab's cards); selling prices are unchanged.
- **Shown:** the area panel's list (a tick box, greyed with a green check when you have it, the note under the name), the item page's "Where to find it", a tooltip on the map disc, which is also a button that opens the item's page over the map. **An item you already have is not drawn on the map**, whether or not its area is chosen.

## Gate

- Ground, hidden, berry and given counts recorded in the notes and matching the decompilation (or Bulbapedia's per-area item lists for a sample of areas).
- Every item name has a picture.
- **An item lies in one area.** Neighbouring zones list the same event at the same spot (Jubilife City and Route 202 both listed the hidden Stardust, so clicking Route 202 showed it); nine items were doubled. `read_items` keeps an overworld item only in the area that owns the 32-tile square under it (`square_area`), so no spot is listed twice. Run `tools/update_trainers.py` to refresh a database.
- In the preview, each kind filter shows its items on the map at close zoom, and an area's "Items here" lists the indoor ones.
