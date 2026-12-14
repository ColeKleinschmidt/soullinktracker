"""Which of one player's Pokémon is linked to which of their partner's.

A link names each Pokémon by its owner's place in the run and its identity, which
stays the same when it moves, evolves, levels up or is renamed. Either partner may
add or remove links. A Pokémon can be in only one link.
"""

from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Callable

from .accounts import AccountError, Player
from .service import Trackers
from .storage import AlreadyLinked, Store

# Between a player's place in a run and a Pokémon's identity.
SEPARATOR = "|"


def is_down(entry: dict) -> bool:
    """Fainted in the party. The game doesn't keep HP for boxed Pokémon."""
    return entry.get("location") == "party" and entry.get("hp") == 0 and not entry.get("is_egg")


def who_fell_first(mine: dict, theirs: dict) -> str | None:
    """Whose half is down, "mine" or "theirs". None when both are, since then
    nothing says which went first."""
    down = [who for who, entry in (("mine", mine), ("theirs", theirs)) if is_down(entry)]
    return down[0] if len(down) == 1 else None


def same_place_pairs(mine: dict[str, dict], theirs: dict[str, dict], taken: set[tuple[str, str]],
                     allowed: Callable[[dict, dict], bool] = lambda a, b: True,
                     declined: set[tuple[str, str]] = frozenset(),
                     given: set[tuple[int, int]] = frozenset()) -> list[tuple[str, str]]:
    """Pokémon that belong together because both players met them in one area.

    `mine` and `theirs` are each player's Pokémon by identity, and `taken` holds
    ("mine" or "theirs", identity) for those already linked. A pair is only made
    when each player has exactly one unlinked Pokémon from the area: with more,
    nobody can tell which goes with which. `declined` pairs were unlinked by a
    player, so they are not made again. `given` holds (area, species) for gifts,
    statics and trades: those don't count as the area's encounter, so they pair
    among themselves (the starters) and never get in the way of a wild catch.
    """
    def by_area(side: str, pokemon: dict[str, dict]) -> dict[int, list[str]]:
        areas: dict[int, list[str]] = {}
        for key, entry in pokemon.items():
            # An egg's area is not where it will count as met until it hatches.
            if (side, key) not in taken and not entry["is_egg"] and entry["location"] not in ("missing", "traded"):
                area = entry["met_location_id"]
                areas.setdefault(-area if (area, entry["species_id"]) in given else area, []).append(key)
        return areas

    ours, partners = by_area("mine", mine), by_area("theirs", theirs)
    pairs = []
    for area, keys in ours.items():
        others = partners.get(area, [])
        if area and len(keys) == 1 and len(others) == 1:
            pair = (keys[0], others[0])
            if pair not in declined and allowed(mine[pair[0]], theirs[pair[1]]):
                pairs.append(pair)
    return pairs


def _reference(tracking_key: str, pokemon_key: str) -> str:
    return f"{tracking_key}{SEPARATOR}{pokemon_key}"


def _sides(link: dict, player: Player) -> dict | None:
    """The link as this player sees it, or None if it isn't with their partner."""
    keys = dict(reference.split(SEPARATOR, 1) for reference in link["refs"])
    if set(keys) != {player.tracking_key, player.partner_key}:
        return None
    return {"id": link["_id"], "mine": keys[player.tracking_key],
            "theirs": keys[player.partner_key]}


class Links:
    def __init__(self, store: Store, trackers: Trackers) -> None:
        self._store = store
        self._trackers = trackers

    def list(self, player: Player) -> list[dict]:
        if not player.partner_key:
            return []
        stored = self._store.links(player.run["_id"])
        return [seen for link in stored if (seen := _sides(link, player))]

    def create(self, player: Player, mine: str, theirs: str) -> None:
        if not player.partner_key:
            raise AccountError("You need a partner to link Pokémon.", 409)
        for owner, key in ((player.tracking_key, mine), (player.partner_key, theirs)):
            if not self._trackers.get(owner).knows(key):
                raise AccountError("That Pokémon isn't in the current save.", 404)
        refs = [_reference(player.tracking_key, mine),
                _reference(player.partner_key, theirs)]
        run_id = player.run["_id"]
        # Links with someone who has left are kept in case they come back, but
        # must not stop these Pokémon being linked again.
        for link in self._store.links(run_id):
            if not _sides(link, player) and set(refs) & set(link["refs"]):
                self._store.remove_link(run_id, link["_id"])
        try:
            self._store.add_link({
                "_id": secrets.token_hex(12), "run_id": run_id, "refs": refs,
                "created_at": datetime.now(timezone.utc)})
        except AlreadyLinked:
            raise AccountError(
                "One of those Pokémon is already linked. Unlink it first.", 409) from None

    def remove(self, player: Player, link_id: str) -> None:
        # Only a link this player can see, so one run can't touch another's.
        # Removing one that is already gone is fine: the partner may have done it.
        if any(link["id"] == link_id for link in self.list(player)):
            self._store.remove_link(player.run["_id"], link_id)
