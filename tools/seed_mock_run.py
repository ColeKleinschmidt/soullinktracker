#!/usr/bin/env python3
"""Put a made-up two-player run in MongoDB, for the design preview.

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
MONS = {
    ME: [
        ("Sprout", "Turtwig", 18, party(1, 49, 54), "Route 201", "Miracle Seed", "Calm", "Overgrow", ["Razor Leaf", "Bite", "Withdraw", "Absorb"], {"friendship": 168, "gender": 1}),
        ("Biscuit", "Staravia", 18, party(2, 41, 48), "Route 202", "Oran Berry", "Jolly", "Intimidate", ["Wing Attack", "Quick Attack", "Double Team"], {"gender": 1}),
        ("Pebble", "Shinx", 15, party(3, 38, 40), "Route 203", "Magnet", "Brave", "Rivalry", ["Spark", "Bite", "Leer"], {}),
        ("Clover", "Croagunk", 14, party(4, 40, 40), "Route 204", "Soothe Bell", "Adamant", "Anticipation", ["Poison Sting", "Mud-Slap", "Astonish", "Taunt"], {"friendship": 212, "gender": 1}),
        ("Biff", "Machop", 16, party(5, 22, 46), "Route 205", "Black Belt", "Impish", "Guts", ["Karate Chop", "Low Kick", "Leer", "Focus Energy"], {}),
        ("Sparkle", "Ponyta", 15, party(6, 42, 42), "Valley Windworks", "Sitrus Berry", "Timid", "Run Away", ["Ember", "Flame Wheel", "Tail Whip", "Stomp"], {"shiny": True, "gender": 1}),
        ("Chime", "Bronzor", 15, box(1, 1), "Oreburgh Gate", "Metal Coat", "Relaxed", "Levitate", ["Confusion", "Hypnosis", "Tackle"], {"gender": 2}),
        ("Midnight", "Zubat", 12, box(1, 2), "Oreburgh Mine", None, "Hasty", "Inner Focus", ["Leech Life", "Bite", "Astonish"], {}),
        ("Mochi", "Buneary", 14, box(1, 3), "Eterna Forest", "Chesto Berry", "Naive", "Klutz", ["Pound", "Quick Attack", "Defense Curl"], {"gender": 1}),
        ("Boo", "Gastly", 16, box(1, 8), "Old Chateau", "Spell Tag", "Lonely", "Levitate", ["Lick", "Night Shade", "Hypnosis"], {}),
        ("Waffle", "Bidoof", 9, box(2, 1), "Route 206", None, "Docile", "Unaware", ["Tackle", "Headbutt"], {}),
    ],
    PARTNER: [
        ("Bubbles", "Piplup", 18, party(1, 52, 53), "Route 201", "Mystic Water", "Modest", "Torrent", ["Bubble Beam", "Peck", "Growl", "Water Sport"], {"friendship": 154, "gender": 1}),
        # Fainted, so the preview has a pair waiting to be confirmed.
        ("Noodle", "Kricketune", 17, party(2, 0, 55), "Route 202", "Silver Powder", "Sassy", "Swarm", ["Fury Cutter", "Leech Life", "Sing", "Growl"], {}),
        ("Nap", "Abra", 15, party(3, 36, 36), "Route 203", "Twisted Spoon", "Quiet", "Synchronize", ["Teleport", "Thunder Punch"], {"gender": 1}),
        ("Cocoa", "Cubone", 15, party(4, 41, 41), "Eterna Forest", "Leftovers", "Bold", "Rock Head", ["Bone Club", "Headbutt", "Tail Whip"], {}),
        ("Goldie", "Onix", 16, party(5, 42, 42), "Route 205", "Exp. Share", "Careful", "Rock Head", ["Rock Throw", "Rock Tomb", "Screech", "Bind"], {"shiny": True, "gender": 1}),
        ("Balloon", "Drifloon", 15, party(6, 50, 50), "Valley Windworks", "Oran Berry", "Mild", "Unburden", ["Gust", "Astonish", "Minimize"], {"gender": 1}),
        ("Mitten", "Snorunt", 14, box(1, 1), "Route 204", "Never-Melt Ice", "Rash", "Inner Focus", ["Powder Snow", "Bite", "Leer"], {"gender": 1}),
        ("Chompers", "Gible", 13, box(1, 2), "Oreburgh Gate", None, "Naughty", "Sand Veil", ["Tackle", "Dragon Rage", "Sand Attack", "Sandstorm"], {}),
        ("Twinkle", "Clefairy", 12, box(1, 3), "Oreburgh Mine", None, "Quirky", "Cute Charm", ["Pound", "Double Slap", "Sing"], {"gender": 1}),
        ("Ember", "Vulpix", 17, box(2, 4), "Route 206", "Charcoal", "Lax", "Flash Fire", ["Ember", "Quick Attack", "Will-O-Wisp"], {"gender": 1}),
        ("Dusk", "Houndour", 19, box(2, 5), "Route 209", None, "Hasty", "Early Bird", ["Ember", "Bite", "Smog"], {"shiny": True}),
    ],
}

# The linked pairs, by nickname, oldest first.
LINKS = [
    ("Sprout", "Bubbles"), ("Biscuit", "Noodle"), ("Pebble", "Nap"), ("Chime", "Chompers"),
    ("Midnight", "Twinkle"), ("Clover", "Mitten"), ("Sparkle", "Balloon"), ("Mochi", "Cocoa"),
    ("Biff", "Goldie"),
]
FALLEN = {"Midnight"}


BARRY = "mock:barry"
SECOND_RUN_ID = "mockrun00000000000000002"
SECOND_PLAYERS = {ME: ("MockPlayer", "Dawn", 11802, 40233), BARRY: ("Barry", "Barry", 7351, 52019)}
SECOND_MONS = {
    ME: [
        ("Tango", "Chimchar", 12, party(1, 30, 34), "Route 201", None, "Jolly", "Blaze", ["Scratch", "Leer", "Ember"], {}),
        ("Pudding", "Cherubi", 9, party(2, 26, 26), "Route 204", "Oran Berry", "Modest", "Chlorophyll", ["Tackle", "Leech Seed"], {"gender": 1}),
        ("Wisp", "Misdreavus", 11, box(1, 1), "Eterna Forest", None, "Timid", "Levitate", ["Growl", "Psywave"], {"gender": 1}),
    ],
    BARRY: [
        ("Rex", "Turtwig", 12, party(1, 35, 35), "Route 201", None, "Adamant", "Overgrow", ["Tackle", "Withdraw", "Absorb"], {}),
        ("Zap", "Pachirisu", 10, party(2, 18, 29), "Route 204", None, "Hasty", "Run Away", ["Quick Attack", "Spark"], {"gender": 1}),
        ("Rocky", "Geodude", 10, box(1, 1), "Eterna Forest", "Hard Stone", "Impish", "Sturdy", ["Tackle", "Rock Throw"], {}),
    ],
}

# A run nobody has played yet, so the rules prompt can be tried.
FRESH_RUN_ID = "mockrun00000000000000003"
FRESH_PLAYERS = {ME: ("MockPlayer", "Dawn", 62001, 1907), PARTNER: ("Sunny", "Lucas", 3320, 44810)}
FRESH_MONS = {
    ME: [("Cinder", "Chimchar", 5, party(1, 20, 20), "Route 201", None, "Brave", "Blaze", ["Scratch", "Leer"], {})],
    PARTNER: [("Puddle", "Piplup", 5, party(1, 21, 21), "Route 201", None, "Calm", "Torrent", ["Pound", "Growl"], {})],
}

# name, id, players, their Pokémon, linked nicknames, who fainted first in fallen pairs, age in days
RUNS = [
    ("Sinnoh Run", RUN_ID, PLAYERS, MONS, LINKS, {"Midnight": "theirs"}, 9),
    ("Hardcore Rematch", SECOND_RUN_ID, SECOND_PLAYERS, SECOND_MONS,
     [("Tango", "Rex"), ("Pudding", "Zap"), ("Wisp", "Rocky")], {"Wisp": "mine"}, 30),
    ("Fresh Start", FRESH_RUN_ID, FRESH_PLAYERS, FRESH_MONS, [], {}, 40),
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
            met_location=ids["locations"][met], met_level=min(level, 5 + roll.randrange(8)),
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
                             trainer_name, (trainer_id, secret_id), defeated=defeated)
    return snapshot, keys


def main() -> None:
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    if setting("MONGODB_DB", DEFAULT_DATABASE) == MOCK_DATABASE:
        raise SystemExit(f"The site is set to use '{MOCK_DATABASE}'. Not overwriting it.")
    try:
        store = MongoStore(uri, MOCK_DATABASE, one_run_per_player=False)
    except StorageError as error:
        raise SystemExit(str(error))
    database = store.client[MOCK_DATABASE]
    # Never clear a database that holds anyone who isn't made up.
    if database["users"].count_documents({"_id": {"$not": {"$regex": "^mock:"}}}):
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
        store.create_run({"_id": run_id, "name": run_name, "game": "platinum",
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
        me, partner = players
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
