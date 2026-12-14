"""Remembers every Pokémon seen on a save file.

Memory only shows where Pokémon are right now. The roster keeps the last known
details of any that disappear (released, traded, held on the PC cursor, or lost
to a reset) so they are never silently dropped.
"""

from __future__ import annotations

from .game_data import GameData
from .platinum import GameState

# A Pokémon can briefly be in neither the party nor a box while being moved, so
# it must stay gone this long, with the game still running, to count as missing.
# This is timed because unchanged game data is not uploaded again.
MISSING_AFTER_SECONDS = 10

# Bookkeeping stored with an entry but not shown on the dashboard.
ABSENT_SINCE = "absent_since"


def apply_snapshot(pokemon: dict[str, dict], state: GameState, game_data: GameData,
                   now: float) -> bool:
    """Update `pokemon` from one snapshot. Returns True if anything changed."""
    seen: dict[str, dict] = {}
    # Party slots come first, so they win if the same Pokémon appears twice.
    for slot in state.slots:
        key = slot.pokemon.key
        if key not in seen:
            entry = game_data.describe(slot.pokemon)
            entry.update(location=slot.area, box=slot.box, slot=slot.slot)
            seen[key] = entry

    changed = False
    for key, entry in seen.items():
        if pokemon.get(key) != entry:
            pokemon[key] = entry
            changed = True

    for key, entry in pokemon.items():
        if key in seen or entry["location"] in ("missing", "traded"):
            continue
        if state.unreadable:
            # An unreadable slot could be hiding any of the unseen Pokémon.
            changed |= entry.pop(ABSENT_SINCE, None) is not None
        elif ABSENT_SINCE not in entry:
            entry[ABSENT_SINCE] = now
            changed = True
    return changed


def settle(pokemon: dict[str, dict], now: float) -> bool:
    """Mark Pokémon that have been gone long enough. Returns True on changes.

    Only call this when the game is known to still match the last snapshot.
    """
    changed = False
    for entry in pokemon.values():
        since = entry.get(ABSENT_SINCE)
        if since is not None and now - since >= MISSING_AFTER_SECONDS:
            del entry[ABSENT_SINCE]
            entry.update(location="missing", box=None, slot=None)
            changed = True
    return changed
