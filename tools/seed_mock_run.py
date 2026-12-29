#!/usr/bin/env python3
"""Put made-up runs in MongoDB (Soul Links of two players, and a Nuzlocke of one), for the design preview.

    .venv/Scripts/python tools/seed_mock_run.py

It only ever writes to the database named below, never to the live site's one.
Each player's Pokémon are built as encrypted game memory, like the Lua script
copies, then read and saved by the tracker's own code. So the database holds only
what the tracker can really get from a game. Running it again starts over.
"""

from __future__ import annotations

import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from fake_snapshot import make_pokemon, make_snapshot  # noqa: E402

from tracker.config import DEFAULT_DATABASE, setting  # noqa: E402
from tracker.game_data import GameData  # noqa: E402
from tracker.service import TrackerService  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402

MOCK_DATABASE = "soullink_mock"
APP_COLLECTION = "run_extras"  # faint decisions and rules, which no game holds
RUN_ID = "mockrun00000000000000001"
ME, PARTNER = "mock:you", "mock:sunny"
# user id: (account name, trainer name, trainer id, secret id)
PLAYERS = {ME: ("MockPlayer", "Dawn", 24351, 6121), PARTNER: ("Sunny", "Lucas", 50877, 31009)}


def party(slot, hp, max_hp):
    return {"slot": slot, "hp": hp, "max_hp": max_hp}


def box(number, slot):
    return {"box": number, "slot": slot}


# nickname: species, level, where, met at, item, nature, ability, moves, extras
# extras: gender (1 female, 2 none), shiny, friendship, met (the level it was caught at; it has to be a level the
# place gives, see below).
# The main run is early in the story, just before Commander Mars at Valley Windworks: nothing is
# above level 17, nobody has fainted, and the only held items are ones a trainer could have found by then.
# Every Pokémon is one the game has at the place it was met (its wild table, day or night, read from
# pret/pokeplatinum res/field/maps/*/encounters.json; no swarms, Poké Radar or Surf, which come later), at a level that
# place gives, with moves that species has by then. Each linked pair shares its place and has different first types
# (the partner type clause is on). The starters are given on Route 201 at level 5. Floaroma Meadow has no grass, so
# nothing is met there.
MONS = {
    ME: [
        ("Sprout", "Turtwig", 17, party(1, 49, 52), "Route 201", "Oran Berry", "Calm", "Overgrow", ["Withdraw", "Absorb", "Razor Leaf", "Curse"], {"friendship": 168, "gender": 1, "met": 5}),
        ("Pip", "Staravia", 15, party(2, 41, 44), "Route 202", None, "Jolly", "Intimidate", ["Growl", "Quick Attack", "Wing Attack", "Double Team"], {"gender": 1, "met": 4}),
        ("Volt", "Shinx", 14, party(3, 36, 38), "Route 203", "Cheri Berry", "Brave", "Rivalry", ["Tackle", "Leer", "Charge", "Spark"], {"met": 5}),
        ("Clover", "Budew", 13, party(4, 34, 34), "Route 204", None, "Calm", "Natural Cure", ["Growth", "Water Sport", "Stun Spore", "Mega Drain"], {"friendship": 130, "gender": 1, "met": 4}),
        ("Sparkle", "Buizel", 15, party(5, 42, 42), "Valley Windworks", None, "Timid", "Swift Swim", ["Growl", "Water Sport", "Quick Attack", "Water Gun"], {"shiny": True, "gender": 1, "met": 10}),
        ("Echo", "Zubat", 15, party(6, 22, 46), "Oreburgh Gate", None, "Hasty", "Inner Focus", ["Leech Life", "Supersonic", "Astonish", "Bite"], {"met": 6}),
        ("Pebble", "Geodude", 14, box(1, 1), "Oreburgh Mine", "Pecha Berry", "Impish", "Sturdy", ["Tackle", "Defense Curl", "Mud Sport", "Rock Polish"], {"met": 5}),
        ("Mochi", "Bidoof", 14, box(1, 2), "Lake Verity", "Rawst Berry", "Naive", "Unaware", ["Growl", "Defense Curl", "Rollout", "Headbutt"], {"gender": 1, "met": 4}),
        ("Chime", "Onix", 14, box(1, 3), "Oreburgh Mine", None, "Relaxed", "Sturdy", ["Screech", "Bind", "Rock Throw", "Harden"], {"met": 7}),
        ("Waffle", "Kricketot", 9, box(2, 1), "Route 202", None, "Docile", "Shed Skin", ["Growl", "Bide"], {"met": 3}),
    ],
    PARTNER: [
        ("Bubbles", "Piplup", 17, party(1, 52, 53), "Route 201", None, "Modest", "Torrent", ["Growl", "Bubble", "Water Sport", "Peck"], {"friendship": 154, "gender": 1, "met": 5}),
        ("Noodle", "Kricketune", 17, party(2, 55, 55), "Route 202", None, "Sassy", "Swarm", ["Growl", "Bide", "Fury Cutter", "Leech Life"], {"met": 3}),
        ("Nap", "Abra", 15, party(3, 36, 36), "Route 203", "Aspear Berry", "Quiet", "Synchronize", ["Teleport"], {"gender": 1, "met": 5}),
        ("Goldie", "Pachirisu", 16, party(4, 42, 42), "Valley Windworks", None, "Careful", "Run Away", ["Growl", "Bide", "Quick Attack", "Charm"], {"shiny": True, "gender": 1, "met": 10}),
        ("Midnight", "Zubat", 12, party(5, 31, 31), "Oreburgh Mine", None, "Mild", "Inner Focus", ["Leech Life", "Supersonic", "Astonish"], {"met": 6}),
        ("Slick", "Shellos", 14, party(6, 40, 40), "Valley Windworks", None, "Calm", "Sticky Hold", ["Mud-Slap", "Mud Sport", "Harden", "Water Pulse"], {"met": 10}),
        ("Mitten", "Beautifly", 14, box(1, 1), "Route 204", "Oran Berry", "Rash", "Swarm", ["Absorb", "Gust", "Stun Spore"], {"gender": 1, "met": 4}),
        ("Quack", "Psyduck", 15, box(1, 2), "Oreburgh Gate", None, "Naughty", "Damp", ["Scratch", "Tail Whip", "Water Gun", "Water Sport"], {"met": 6}),
        ("Cocoa", "Starly", 13, box(1, 3), "Lake Verity", None, "Bold", "Keen Eye", ["Growl", "Quick Attack", "Wing Attack", "Double Team"], {"met": 4}),
        ("Nibbles", "Bidoof", 9, box(2, 4), "Route 202", None, "Lax", "Simple", ["Tackle", "Growl", "Defense Curl", "Rollout"], {"gender": 1, "met": 3}),
    ],
}

# The linked pairs, by nickname, oldest first. The two shinies are linked to each other. Mochi and Cocoa (both Lake
# Verity's Normal types, which the type clause will not link), and the second catches Chime, Waffle, Slick and
# Nibbles, are left unlinked.
LINKS = [
    ("Sprout", "Bubbles"), ("Pip", "Noodle"), ("Volt", "Nap"), ("Echo", "Quack"),
    ("Pebble", "Midnight"), ("Clover", "Mitten"), ("Sparkle", "Goldie"),
]
FALLEN: set[str] = set()


BARRY = "mock:barry"
SECOND_RUN_ID = "mockrun00000000000000002"
SECOND_PLAYERS = {ME: ("MockPlayer", "Dawn", 11802, 40233), BARRY: ("Barry", "Barry", 7351, 52019)}
SECOND_MONS = {
    ME: [
        ("Tango", "Chimchar", 12, party(1, 30, 34), "Route 201", None, "Jolly", "Blaze", ["Scratch", "Leer", "Ember"], {"met": 5}),
        ("Pudding", "Budew", 9, party(2, 26, 26), "Route 204", "Oran Berry", "Modest", "Natural Cure", ["Absorb", "Growth", "Water Sport"], {"gender": 1, "met": 9}),
        ("Wisp", "Gastly", 13, box(1, 1), "Eterna Forest", None, "Timid", "Levitate", ["Hypnosis", "Lick", "Spite"], {"gender": 1, "met": 13}),
    ],
    BARRY: [
        ("Rex", "Turtwig", 12, party(1, 35, 35), "Route 201", None, "Adamant", "Overgrow", ["Tackle", "Withdraw", "Absorb"], {"met": 5}),
        ("Zap", "Shinx", 10, party(2, 18, 29), "Route 204", None, "Hasty", "Rivalry", ["Tackle", "Leer", "Charge"], {"gender": 1, "met": 9}),
        ("Hopper", "Buneary", 11, box(1, 1), "Eterna Forest", "Oran Berry", "Impish", "Run Away", ["Pound", "Defense Curl"], {"met": 11}),
    ],
}

# A run nobody has played yet, so the rules prompt can be tried.
FRESH_RUN_ID = "mockrun00000000000000003"
FRESH_PLAYERS = {ME: ("MockPlayer", "Dawn", 62001, 1907), PARTNER: ("Sunny", "Lucas", 3320, 44810)}
FRESH_MONS = {
    ME: [("Cinder", "Chimchar", 5, party(1, 20, 20), "Route 201", None, "Brave", "Blaze", ["Scratch", "Leer"], {"met": 5})],
    PARTNER: [("Puddle", "Piplup", 5, party(1, 21, 21), "Route 201", None, "Calm", "Torrent", ["Pound", "Growl"], {"met": 5})],
}

# A Nuzlocke on one's own (the example the start page shows): the same early point in the story, before Commander Mars. The two that fell are kept in Box 2, where a player puts them.
SOLO_RUN_ID = "mockrun00000000000000004"
SOLO_PLAYERS = {ME: ("MockPlayer", "Dawn", 33411, 9187)}
SOLO_MONS = {
    ME: [
        ("Cinder", "Monferno", 17, party(1, 52, 55), "Route 201", "Oran Berry", "Adamant", "Blaze", ["Scratch", "Ember", "Taunt", "Fury Swipes"], {"friendship": 175, "met": 5}),
        ("Wren", "Staravia", 16, party(2, 47, 49), "Route 202", None, "Adamant", "Intimidate", ["Growl", "Quick Attack", "Wing Attack", "Double Team"], {"gender": 1, "met": 4}),
        ("Spark", "Shinx", 15, party(3, 41, 42), "Route 203", "Cheri Berry", "Hasty", "Rivalry", ["Tackle", "Leer", "Charge", "Spark"], {"gender": 1, "met": 5}),
        ("Petal", "Budew", 14, party(4, 36, 36), "Route 204", None, "Modest", "Natural Cure", ["Growth", "Water Sport", "Stun Spore", "Mega Drain"], {"gender": 1, "friendship": 120, "met": 4}),
        ("Rumble", "Geodude", 15, party(5, 44, 44), "Oreburgh Mine", "Pecha Berry", "Impish", "Sturdy", ["Tackle", "Defense Curl", "Mud Sport", "Rock Polish"], {"met": 5}),
        ("Dusk", "Zubat", 15, party(6, 28, 46), "Oreburgh Gate", None, "Hasty", "Inner Focus", ["Leech Life", "Supersonic", "Astonish", "Bite"], {"met": 6}),
        ("Bucky", "Bidoof", 14, box(1, 1), "Lake Verity", "Rawst Berry", "Naive", "Unaware", ["Growl", "Defense Curl", "Rollout", "Headbutt"], {"gender": 1, "met": 4}),
        ("Gale", "Buizel", 15, box(1, 2), "Valley Windworks", None, "Timid", "Swift Swim", ["Growl", "Water Sport", "Quick Attack", "Water Gun"], {"gender": 1, "met": 10}),
        ("Tiny", "Kricketot", 9, box(2, 1), "Route 202", None, "Docile", "Shed Skin", ["Growl", "Bide"], {"met": 3}),
        ("Quackers", "Psyduck", 15, box(2, 2), "Oreburgh Gate", None, "Naughty", "Damp", ["Scratch", "Tail Whip", "Water Gun", "Water Sport"], {"met": 6}),
    ],
}
# Who fell, by nickname, and how many hours ago (each is recorded as it was when it fainted: in the party, with no HP).
SOLO_FALLEN = {"Tiny": 100, "Quackers": 30}

# name, id, players, their Pokémon, linked nicknames, who fainted first in fallen pairs, age in days
RUNS = [
    ("Sinnoh Run", RUN_ID, PLAYERS, MONS, LINKS, {}, 9),
    ("Hardcore Rematch", SECOND_RUN_ID, SECOND_PLAYERS, SECOND_MONS,
     [("Tango", "Rex"), ("Pudding", "Zap"), ("Wisp", "Hopper")], {"Wisp": "mine"}, 30),
    ("Fresh Start", FRESH_RUN_ID, FRESH_PLAYERS, FRESH_MONS, [], {}, 40),
    ("Sinnoh Nuzlocke", SOLO_RUN_ID, SOLO_PLAYERS, SOLO_MONS, [], {}, 12),
]


def build_save(user: str, game: GameData, players: dict, mons: dict) -> tuple[str, dict[str, str]]:
    """One player's game memory, and each nickname's Pokémon identity."""
    _, trainer_name, trainer_id, secret_id = players[user]
    data = game._data
    ids = {table: {name: int(number) for number, name in data[table].items()}
           for table in ("moves", "items", "abilities", "locations")}
    species_ids = {info["name"]: int(number) for number, info in data["species"].items()}
    in_party: dict[int, bytes] = {}
    boxes: dict[tuple[int, int], bytes] = {}
    keys = {}
    for nickname, species, level, where, met, item, nature, ability, moves, extra in mons[user]:
        roll = random.Random(f"{user}:{nickname}")  # same data every time
        # The game works out nature and shininess from the personality value.
        while True:
            pid = roll.getrandbits(32)
            if extra.get("shiny"):
                low = pid & 0xFFFF
                pid = (trainer_id ^ secret_id ^ low ^ roll.randrange(8)) << 16 | low
            shiny = (trainer_id ^ secret_id ^ (pid >> 16) ^ (pid & 0xFFFF)) < 8
            if pid % 25 == data["natures"].index(nature) and shiny == bool(extra.get("shiny")):
                break
        number = species_ids[species]
        growth = data["growth"][str(data["species"][str(number)]["growth"])]
        ivs = tuple(roll.randrange(32) for _ in range(6))
        evs = tuple(roll.randrange(level * 2) if roll.randrange(3) else 0 for _ in range(6))
        if "hp" in where:
            # The listed numbers say how hurt it is; the true maximum comes from the game's formula.
            full = game.full_hp(number, level, ivs[0], evs[0])
            where = {**where, "hp": round(full * where["hp"] / where["max_hp"]), "max_hp": full}
        raw = make_pokemon(
            number, pid=pid, nickname=nickname, trainer=(trainer_id, secret_id),
            trainer_name=trainer_name, experience=growth[level - 1],
            party=(level, where["hp"], where["max_hp"]) if "hp" in where else None,
            met_location=ids["locations"][met], met_level=extra.get("met", min(level, 5 + roll.randrange(8))),
            held_item=ids["items"][item] if item else 0, ability=ids["abilities"][ability],
            moves=tuple(ids["moves"][move] for move in moves),
            gender=extra.get("gender", 0), friendship=extra.get("friendship", 70 + roll.randrange(60)),
            ivs=ivs, evs=evs,
        )
        if "hp" in where:
            in_party[where["slot"]] = raw
        else:
            boxes[(where["box"], where["slot"])] = raw
        keys[nickname] = f"{pid:08x}-{secret_id:04x}{trainer_id:04x}"
    # The first player has beaten a few trainers on Route 203 and Roark; the other fewer.
    defeated = (3, 322, 323, 355, 246) if user == next(iter(players)) else (3, 322)
    snapshot = make_snapshot([in_party[slot] for slot in sorted(in_party)], boxes,
                             trainer_name, (trainer_id, secret_id), defeated=defeated, gender=int(trainer_name == "Dawn"))
    return snapshot, keys


def main() -> None:
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    if setting("MONGODB_DB", DEFAULT_DATABASE) == MOCK_DATABASE:
        raise SystemExit(f"The site is set to use '{MOCK_DATABASE}'. Not overwriting it.")
    try:
        store = MongoStore(uri, MOCK_DATABASE)
    except StorageError as error:
        raise SystemExit(str(error))
    database = store.client[MOCK_DATABASE]
    # Never clear a database that holds anyone who isn't made up (the example run's two players are, and tools/publish_example.py puts them here to be photographed).
    if database["users"].count_documents({"_id": {"$not": {"$regex": "^(mock|example):"}}}):
        raise SystemExit(f"'{MOCK_DATABASE}' holds other accounts. Nothing was changed.")
    for name in ("users", "saves", "links", APP_COLLECTION):
        database[name].delete_many({})
    # Dropped rather than emptied, which also removes the one-run-per-player index.
    database["runs"].drop()

    now = datetime.now(timezone.utc)
    game = GameData()
    link_number = 0
    for run_name, run_id, players, mons, links, fallen_pairs, age_days in RUNS:
        for user, (account, *_) in players.items():
            store.save_user({"_id": user, "name": account, "avatar": None})
        solo = len(players) == 1
        store.create_run({"_id": run_id, "name": run_name, "game": "platinum", "mode": "nuzlocke" if solo else "soullink",
                          "members": list(players), "invite": f"MOCK{run_id[-6:]}",
                          "created_at": now - timedelta(days=age_days)})
        keys: dict[str, str] = {}
        entries: dict[str, dict] = {}
        for user in players:
            snapshot, found = build_save(user, game, players, mons)
            keys.update(found)
            service = TrackerService(store, f"{run_id}/{user}", game_data=game)
            service.upload(snapshot, "mock", 0.0)
            state = service.state()
            if state["status"] != "ok" or state["unreadable"] or len(state["pokemon"]) != len(mons[user]):
                raise SystemExit(f"The tracker could not read {user}'s mock game: {state['message']}")
            entries.update({entry["key"]: entry for entry in state["pokemon"]})

        fallen = {}
        me, partner = next(iter(players)), (None if solo else list(players)[1])
        if solo:
            for nickname, hours in SOLO_FALLEN.items():
                entry = entries[keys[nickname]]
                fallen[keys[nickname]] = {"at": now - timedelta(hours=hours), "first": None,
                                          "mine": {**entry, "location": "party", "box": None, "slot": 6, "hp": 0, "max_hp": entry.get("full_hp")}}
        for index, (mine, theirs) in enumerate(links):
            link_id = f"mocklink{run_id[-2:]}{index:014}"
            linked_at = now - timedelta(days=age_days - 1) + timedelta(hours=17 * index)
            store.add_link({"_id": link_id, "run_id": run_id, "created_at": linked_at,
                            "refs": [f"{run_id}/{me}|{keys[mine]}", f"{run_id}/{partner}|{keys[theirs]}"]})
            if mine in fallen_pairs:
                fallen[link_id] = {"at": now - timedelta(days=3, hours=index), "first": fallen_pairs[mine],
                                   "mine": entries[keys[mine]], "theirs": entries[keys[theirs]]}
        database[APP_COLLECTION].insert_one({
            "_id": run_id, "fallen": fallen, "dismissed": [], "rules": {}, "rulesSet": run_id != FRESH_RUN_ID,
            "status": {user: "ok" for user in players}})
    counts = {name: database[name].count_documents({})
              for name in ("users", "runs", "saves", "links", APP_COLLECTION)}
    print(f"Seeded '{MOCK_DATABASE}': {counts}")
    store.close()


if __name__ == "__main__":
    main()
