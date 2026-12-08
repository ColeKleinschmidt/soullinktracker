"""The people of a game's map that a player goes looking for because of what they do: the move tutors, the one who teaches a Pokémon a move it knew
before and the one who makes it forget one. The map pack lists them (`pack.people`) so the map can show where each stands and the search can find them.

A person is found by what their script does, not by a list of names: the game's scripts are made of commands, each a number, and a script that opens
the move tutor's menu, or the move reminder's, is one. The numbers are the commands' places in the decompilation's table of them
(pret/pokeplatinum, include/data/scripts/scrcmd.h; Platinum, every region). A script that does several of them at once is the developers' test menu
and is skipped; a script no person on the map runs is skipped too.

Where they stand comes from the zone's event file, as items' do: the person's tile in the map they are in, the way they face and the kind of person they are
(a hiker, an old woman: their picture is that kind's, cut out of the game's own overworld sprites by `nds_sprites.overworld_sheet`).
"""

from __future__ import annotations

import struct
from typing import NamedTuple

FIRST_LOCAL_SCRIPT = 10000  # a zone's own scripts are numbered from here (a few people; see build_map_pack.read_items)

# What each kind of person does, as the commands their script uses, and how many of those must be there to be sure. (Commands: SelectPartyMonMove 454,
# ClearPartyMonMoveSlot 457, SelectMoveTutorPokemon 401, OpenMoveTutorMenu 548, CheckLearnedTutorMove 549, CheckHasLearnableTutorMoves 741,
# ShowMoveTutorMoveSelectionMenu 742, CheckHasLearnableReminderMoves 543, OpenMoveReminderMenu 545, CheckLearnedReminderMove 547.)
SERVICES: dict[str, tuple[frozenset[int], int]] = {
    "deleter": (frozenset({454, 457}), 2),
    "tutor": (frozenset({401, 548, 549, 741, 742}), 2),
    "relearner": (frozenset({543, 545, 547}), 3),
}
# The label of each kind, what they do (one line for the panel), and the words a search also finds them by.
LABELS = {
    "deleter": ("Move Deleter", "Makes a Pokémon forget a move, free: even a move it could not otherwise be rid of, like a Hidden Machine's.",
                ("forget", "forgetter", "delete", "remove a move", "erase")),
    "relearner": ("Move Relearner", "Teaches a Pokémon any move it can learn by levelling up, whether it has known it or not, for a Heart Scale.",
                  ("relearn", "remember", "reminder", "level up move", "heart scale")),
    "tutor": ("Move Tutor", "Teaches a Pokémon a move.", ("teach", "tutoring")),
}


class Person(NamedTuple):
    kind: str
    map: int
    x: int
    z: int
    sprite: int
    facing: int  # 0 up, 1 down, 2 left, 3 right


def _starts(blob: bytes) -> list[int]:
    """Where each script of a zone's script file begins: a table of offsets (each counted from its own place in the table) that ends at 0xFD13."""
    found, at = [], 0
    while at + 4 <= len(blob) and struct.unpack_from("<H", blob, at)[0] != 0xFD13:
        found.append(at + 4 + struct.unpack_from("<I", blob, at)[0])
        at += 4
    return found


def read_people(scripts: list[bytes], events: list[bytes], headers: list[tuple]) -> list[Person]:
    """The people of every map who offer one of the services above: [Person(kind, map, tile x, tile z, picture)], in map order."""
    found: list[Person] = []
    for index, row in enumerate(headers):
        if row[3] >= len(scripts):
            continue
        blob = scripts[row[3]]
        every = _starts(blob)
        if not every:
            continue
        starts = sorted(set(every))
        ends = {start: min(starts[i + 1] if i + 1 < len(starts) else len(blob), len(blob)) for i, start in enumerate(starts)}
        # What each script of the file does.
        does: dict[int, set[str]] = {}
        for start in starts:
            codes = {struct.unpack_from("<H", blob, at)[0] for at in range(start, ends[start] - 1)}
            kinds = {kind for kind, (need, enough) in SERVICES.items() if len(codes & need) >= enough}
            if len(kinds) == 1:
                does[start] = kinds
        if not does:
            continue
        zone = events[row[9]]
        at = 4 + struct.unpack_from("<I", zone, 0)[0] * 20
        runs: dict[int, tuple[int, int, int, int]] = {}
        for k in range(struct.unpack_from("<I", zone, at)[0]):
            person = struct.unpack_from("<16H", zone, at + 4 + 32 * k)
            runs.setdefault(person[5], (person[12], person[13], person[1], person[6]))
        for n, start in enumerate(every):
            for kind in does.get(start, ()):
                spot = next((runs[number] for number in (n + 1, FIRST_LOCAL_SCRIPT + n) if number in runs), None)
                if spot and not any(one.map == index and one.kind == kind and (one.x, one.z) == spot[:2] for one in found):
                    found.append(Person(kind, index, *spot))
    return found
