"""Run with: .venv/Scripts/python -m unittest discover -s tests

These use made-up data. They check the tracker's logic, not that the memory
addresses match a real game.
"""

import asyncio
import gzip
import hashlib
import http.server
import json
import os
import socket
import struct
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools"), str(ROOT / "tests")]

from fake_snapshot import encode_string, make_pokemon, make_snapshot  # noqa: E402

import uvicorn  # noqa: E402

from tracker import pk4, platinum  # noqa: E402
from tracker.accounts import (  # noqa: E402
    CACHE_SECONDS, INVITE_LENGTH, JOIN_ATTEMPTS, MAX_DEVICES, MAX_RUNS, PAIR_ATTEMPTS, PAIR_ATTEMPTS_ALL, PAIR_WINDOW_SECONDS,
    PAIRING_LENGTH, PAIRING_SECONDS, SESSION_SECONDS, AccountError, Accounts, clean_invite)
from tracker.config import (  # noqa: E402
    ConfigError, HelperDownload, Serving, helper_download, public_address, read_env_file, serving)
from tracker.diagnostics import log_failures  # noqa: E402
from tracker.discord import DiscordSignIn, Identity, SignInError  # noqa: E402
from tracker.game_data import GameData  # noqa: E402
from tracker.helper_hash import FOUND_SECONDS, MISSED_SECONDS, HelperHash, fetch_text, hash_file_url, parse_hash  # noqa: E402
from tracker.links import Links  # noqa: E402
from tracker.roster import MISSING_AFTER_SECONDS  # noqa: E402
from tracker.server import MAX_SNAPSHOT_BYTES, create_app  # noqa: E402
from tracker.service import (  # noqa: E402
    CONTACT_STALE_AFTER_SECONDS, HELPER_QUIET_SECONDS, PositionTrail, TrackerService, Trackers)
from tracker.storage import MemoryStore, StorageError  # noqa: E402


def sample(pid=0x12345678, **options):
    options.setdefault("nickname", "Sprout")
    return make_pokemon(387, pid=pid, **options)


class DecodingTests(unittest.TestCase):
    def test_cipher_uses_game_random_numbers(self):
        # From seed 0: state 0x6073, then 0xE97E7B6A. Keys are the top halves.
        self.assertEqual(pk4.crypt(bytes(4), 0), struct.pack("<HH", 0, 0xE97E))

    def test_block_order_matches_game_code(self):
        # pokeplatinum, shuffle case 3: A, B, C, D are at positions 0, 3, 1, 2.
        self.assertEqual(pk4.block_order(3 << 13), (0, 3, 1, 2))
        self.assertEqual(pk4.block_order(27 << 13), (0, 3, 1, 2))
        self.assertEqual(len(set(pk4.BLOCK_ORDER)), 24)

    def test_every_block_order_decodes(self):
        for shuffle in range(32):
            mon = pk4.decode(sample(pid=shuffle << 13 | 7, moves=(33, 71)))
            self.assertEqual((mon.species, mon.nickname, mon.moves), (387, "Sprout", (33, 71)))
            self.assertEqual((mon.trainer_name, mon.met_location), ("Dawn", 16))

    def test_party_stats(self):
        mon = pk4.decode(sample(party=(14, 38, 41)))
        self.assertEqual((mon.party.level, mon.party.hp, mon.party.max_hp), (14, 38, 41))

    def test_ivs_evs_and_gender(self):
        mon = pk4.decode(sample(ivs=(1, 2, 3, 4, 5, 31), evs=(6, 252, 8, 9, 10, 11), gender=1))
        self.assertEqual(mon.ivs, (1, 2, 3, 4, 5, 31))
        self.assertEqual(mon.evs, (6, 252, 8, 9, 10, 11))
        self.assertEqual(mon.gender, 1)
        described = GameData().describe(mon)
        # The game stores Speed before the special stats.
        self.assertEqual((described["ivs"]["speed"], described["ivs"]["sp_defense"]), (4, 31))
        self.assertEqual(described["gender"], "female")

    def test_nature_effects(self):
        # Nature numbers: 0 Hardy, 3 Adamant, 10 Timid.
        for pid, expected in ((0, (None, None)), (3, ("attack", "sp_attack")),
                              (10, ("speed", "attack"))):
            described = GameData().describe(pk4.decode(sample(pid=25 * 1000 + pid)))
            self.assertEqual((described["nature_raises"], described["nature_lowers"]), expected)

    def test_data_the_game_has_left_decrypted(self):
        raw = sample(party=(14, 38, 41))
        pid, _, check = struct.unpack_from("<IHH", raw)
        plain = (struct.pack("<IHH", pid, 3, check)
                 + pk4.crypt(raw[8:136], check) + pk4.crypt(raw[136:], pid))
        self.assertEqual(pk4.decode(plain), pk4.decode(raw))

    def test_flags_that_disagree_with_the_data(self):
        raw = sample(party=(14, 38, 41))
        pid, _, check = struct.unpack_from("<IHH", raw)
        expected = pk4.decode(raw)
        # Caught after the flags were set but before the data was decrypted.
        early = struct.pack("<IHH", pid, 3, check) + raw[8:]
        self.assertEqual(pk4.decode(early), expected)
        # Caught after the flags were cleared but before the data was encrypted.
        late = (struct.pack("<IHH", pid, 0, check)
                + pk4.crypt(raw[8:136], check) + pk4.crypt(raw[136:], pid))
        self.assertEqual(pk4.decode(late), expected)
        # Only one of the two regions finished.
        half = struct.pack("<IHH", pid, 3, check) + raw[8:136] + pk4.crypt(raw[136:], pid)
        self.assertEqual(pk4.decode(half), expected)

    def test_unbelievable_stats_are_rejected_either_way(self):
        raw = sample(party=(14, 38, 41))
        with self.assertRaisesRegex(pk4.CorruptPokemon, "battle stats"):
            pk4.decode(raw[:136] + b"\xff" * 100)

    def test_empty_slots(self):
        self.assertIsNone(pk4.decode(bytes(pk4.BOX_SIZE)))
        # The game encrypts its empty slots too.
        self.assertIsNone(pk4.decode(bytes(8) + pk4.crypt(bytes(128), 0)))

    def test_corrupt_data_is_rejected(self):
        raw = bytearray(sample())
        raw[20] ^= 0xFF
        with self.assertRaises(pk4.CorruptPokemon):
            pk4.decode(bytes(raw))

    def test_boxed_level_comes_from_experience(self):
        data = GameData()
        # Turtwig uses the medium-slow curve: level 5 starts at 135 experience.
        self.assertEqual(data.level_for(387, 134), 4)
        self.assertEqual(data.level_for(387, 135), 5)
        self.assertEqual(data.level_for(387, 10_000_000), 100)

    def test_types_match_generation_four(self):
        data = GameData()
        self.assertEqual(data.types(35, 0), ["Normal"])  # Clefairy, before Fairy
        self.assertEqual(data.types(413, 2), ["Bug", "Steel"])  # Wormadam Trash


HACK_DEX = {
    "species": {"387": {"name": "Turtwig", "types": ["Grass", "Dark"], "stats": [100, 68, 64, 31, 45, 55], "growth": "Fast"}},
    "forms": {"413": {"base": "Plant Cloak", "forms": [{"name": "Sandy Cloak", "types": ["Bug", "Fairy"]}, {"name": "Trash Cloak", "types": ["Bug", "Steel"]}]}},
    "moves": {"33": ["Tackle", "Dark", "special", 70, 100, 35]},
    "abilities": {"65": "Overgrow"},
    "items": {"4": "Poké Ball"},
}


class GameFromItsOwnDataTests(unittest.TestCase):
    """A run's game is described with the facts read out of its ROM (a hack changes them), and the baseline for what the ROM's data does not hold."""

    def test_the_games_own_facts_replace_the_baseline(self):
        data = GameData().with_dex(HACK_DEX)
        self.assertEqual(data.types(387, 0), ["Grass", "Dark"])
        self.assertEqual(data.types(413, 1), ["Bug", "Fairy"])  # a form's types
        self.assertEqual(data.types(413, 2), ["Bug", "Steel"])
        # Base HP 100 instead of Turtwig's 55: (2 * 100 + 31 + 0) * 50 // 100 + 50 + 10.
        self.assertEqual(data.full_hp(387, 50, 31, 0), (2 * 100 + 31) * 50 // 100 + 60)
        # The fast curve: level 5 starts at 100 experience (the medium-slow curve's is 135).
        self.assertEqual((data.level_for(387, 99), data.level_for(387, 100)), (4, 5))
        move = data.move(33)
        self.assertEqual((move["type"], move["category"], move["power"], move["pp"]), ("Dark", "special", 70, 35))

    def test_what_it_does_not_hold_stays_as_it_was(self):
        data = GameData().with_dex(HACK_DEX)
        base = GameData()
        self.assertEqual(data.types(25, 0), base.types(25, 0))
        self.assertEqual(data.move(85), base.move(85))
        self.assertEqual(data.location(16), base.location(16))
        # A move that deals fixed damage still does, whatever its type is in the game.
        self.assertTrue(base.move(82)["fixed_damage"])
        self.assertTrue(GameData().with_dex({"moves": {"82": ["Dragon Rage", "Dark", "special", None, 100, 10]}}).move(82)["fixed_damage"])
        # The baseline itself is not changed by making another.
        self.assertEqual(base.types(387, 0), ["Grass"])

    def test_a_pokemon_is_described_with_the_changed_data(self):
        described = GameData().with_dex(HACK_DEX).describe(pk4.decode(sample(moves=(33,))))
        self.assertEqual(described["types"], ["Grass", "Dark"])
        self.assertEqual(described["move_details"][0]["type"], "Dark")

    def test_trackers_describe_with_the_runs_game_and_keep_it_a_while(self):
        now = [1000.0]
        asked = []

        def source(game):
            asked.append(game)
            return HACK_DEX if game == "hack" else None

        trackers = Trackers(MemoryStore(), clock=lambda: now[0], dex_source=source)
        mon = pk4.decode(sample())
        kinds = lambda service: service.describe(mon, ("types",))["types"]  # noqa: E731
        self.assertEqual(kinds(trackers.get("run/a", "hack")), ["Grass", "Dark"])
        self.assertEqual(kinds(trackers.get("run/b", "platinum")), ["Grass"])  # no pack with a dex: the baseline
        self.assertEqual(kinds(trackers.get("run/a")), ["Grass", "Dark"])  # asking without a game leaves it as it was
        trackers.get("run/c", "hack")
        self.assertEqual(asked, ["hack", "platinum"])  # each game looked up once
        now[0] += 301
        trackers.get("run/c", "hack")
        self.assertEqual(asked, ["hack", "platinum", "hack"])

    def test_a_pack_that_cannot_be_read_does_not_stop_tracking(self):
        now = [1000.0]
        calls = []

        def broken(game):
            calls.append(game)
            raise RuntimeError("the database is down")

        trackers = Trackers(MemoryStore(), clock=lambda: now[0], dex_source=broken)
        mon = pk4.decode(sample())
        self.assertEqual(trackers.get("run/a", "hack").describe(mon, ("types",))["types"], ["Grass"])
        trackers.get("run/a", "hack")
        self.assertEqual(len(calls), 1)  # not asked again at once
        now[0] += 61
        trackers.get("run/a", "hack")
        self.assertEqual(len(calls), 2)


class TrainerFlagTests(unittest.TestCase):
    def test_reads_defeated_trainers_from_flags(self):
        flags = bytearray(platinum.FLAG_BYTES)
        for number in (3, 322, 323, 927):
            flag = platinum.TRAINER_FLAG_BASE + number
            flags[flag // 8] |= 1 << flag % 8
        flags[0] = 0xFF  # other flags, below the trainer ones, are not trainers
        self.assertEqual(platinum.defeated_trainers(bytes(flags)), [3, 322, 323, 927])

    def test_the_lass_fights_seen_in_a_real_save(self):
        # Trainer 323 set bit 3 and trainer 322 set bit 2 of the byte at 0x10BE, counted
        # from the flags at 0xFEC.
        flags = bytearray(platinum.FLAG_BYTES)
        flags[0x10BE - 0xFEC] = 0b1100
        self.assertEqual(platinum.defeated_trainers(bytes(flags)), [322, 323])

    def test_a_snapshot_without_flags_still_parses(self):
        state = platinum.parse_snapshot(make_snapshot([], {}))
        self.assertIsNone(state.defeated)

    def test_the_rivals_name_is_read_when_the_snapshot_has_it(self):
        data = json.loads(make_snapshot([], {}))
        self.assertIsNone(platinum.parse_snapshot(json.dumps(data)).rival)
        data["rival"] = encode_string("Ada", platinum.RIVAL_BYTES).hex()
        self.assertEqual(platinum.parse_snapshot(json.dumps(data)).rival, "Ada")

    def test_the_players_gender_is_read_from_the_trainer_info(self):
        # The byte after their money: 0 a boy, 1 a girl; anything else is not known.
        for given, expected in ((0, 0), (1, 1), (7, None)):
            data = json.loads(make_snapshot([], {}, gender=given))
            self.assertEqual(platinum.parse_snapshot(json.dumps(data)).gender, expected)
        # The name and ids are where they were, and the stored trainer still has just its two fields.
        state = platinum.parse_snapshot(make_snapshot([], {}, trainer_name="Dawn", trainer_ids=(12345, 54321), gender=1))
        self.assertEqual((state.trainer.name, state.trainer.trainer_id, state.trainer.secret_id, state.gender), ("Dawn", 12345, 54321, 1))

    def test_a_snapshot_with_flags_lists_them(self):
        data = json.loads(make_snapshot([], {}))
        flags = bytearray(platinum.FLAG_BYTES)
        flag = platinum.TRAINER_FLAG_BASE + 5
        flags[flag // 8] |= 1 << flag % 8
        data["trainer_flags"] = flags.hex()
        self.assertEqual(platinum.parse_snapshot(json.dumps(data)).defeated, [5])


class BagTests(unittest.TestCase):
    """The bag: the eight pockets one after another, each slot an item number and a count."""

    def test_every_pocket_is_read_and_the_counts_add_up(self):
        raw = bytearray(platinum.BAG_BYTES)
        # An item number in two pockets (a Potion in the items pocket and in medicine) is one entry with both counts; an empty slot is all zeros.
        for offset, item, count in ((0x000, 17, 2), (0x294, 428, 1), (0x35C, 328, 1), (0x51C, 17, 3), (0x6F8 + 4 * 29, 55, 9)):
            struct.pack_into("<HH", raw, offset, item, count)
        self.assertEqual(platinum.decode_bag(bytes(raw)), {17: 5, 428: 1, 328: 1, 55: 9})
        self.assertEqual(platinum.decode_bag(bytes(platinum.BAG_BYTES)), {})

    def test_bytes_that_cannot_be_a_bag_are_not_one(self):
        for slot in ((900, 1), (5, 0), (0, 3), (5, 1000)):
            raw = bytearray(platinum.BAG_BYTES)
            struct.pack_into("<HH", raw, 8, *slot)
            self.assertIsNone(platinum.decode_bag(bytes(raw)), slot)
        self.assertIsNone(platinum.decode_bag(bytes([255]) * platinum.BAG_BYTES))

    def test_a_snapshot_carries_the_bag_or_not(self):
        party = [sample(party=(5, 20, 20))]
        self.assertEqual(platinum.parse_snapshot(make_snapshot(party, {}, bag={428: 1, 17: 3})).bag, {428: 1, 17: 3})
        self.assertIsNone(platinum.parse_snapshot(make_snapshot(party, {})).bag)  # an older reader sends none
        broken = json.loads(make_snapshot(party, {}, bag={428: 1}))
        broken["bag"] = "ff" * platinum.BAG_BYTES
        state = platinum.parse_snapshot(json.dumps(broken))
        self.assertIsNone(state.bag)
        self.assertEqual(len(state.slots), 1)  # the rest is still read
        broken["bag"] = "00"
        self.assertIsNone(platinum.parse_snapshot(json.dumps(broken)).bag)


class SnapshotTests(unittest.TestCase):
    def test_party_and_box_positions(self):
        text = make_snapshot([sample(1, party=(5, 20, 20))], {(18, 30): sample(2)})
        state = platinum.parse_snapshot(text)
        self.assertEqual(
            [(s.area, s.box, s.slot) for s in state.slots],
            [("party", None, 1), ("box", 18, 30)],
        )
        self.assertEqual(state.trainer.name, "Dawn")

    def test_other_games_are_refused(self):
        snapshot = json.loads(make_snapshot([], {}))
        snapshot["game_code"] = "ADAE"
        with self.assertRaisesRegex(platinum.SnapshotError, "Unsupported game"):
            platinum.parse_snapshot(json.dumps(snapshot))

    def test_the_european_releases_are_read_the_same_and_the_japanese_and_korean_are_not(self):
        for code in ("CPUP", "CPUD", "CPUF", "CPUI", "CPUS"):
            snapshot = json.loads(make_snapshot([sample(1, party=(5, 20, 20))], {}))
            snapshot["game_code"] = code
            self.assertEqual(platinum.parse_snapshot(json.dumps(snapshot)).trainer.name, "Dawn", code)
        for code in ("CPUJ", "CPUK"):
            snapshot = json.loads(make_snapshot([], {}))
            snapshot["game_code"] = code
            with self.assertRaisesRegex(platinum.SnapshotError, "Unsupported game"):
                platinum.parse_snapshot(json.dumps(snapshot))

    def test_wrong_memory_is_reported(self):
        junk = {(1, slot): b"\x5a" * pk4.BOX_SIZE for slot in range(1, 8)}
        with self.assertRaisesRegex(platinum.SnapshotError, "do not match"):
            platinum.parse_snapshot(make_snapshot([], junk))


class FlakyStore(MemoryStore):
    failing = False

    def save(self, document):
        if self.failing:
            raise StorageError("MongoDB request failed (Test).")
        super().save(document)


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.now = 1000.0
        self.store = FlakyStore()
        self.service = TrackerService(self.store, "local", clock=lambda: self.now)
        self.uploads = 0

    def upload(self, party=(), boxes=None, content_id=None, age=1.0):
        self.uploads += 1
        self.last_id = content_id or f"id-{self.uploads}"
        return self.service.upload(
            make_snapshot(list(party), boxes or {}), self.last_id, age)

    def only_entry(self):
        (entry,) = self.service.state()["pokemon"]
        return entry

    def test_moving_keeps_one_entry(self):
        self.upload([sample(party=(5, 20, 20))])
        self.upload(boxes={(2, 4): sample()})
        entry = self.only_entry()
        self.assertEqual((entry["location"], entry["box"], entry["slot"]), ("box", 2, 4))
        self.assertIsNone(entry["hp"])

    def upload_defeated(self, party, defeated):
        self.uploads += 1
        return self.service.upload(make_snapshot(list(party), {}, defeated=defeated), f"id-{self.uploads}", 1.0)

    def test_a_trainer_beaten_while_watching_keeps_the_party_that_won(self):
        party = [sample(party=(14, 38, 41))]
        self.upload_defeated(party, (3,))
        # The first reading only shows what was beaten before: no party is kept for it.
        self.assertFalse(self.store.latest("local").get("beaten_with"))
        self.upload_defeated(party, (3, 5))
        won = self.store.latest("local")["beaten_with"]
        self.assertEqual(list(won), ["5"])
        self.assertEqual((won["5"][0]["nickname"], won["5"][0]["level"]), ("Sprout", 14))
        self.upload_defeated(party, (3, 5, 9))
        self.assertEqual(sorted(self.store.latest("local")["beaten_with"]), ["5", "9"])

    def test_the_players_gender_is_kept_apart_from_the_trainer_and_follows_a_new_save(self):
        self.service.upload(make_snapshot([], {}, gender=1), "id-girl", 1.0)
        saved = self.store.latest("local")
        self.assertEqual(saved["gender"], 1)
        # The two fields the API promises for the trainer are the same as before.
        self.assertEqual(sorted(saved["trainer"]), ["id", "name"])
        self.service.upload(make_snapshot([], {}, gender=0), "id-boy", 1.0)
        self.assertEqual(self.store.latest("local")["gender"], 0)

    def test_a_gift_the_game_has_recorded_is_listed(self):
        # Route 201's Potion has a flag of its own (108); the five Poke Balls on Route 202 are recorded only by a story number.
        potion = next(key for key, flag in platinum.GIFT_FLAGS.items() if flag == 108)
        balls, (var, least) = next((key, one) for key, one in platinum.GIFT_VARS.items() if key.endswith(":4"))
        state = platinum.parse_snapshot(make_snapshot([], {}, defeated=(), set_flags=(108,), story={var: least}))
        self.assertEqual(state.gifts, sorted([potion, balls]))
        self.assertEqual(platinum.parse_snapshot(make_snapshot([], {}, defeated=(), set_flags=(108,))).gifts, [potion])  # a reader without the story numbers
        self.assertIsNone(platinum.parse_snapshot(make_snapshot([], {})).gifts)
        self.service.upload(make_snapshot([], {}, defeated=(), set_flags=(108,)), "gift-1", 1.0)
        self.assertEqual(self.store.latest("local")["gifts"], [potion])
        self.service.upload(make_snapshot([], {}, defeated=()), "gift-2", 1.0)  # a save from before the gift puts it back
        self.assertEqual(self.store.latest("local")["gifts"], [])

    def upload_bag(self, bag, party=(), trainer_ids=(12345, 54321)):
        self.uploads += 1
        return self.service.upload(make_snapshot(list(party), {}, bag=bag, trainer_ids=trainer_ids), f"bag-{self.uploads}", 1.0)

    def test_items_the_save_has_had_are_remembered_after_they_are_used_up(self):
        self.upload_bag({428: 1, 17: 3})
        self.assertEqual(self.store.latest("local")["items_seen"], [17, 428])
        self.upload_bag({17: 2})  # the key item is handed over and is gone from the bag, the Potions are fewer
        self.assertEqual(self.store.latest("local")["items_seen"], [17, 428])
        self.upload_bag({17: 2, 437: 1})
        self.assertEqual(self.store.latest("local")["items_seen"], [17, 428, 437])

    def test_an_item_a_pokemon_holds_counts_as_had(self):
        self.upload_bag({}, party=[sample(party=(5, 20, 20), held_item=234)])
        self.assertEqual(self.store.latest("local")["items_seen"], [234])

    def test_a_reader_without_the_bag_adds_nothing(self):
        self.upload([sample(party=(5, 20, 20), held_item=234)])
        self.assertNotIn("items_seen", self.store.latest("local"))
        self.upload_bag({428: 1})
        self.upload([sample(party=(5, 20, 20), held_item=234)])  # and takes nothing away (nor adds the held item: only a reader that sends the bag adds anything)
        self.assertEqual(self.store.latest("local")["items_seen"], [428])

    def test_another_save_does_not_inherit_what_the_first_had(self):
        self.upload_bag({428: 1})
        self.upload_bag({17: 1}, trainer_ids=(1, 2))
        self.assertEqual(self.store.latest("local")["items_seen"], [17])
        self.upload_bag({17: 1}, trainer_ids=(12345, 54321))  # back to the first
        self.assertEqual(self.store.latest("local")["items_seen"], [17, 428])

    def test_missing_after_a_delay_with_the_game_running(self):
        self.upload([sample(party=(5, 20, 20))])
        self.upload()
        self.now += MISSING_AFTER_SECONDS - 1
        self.service.heartbeat(self.last_id, 1.0)
        self.assertEqual(self.only_entry()["location"], "party")
        self.now += 1
        self.service.heartbeat(self.last_id, 1.0)
        self.assertEqual(self.only_entry()["location"], "missing")
        self.assertNotIn("absent_since", self.only_entry())

    def test_a_missing_pokemon_is_remembered_but_cannot_be_linked(self):
        self.upload([sample(party=(5, 20, 20))])
        (key,) = [entry["key"] for entry in self.service.state()["pokemon"]]
        self.assertTrue(self.service.knows(key))
        self.upload()
        self.now += MISSING_AFTER_SECONDS
        self.service.heartbeat(self.last_id, 1.0)
        self.assertEqual(self.only_entry()["location"], "missing")
        self.assertFalse(self.service.knows(key))
        self.assertFalse(self.service.knows("never-seen"))

    def test_reappearing_cancels_the_delay(self):
        self.upload([sample(party=(5, 20, 20))])
        self.upload()
        self.upload(boxes={(1, 1): sample()})
        self.now += 60
        self.service.heartbeat(self.last_id, 1.0)
        self.assertEqual(self.only_entry()["location"], "box")

    def test_paused_game_or_unsent_data_confirms_nothing(self):
        self.upload([sample(party=(5, 20, 20))])
        self.upload()
        self.now += 60
        self.service.heartbeat(self.last_id, 60.0)  # game stopped writing
        self.assertTrue(self.service.heartbeat("newer-data", 1.0)["resend"])
        self.assertEqual(self.only_entry()["location"], "party")

    def test_unreadable_slot_does_not_make_others_missing(self):
        damaged = bytearray(sample())
        damaged[20] ^= 0xFF
        self.upload(boxes={(1, 1): sample()})
        self.upload(boxes={(1, 1): bytes(damaged)})
        self.now += 60
        self.service.heartbeat(self.last_id, 1.0)
        self.assertEqual(self.only_entry()["location"], "box")

    def test_failed_slots_are_recorded_with_a_reason(self):
        recorded = []
        self.service = TrackerService(self.store, "local", clock=lambda: self.now,
                                      on_failures=recorded.extend)
        damaged = bytearray(sample())
        damaged[20] ^= 0xFF
        self.upload(boxes={(1, 1): bytes(damaged)})
        self.assertEqual(self.service.state()["unreadable"],
                         ["box 1 slot 1 (checksum mismatch)"])
        self.assertEqual(recorded[0]["raw"], bytes(damaged).hex())
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "log.jsonl"
            log_failures(recorded, path)
            self.assertEqual(json.loads(path.read_text())["reason"], "checksum mismatch")

    def test_old_files_are_ignored(self):
        self.upload([sample(party=(5, 20, 20))])
        self.assertFalse(self.upload(age=3600)["accepted"])
        self.assertEqual(self.only_entry()["location"], "party")

    def test_failed_write_changes_nothing_and_can_be_retried(self):
        self.upload([sample(party=(5, 20, 20))])
        self.store.failing = True
        with self.assertRaises(StorageError):
            self.upload(boxes={(1, 1): sample()}, content_id="moved")
        self.assertEqual(self.only_entry()["location"], "party")
        self.assertTrue(self.service.heartbeat("moved", 1.0)["resend"])
        self.store.failing = False
        self.upload(boxes={(1, 1): sample()}, content_id="moved")
        self.assertEqual(self.only_entry()["location"], "box")

    def test_unchanged_data_is_not_written_again(self):
        self.upload([sample(party=(5, 20, 20))])
        first = self.store.latest("local")["updated_at"]
        revision = self.service.state()["revision"]
        self.upload([sample(party=(5, 20, 20))])
        self.assertEqual(self.store.latest("local")["updated_at"], first)
        self.assertEqual(self.service.state()["revision"], revision)

    def test_restart_restores_and_asks_for_data_again(self):
        self.upload([sample(party=(5, 20, 20))])
        restarted = TrackerService(self.store, "local", clock=lambda: self.now)
        restarted.restore()
        self.assertEqual(len(restarted.state()["pokemon"]), 1)
        self.assertEqual(restarted.state()["status"], "waiting")
        self.assertTrue(restarted.heartbeat(self.last_id, 1.0)["resend"])

    def test_stopped_game_is_shown_soon_after_its_last_write(self):
        self.upload([sample(party=(5, 20, 20))], age=0.0)
        # The reading tab keeps checking in while the file gets older.
        for age in range(5, 25, 5):
            self.now += 5
            self.service.heartbeat(self.last_id, float(age))
            expected = "ok" if age <= 15 else "stale"
            self.assertEqual(self.service.state()["status"], expected, age)

    def test_lost_contact_is_shown(self):
        self.upload([sample(party=(5, 20, 20))])
        self.assertEqual(self.service.state()["status"], "ok")
        self.now += CONTACT_STALE_AFTER_SECONDS + 1
        self.assertEqual(self.service.state()["status"], "stale")


class AccountTests(unittest.TestCase):
    def setUp(self):
        self.now = 1_000_000.0
        self.store = MemoryStore()
        self.accounts = Accounts(self.store, clock=lambda: self.now)

    def sign_in(self, number, name="Player"):
        token = self.accounts.sign_in(Identity(str(number), name, None))
        return token, self.accounts.player(token)

    def test_only_a_hash_of_the_session_token_is_stored(self):
        token, player = self.sign_in(1)
        self.assertEqual(player.user["_id"], "discord:1")
        self.assertNotIn(token, repr(self.store.sessions))
        self.assertIsNone(self.accounts.player(token + "x"))
        self.assertIsNone(self.accounts.player(None))

    def test_sessions_expire_and_can_be_ended(self):
        token, _ = self.sign_in(1)
        other, _ = self.sign_in(1)
        self.accounts.sign_out(token)
        self.assertIsNone(self.accounts.player(token))
        self.assertIsNotNone(self.accounts.player(other))
        self.now += SESSION_SECONDS + CACHE_SECONDS
        self.assertIsNone(self.accounts.player(other))

    def test_a_sign_in_starts_over_while_the_player_is_around(self):
        token, _ = self.sign_in(1)
        # Just signed in: nothing to do, and nothing for the page to tell the browser.
        self.assertFalse(self.accounts.take_extended(token))
        # More than half of it used: the next time they are seen it is made longer, once.
        self.now += SESSION_SECONDS * 0.6
        self.assertIsNotNone(self.accounts.player(token))
        self.assertTrue(self.accounts.take_extended(token))
        self.assertFalse(self.accounts.take_extended(token))
        # So it outlasts the original end, and ends a full time after the last visit.
        self.now += SESSION_SECONDS * 0.6
        self.assertIsNotNone(self.accounts.player(token))
        self.now += SESSION_SECONDS + CACHE_SECONDS
        self.assertIsNone(self.accounts.player(token))

    def test_two_players_share_a_run_with_separate_data(self):
        first, player = self.sign_in(1, "Ash")
        self.accounts.create_run(player, "  Our   run ")
        run = self.accounts.player(first).run
        self.assertEqual(run["name"], "Our run")
        second, joiner = self.sign_in(2, "Misty")
        code = run["invite"]
        # Codes may be typed in lower case with spaces or dashes.
        self.accounts.join_run(joiner, f" {code[:5].lower()}-{code[5:]} ")
        one, two = self.accounts.player(first), self.accounts.player(second)
        self.assertEqual(one.run["_id"], two.run["_id"])
        self.assertNotEqual(one.tracking_key, two.tracking_key)
        described = self.accounts.describe(two)
        self.assertIsNone(described["run"]["invite"])  # the run is full
        self.assertEqual([(p["name"], p["you"]) for p in described["run"]["players"]],
                         [("Ash", False), ("Misty", True)])

    def test_a_full_run_and_bad_codes_are_refused(self):
        token, player = self.sign_in(1)
        self.accounts.create_run(player, "Run")
        code = self.accounts.player(token).run["invite"]
        self.accounts.join_run(self.sign_in(2)[1], code)
        third_token, third = self.sign_in(3)
        for attempt in (code, "A" * INVITE_LENGTH, ""):
            with self.assertRaisesRegex(AccountError, "doesn't work"):
                self.accounts.join_run(third, attempt)
        self.assertIsNone(self.accounts.player(third_token).run)

    def test_a_player_is_in_three_runs_at_most(self):
        token, player = self.sign_in(1)
        ids = []
        for number in range(MAX_RUNS):
            ids.append(self.accounts.create_run(self.accounts.player(token), f"Run {number}"))
            self.now += 1
        player = self.accounts.player(token)
        # The newest is the one looked at, unless another is asked for.
        self.assertEqual((player.run["_id"], [one["_id"] for one in player.runs]), (ids[2], ids[::-1]))
        self.assertEqual(self.accounts.player(token, ids[0]).run["_id"], ids[0])
        self.assertEqual(self.accounts.player(token, "made-up").run["_id"], ids[2])
        # A fourth cannot be started or joined, however it is tried.
        with self.assertRaisesRegex(AccountError, "3 runs at most"):
            self.accounts.create_run(player, "Fourth")
        other_token, other = self.sign_in(2)
        self.accounts.create_run(other, "Other")
        with self.assertRaisesRegex(AccountError, "3 runs at most"):
            self.accounts.join_run(player, self.accounts.player(other_token).run["invite"])
        self.assertEqual(len(self.store.runs_for("discord:1")), MAX_RUNS)
        # Leaving one makes room.
        self.accounts.leave_run(self.accounts.player(token, ids[1]))
        self.accounts.join_run(self.accounts.player(token), self.accounts.player(other_token).run["invite"])
        self.assertEqual(len(self.accounts.player(token).runs), MAX_RUNS)

    def test_the_limit_holds_when_two_requests_race(self):
        token, player = self.sign_in(1)
        for number in range(MAX_RUNS - 1):
            self.accounts.create_run(self.accounts.player(token), f"Run {number}")
        # Both checked before either added: the one that makes a fourth is undone.
        real = self.store.runs_for
        calls = {"n": 0}

        def stale(user_id):
            calls["n"] += 1
            return real(user_id)[:MAX_RUNS - 1] if calls["n"] == 1 else real(user_id)

        self.store.runs_for = stale
        self.accounts.create_run(player, "Third")
        self.store.runs_for = real
        calls["n"] = 0
        self.store.runs_for = stale
        with self.assertRaisesRegex(AccountError, "3 runs at most"):
            self.accounts.create_run(player, "Fourth")
        self.store.runs_for = real
        self.assertEqual(len(real("discord:1")), MAX_RUNS)

    def test_nobody_joins_a_run_they_are_in(self):
        token, player = self.sign_in(1)
        self.accounts.create_run(player, "Mine")
        player = self.accounts.player(token)
        with self.assertRaisesRegex(AccountError, "already in that run"):
            self.accounts.join_run(player, player.run["invite"])
        self.assertEqual(player.run["members"], ["discord:1"])

    def test_an_invite_can_be_a_link_and_shows_what_it_is_for(self):
        first, player = self.sign_in(1, "Ash")
        self.accounts.create_run(player, "Sinnoh")
        code = self.accounts.player(first).run["invite"]
        second, joiner = self.sign_in(2, "Misty")
        for text in (code, f"https://example.com/?join={code}", f"https://example.com/join/{code.lower()}",
                     f"  http://localhost:8000/?x=1&join={code}&y=2 "):
            self.assertEqual(clean_invite(text), code)
        seen = self.accounts.peek_invite(joiner, f"https://example.com/?join={code}")
        self.assertEqual(seen, {"name": "Sinnoh", "players": ["Ash"], "joined": False, "full": False, "mode": "soullink", "game": "platinum", "limit": False})
        self.accounts.join_run(joiner, f"https://example.com/?join={code}")
        self.assertEqual(self.accounts.player(second).run["name"], "Sinnoh")
        with self.assertRaisesRegex(AccountError, "doesn't work"):
            self.accounts.peek_invite(self.accounts.player(second), "A" * INVITE_LENGTH)
        # A third player is told it is full.
        _, third = self.sign_in(3)
        self.assertTrue(self.accounts.peek_invite(third, code)["full"])

    def test_leaving_changes_the_code_and_an_empty_run_is_deleted(self):
        first, player = self.sign_in(1)
        self.accounts.create_run(player, "Run")
        old_code = self.accounts.player(first).run["invite"]
        second, joiner = self.sign_in(2)
        self.accounts.join_run(joiner, old_code)
        self.accounts.leave_run(self.accounts.player(second))
        self.assertIsNone(self.accounts.player(second).run)
        with self.assertRaisesRegex(AccountError, "doesn't work"):
            self.accounts.join_run(self.accounts.player(second), old_code)
        self.accounts.leave_run(self.accounts.player(first))
        self.assertEqual(self.store.runs, {})

    def test_guessing_codes_is_slowed(self):
        _, player = self.sign_in(1)
        for _ in range(JOIN_ATTEMPTS):
            with self.assertRaisesRegex(AccountError, "doesn't work"):
                self.accounts.join_run(player, "A" * INVITE_LENGTH)
        with self.assertRaisesRegex(AccountError, "Too many"):
            self.accounts.join_run(player, "A" * INVITE_LENGTH)

    def test_run_names_are_limited(self):
        _, player = self.sign_in(1)
        for name in ("", "   ", "x" * 41):
            with self.assertRaises(AccountError):
                self.accounts.create_run(player, name)


class HelperPairingTests(unittest.TestCase):
    """Pairing a helper (a program that reads the game from outside DeSmuME) and what its token may do."""

    def setUp(self):
        self.now = 1_000_000.0
        self.store = MemoryStore()
        self.accounts = Accounts(self.store, clock=lambda: self.now)

    def player(self, number, name="Player"):
        token = self.accounts.sign_in(Identity(str(number), name, None))
        return self.accounts.player(token)

    def in_a_run(self, number=1, name="Ash"):
        player = self.player(number, name)
        self.accounts.create_run(player, "Run")
        return self.accounts.player(self.accounts.sign_in(Identity(str(number), name, None)))

    def paired(self, player, name="My PC", source="1.2.3.4"):
        code = self.accounts.start_pairing(player)["code"]
        return self.accounts.pair(code, name, source)

    def test_a_code_is_traded_for_a_token_once(self):
        player = self.in_a_run()
        asked = self.accounts.start_pairing(player)
        self.assertEqual((len(asked["code"]), asked["expires_in"]), (PAIRING_LENGTH, PAIRING_SECONDS))
        # Typed in lower case with a dash and spaces, as a person would.
        typed = f" {asked['code'][:3].lower()}-{asked['code'][3:].lower()} "
        paired = self.accounts.pair(typed, "  My   PC ", "1.2.3.4")
        self.assertEqual((paired["player"], paired["run"]), ("Ash", "Run"))
        found = self.accounts.device_player(paired["token"])
        self.assertEqual((found.user["_id"], found.tracking_key), (player.user["_id"], player.tracking_key))
        self.assertEqual([d["name"] for d in self.accounts.devices(player)], ["My PC"])
        with self.assertRaises(AccountError) as error:
            self.accounts.pair(asked["code"], "again", "1.2.3.4")
        self.assertEqual(error.exception.status, 404)

    def test_only_a_hash_of_the_token_or_the_code_is_stored(self):
        player = self.in_a_run()
        asked = self.accounts.start_pairing(player)
        self.assertNotIn(asked["code"], repr(self.store.pairings))
        paired = self.accounts.pair(asked["code"], "PC", "1.2.3.4")
        self.assertNotIn(paired["token"], repr(self.store.device_documents))
        self.assertIsNone(self.accounts.device_player(paired["token"] + "x"))
        self.assertIsNone(self.accounts.device_player(""))

    def test_a_code_runs_out_and_a_new_one_replaces_the_old(self):
        player = self.in_a_run()
        old = self.accounts.start_pairing(player)["code"]
        new = self.accounts.start_pairing(player)["code"]
        with self.assertRaises(AccountError):
            self.accounts.pair(old, "PC", "1.2.3.4")
        self.now += PAIRING_SECONDS + 1
        with self.assertRaises(AccountError):
            self.accounts.pair(new, "PC", "1.2.3.4")
        self.assertEqual(self.accounts.devices(player), [])

    def test_a_player_without_a_run_cannot_ask_for_a_code(self):
        with self.assertRaises(AccountError) as error:
            self.accounts.start_pairing(self.player(1))
        self.assertEqual(error.exception.status, 409)

    def test_a_helper_is_for_the_run_it_was_paired_with(self):
        player = self.in_a_run()
        first_run = player.run["_id"]
        self.now += 60  # the newest run is the one the clock says is newest
        self.accounts.create_run(player, "Second")
        newest = self.accounts.player(self.accounts.sign_in(Identity("1", "Ash", None)))
        self.assertNotEqual(newest.run["_id"], first_run)
        # Pairing names the run the player is looking at, here the first.
        looking = self.accounts.player(self.accounts.sign_in(Identity("1", "Ash", None)), first_run)
        paired = self.paired(looking)
        self.assertEqual(self.accounts.device_player(paired["token"]).run["_id"], first_run)

    def test_leaving_or_deleting_the_run_ends_the_helpers_access(self):
        first = self.in_a_run(1, "Ash")
        invite = first.run["invite"]
        second = self.player(2, "Misty")
        self.accounts.join_run(second, invite)
        second = self.accounts.player(self.accounts.sign_in(Identity("2", "Misty", None)))
        helper_one, helper_two = self.paired(first), self.paired(second)
        self.accounts.leave_run(second)
        self.assertIsNone(self.accounts.device_player(helper_two["token"]))
        self.assertIsNotNone(self.accounts.device_player(helper_one["token"]))
        self.accounts.delete_run(first)
        self.assertIsNone(self.accounts.device_player(helper_one["token"]))
        self.assertEqual(self.store.device_documents, {})

    def test_a_removed_helper_stops_at_once(self):
        player = self.in_a_run()
        paired = self.paired(player)
        self.assertIsNotNone(self.accounts.device_player(paired["token"]))  # now remembered
        (device,) = self.accounts.devices(player)
        self.accounts.revoke_device(self.player(2), device["id"])  # someone else's attempt changes nothing
        self.assertIsNotNone(self.accounts.device_player(paired["token"]))
        self.accounts.revoke_device(player, device["id"])
        self.assertIsNone(self.accounts.device_player(paired["token"]))

    def test_a_player_has_a_few_helpers_at_most(self):
        player = self.in_a_run()
        for number in range(MAX_DEVICES):
            self.paired(player, f"PC {number}", source=f"10.0.0.{number}")
        with self.assertRaises(AccountError) as error:
            self.paired(player, "one too many", source="10.0.1.1")
        self.assertEqual(error.exception.status, 409)

    def test_guessing_codes_is_slowed_by_where_it_comes_from_and_overall(self):
        player = self.in_a_run()
        for _ in range(PAIR_ATTEMPTS):
            with self.assertRaises(AccountError) as error:
                self.accounts.pair("ABCDEF", "PC", "6.6.6.6")
            self.assertEqual(error.exception.status, 404)
        with self.assertRaises(AccountError) as error:
            self.accounts.pair("ABCDEF", "PC", "6.6.6.6")
        self.assertEqual(error.exception.status, 429)
        # The real code, from somewhere else, still works; and after the window the guesser may try again.
        self.assertTrue(self.paired(player, source="7.7.7.7")["token"])
        self.now += PAIR_WINDOW_SECONDS + 1
        with self.assertRaises(AccountError) as error:
            self.accounts.pair("ABCDEF", "PC", "6.6.6.6")
        self.assertEqual(error.exception.status, 404)

    def test_many_sources_together_are_limited_too(self):
        for number in range(PAIR_ATTEMPTS_ALL):
            with self.assertRaises(AccountError) as error:
                self.accounts.pair("ABCDEF", "PC", f"9.9.{number // 200}.{number % 200}")
            self.assertEqual(error.exception.status, 404)
        with self.assertRaises(AccountError) as error:
            self.accounts.pair("ABCDEF", "PC", "1.1.1.1")
        self.assertEqual(error.exception.status, 429)


class HelperSourceTests(unittest.TestCase):
    """While a helper sends for a player, a browser page that also sends for them is told it is not needed."""

    def setUp(self):
        self.now = 1000.0
        self.service = TrackerService(MemoryStore(), "local", clock=lambda: self.now)
        self.text = make_snapshot([sample(party=(5, 20, 20))], {})

    def test_a_page_changes_nothing_while_a_helper_has_sent_lately(self):
        self.assertEqual(self.service.upload(self.text, "helper-id", 0.5, "helper"), {"accepted": True})
        self.assertEqual((self.service.state()["via"], self.service.via()), ("helper", "helper"))
        other = make_snapshot([sample(pid=0x2222, nickname="Other", party=(7, 30, 30))], {})
        self.assertEqual(self.service.upload(other, "page-id", 0.5, "page"), {"accepted": True, "helper": True})
        self.assertEqual([p["nickname"] for p in self.service.state()["pokemon"]], ["Sprout"])
        # Its heartbeat does not say "resend", so the two never trade snapshots back and forth.
        self.assertEqual(self.service.heartbeat("page-id", 0.5, "page"), {"resend": False, "helper": True})
        self.assertEqual(self.service.heartbeat("helper-id", 0.5, "helper"), {"resend": False})
        # A position from the page is dropped as well, so the helper's stays.
        self.service.set_position({"map": 9, "x": 5, "z": 6, "facing": 0}, 0.0, "helper")
        self.service.set_position({"map": 9, "x": 1, "z": 2, "facing": 0}, 0.0, "page")
        self.assertEqual(self.service.locate()[0]["x"], 5)

    def test_the_page_is_listened_to_again_when_the_helper_goes_quiet(self):
        self.service.upload(self.text, "helper-id", 0.5, "helper")
        self.now += HELPER_QUIET_SECONDS + 1
        other = make_snapshot([sample(pid=0x2222, nickname="Other", party=(7, 30, 30))], {})
        self.assertEqual(self.service.upload(other, "page-id", 0.5, "page"), {"accepted": True})
        self.assertEqual(self.service.state()["via"], "page")

    def test_the_game_running_in_the_browser_is_a_sender_of_its_own(self):
        self.assertEqual(self.service.upload(self.text, "emulator-id", 0.5, "emulator"), {"accepted": True})
        state = self.service.state()
        self.assertEqual((state["via"], state["status"]), ("emulator", "ok"))
        # It yields to a helper, like a page does, and is heard again when the helper goes quiet.
        self.service.upload(self.text, "helper-id", 0.5, "helper")
        other = make_snapshot([sample(pid=0x2222, nickname="Other", party=(7, 30, 30))], {})
        self.assertEqual(self.service.upload(other, "emulator-id-2", 0.5, "emulator"), {"accepted": True, "helper": True})
        self.now += HELPER_QUIET_SECONDS + 1
        self.assertEqual(self.service.upload(other, "emulator-id-2", 0.5, "emulator"), {"accepted": True})
        self.assertEqual(self.service.via(), "emulator")

    def test_a_stale_folder_cannot_flip_the_game_in_the_browser_back_and_forth(self):
        # A player who once connected a folder still has a page reading it, and the old file keeps sending heartbeats while the game plays in the browser. Heard, they
        # made "who is reading" and its wording flip with every request (and each said the other's data was unknown, so snapshots went back and forth).
        self.assertEqual(self.service.upload(self.text, "emulator-id", 0.5, "emulator"), {"accepted": True})
        for _ in range(4):
            self.now += 5
            self.assertEqual(self.service.heartbeat("old-folder-id", 3600.0, "page"), {"resend": False, "emulator": True})
            self.assertEqual(self.service.upload(make_snapshot([sample(party=(9, 9, 9))], {}), "old-folder-id", 12.0, "page"), {"accepted": True, "emulator": True})
            self.service.heartbeat("emulator-id", 0.5, "emulator")
            state = self.service.state()
            self.assertEqual((state["via"], state["status"]), ("emulator", "ok"))
            self.assertEqual([p["nickname"] for p in state["pokemon"]], ["Sprout"])
        # A position from the folder is dropped too.
        self.service.set_position({"map": 9, "x": 5, "z": 6, "facing": 0}, 0.0, "emulator")
        self.service.set_position({"map": 9, "x": 1, "z": 2, "facing": 0}, 0.0, "page")
        self.assertEqual(self.service.locate()[0]["x"], 5)
        # The emulator outranks the folder but not a helper, and the folder is heard when the emulator goes quiet.
        self.service.upload(self.text, "helper-id", 0.5, "helper")
        self.assertEqual(self.service.upload(self.text, "emulator-id", 0.5, "emulator"), {"accepted": True, "helper": True})
        self.now += HELPER_QUIET_SECONDS + 1
        self.assertEqual(self.service.heartbeat("old-folder-id", 3600.0, "page"), {"resend": True})
        self.assertEqual(self.service.via(), "page")

    def test_the_messages_for_the_browser_emulator_say_so(self):
        self.assertEqual(self.service.state()["message"], "Connect your game to start.")
        self.service.upload(self.text, "emulator-id", 0.5, "emulator")
        self.now += CONTACT_STALE_AFTER_SECONDS + 1
        self.assertEqual(self.service.state()["message"], "Lost contact with the game in your browser. Is the page still open?")
        self.service.heartbeat("none", 3600.0, "emulator")
        self.assertEqual(self.service.state()["message"], "The game in your browser is paused or closed.")

    def test_a_helper_with_no_game_to_read_is_not_reported_lost(self):
        # The helper is running but DeSmuME is not open: its heartbeats say so (no content, a very old age).
        self.assertEqual(self.service.heartbeat("none", 3600.0, "helper"), {"resend": True})
        state = self.service.state()
        self.assertEqual((state["status"], state["via"]), ("stale", "helper"))
        self.assertIn("can't read your game", state["message"])
        self.now += CONTACT_STALE_AFTER_SECONDS - 5
        self.service.heartbeat("none", 3600.0, "helper")
        self.now += CONTACT_STALE_AFTER_SECONDS - 5
        self.assertIn("can't read your game", self.service.state()["message"])

    def test_the_messages_name_what_is_missing(self):
        self.service.upload(self.text, "helper-id", 0.5, "helper")
        self.now += CONTACT_STALE_AFTER_SECONDS + 1
        self.assertIn("helper", self.service.state()["message"])
        page = TrackerService(MemoryStore(), "page", clock=lambda: self.now)
        page.upload(self.text, "page-id", 0.5)
        self.now += CONTACT_STALE_AFTER_SECONDS + 1
        self.assertIn("page", page.state()["message"])


class FakeDiscord:
    """Stands in for Discord. The code "user-2" signs in as player 2."""

    def authorize_url(self, redirect_uri, state, prompt="none"):
        return "https://discord.invalid/authorize?" + urllib.parse.urlencode(
            {"redirect_uri": redirect_uri, "state": state, "prompt": prompt})

    def identify(self, code, redirect_uri):
        if not code.startswith("user-"):
            raise SignInError("Discord token request returned 400.")
        number = code.removeprefix("user-")
        return Identity(number, f"Player {number}", None)


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class FakeCollection:
    """Just enough of a database collection for the map's route: documents, found by equality, newest first when sorted."""

    def __init__(self, documents=()):
        self.documents = list(documents)

    def find(self, query=None, projection=None):
        return [one for one in self.documents if all(one.get(key) == value for key, value in (query or {}).items())]

    def find_one(self, query=None, projection=None, sort=None):
        found = self.find(query)
        if sort:
            found.sort(key=lambda one: one[sort[0][0]], reverse=sort[0][1] == -1)
        return found[0] if found else None


class FakeDatabase:
    def __init__(self):
        self.collections = {}

    def __getitem__(self, name):
        return self.collections.setdefault(name, FakeCollection())


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.store = FlakyStore()
        self.url = self.serve()

    def serve(self, **options):
        """Starts a server on this test's store (a test may need a second, set up differently) and says its address."""
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{listener.getsockname()[1]}"
        # A stand-in for the built web app, so these tests don't need Node.
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        web = Path(folder.name)
        (web / "assets").mkdir()
        (web / "index.html").write_text("<!doctype html><title>test</title>", encoding="utf-8")
        (web / "sw.js").write_text("// the sprite keeper", encoding="utf-8")
        (web / "assets" / "app-1a2b.js").write_text("//" + "x" * 5000, encoding="utf-8")
        app = create_app(Accounts(self.store), Trackers(self.store), FakeDiscord(),
                         url, web, **options)
        server = uvicorn.Server(uvicorn.Config(app, log_level="critical"))
        thread = threading.Thread(target=server.run, args=([listener],), daemon=True)
        thread.start()

        def stop():
            server.should_exit = True
            thread.join(5)
            listener.close()

        self.addCleanup(stop)
        deadline = time.time() + 10
        while not server.started:
            self.assertLess(time.time(), deadline, "server did not start")
            time.sleep(0.02)
        return url

    def request(self, path, body=None, headers=None):
        request = urllib.request.Request(self.url + path, data=body, headers=headers or {})
        opener = urllib.request.build_opener(NoRedirects)
        try:
            with opener.open(request, timeout=5) as response:
                return response.status, response.read(), response.headers
        except urllib.error.HTTPError as error:
            return error.code, error.read(), error.headers
        except (ConnectionError, urllib.error.URLError):
            # The server can hang up while an oversized upload is still arriving.
            return None, b"", {}

    def start_sign_in(self):
        status, _, headers = self.request("/auth/discord/login")
        self.assertEqual(status, 303)
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(headers["Location"]).query)
        self.assertEqual(query["redirect_uri"], [self.url + "/auth/discord/callback"])
        return query["state"][0], headers["Set-Cookie"].split(";")[0]

    def sign_in(self, number):
        """Returns the session cookie."""
        state, cookie = self.start_sign_in()
        status, _, headers = self.request(
            f"/auth/discord/callback?code=user-{number}&state={state}",
            headers={"Cookie": cookie})
        self.assertEqual((status, headers["Location"]), (303, "/"))
        (session,) = [c for c in headers.get_all("Set-Cookie")
                      if c.startswith("soul_link_session=")]
        for attribute in ("HttpOnly", "SameSite=lax", "Path=/"):
            self.assertIn(attribute.lower(), session.lower())
        return session.split(";")[0]

    def me(self, cookie=None):
        return json.loads(self.request("/api/me", headers={"Cookie": cookie or ""})[1])

    def post(self, path, cookie, **body):
        return self.request(path, json.dumps(body).encode(),
                            {"X-Soul-Link": "1", "Cookie": cookie})

    def player(self, number=1):
        """Signs in and creates a run. Returns (cookie, player key)."""
        cookie = self.sign_in(number)
        self.assertEqual(self.post("/api/runs", cookie, name="Run")[0], 200)
        return cookie, self.me(cookie)["player"]

    def headers(self, cookie, player, **extra):
        return {"X-Soul-Link": "1", "X-Content-Id": "abc", "X-Snapshot-Age": "1.0",
                "X-Player": player, "Cookie": cookie, **extra}

    def send(self, who, text=None, **extra):
        text = text or make_snapshot([sample(party=(5, 20, 20))], {})
        return self.request("/api/snapshot", gzip.compress(text.encode()),
                            self.headers(*who, **{"Content-Encoding": "gzip", **extra}))

    def state(self, cookie):
        status, body, _ = self.request("/api/state", headers={"Cookie": cookie})
        self.assertEqual(status, 200)
        return json.loads(body)

    def test_upload_reaches_the_dashboard(self):
        who = self.player()
        status, body, _ = self.send(who)
        self.assertEqual((status, json.loads(body)), (200, {"accepted": True}))
        state = self.state(who[0])
        self.assertEqual(state["status"], "ok")
        self.assertEqual(state["pokemon"][0]["met_location"], "Route 201")
        self.assertEqual(sorted(state["trainer"]), ["id", "name"])
        _, reply, _ = self.request("/api/heartbeat", b"", self.headers(*who))
        self.assertEqual(json.loads(reply), {"resend": False})

    def test_a_player_in_several_runs_names_the_one_they_mean(self):
        cookie = self.sign_in(1)
        ids = []
        for name in ("One", "Two"):
            status, body, _ = self.post("/api/runs", cookie, name=name)
            self.assertEqual(status, 200)
            ids.append(json.loads(body)["id"])
        me = self.me(cookie)
        self.assertEqual((me["run"]["id"], [one["id"] for one in me["runs"]], me["max_runs"]), (ids[1], ids[::-1], 3))
        asked = json.loads(self.request(f"/api/me?run={ids[0]}", headers={"Cookie": cookie})[1])
        self.assertEqual(asked["run"]["id"], ids[0])
        self.assertTrue(asked["player"].startswith(ids[0] + "/"))
        # An upload goes to the run in the key it names, if the player is in it.
        self.assertEqual(self.send((cookie, asked["player"]))[0], 200)
        self.assertEqual([d["owner"] for d in self.store.documents.values()], [asked["player"]])
        self.assertEqual(self.send((cookie, "made-up/discord:1"))[0], 409)
        # Changing or removing a whole run needs it named once there is more than one.
        self.assertEqual(self.post("/api/runs/delete", cookie)[0], 400)
        self.assertEqual(self.request("/api/runs/rename", json.dumps({"name": "Nope"}).encode(),
                                      {"X-Soul-Link": "1", "Cookie": cookie, "Content-Type": "application/json"})[0], 400)
        self.assertEqual(self.post("/api/runs/leave", cookie)[0], 400)
        self.assertEqual(self.post(f"/api/runs/delete?run={ids[0]}", cookie)[0], 200)
        self.assertEqual([one["id"] for one in self.me(cookie)["runs"]], [ids[1]])
        # The limit holds over the web too: three runs, and a fourth is refused.
        for name, expected in (("Three", 200), ("Four", 200), ("Five", 409)):
            self.assertEqual(self.post("/api/runs", cookie, name=name)[0], expected, name)
        self.assertEqual(len(self.me(cookie)["runs"]), 3)

    def test_a_link_shows_the_run_and_joins_it(self):
        first = self.player(1)
        second = self.sign_in(2)
        code = self.me(first[0])["run"]["invite"]
        link = f"{self.url}/?join={code}"
        status, body, _ = self.post("/api/runs/peek", second, code=link)
        self.assertEqual((status, json.loads(body)["name"], json.loads(body)["full"]), (200, "Run", False))
        self.assertEqual(self.post("/api/runs/peek", "", code=link)[0], 401)
        status, body, _ = self.post("/api/runs/join", second, code=link)
        self.assertEqual((status, json.loads(body)["id"]), (200, self.me(first[0])["run"]["id"]))
        self.assertEqual(self.post("/api/runs/join", second, code=link)[0], 409)  # already in it

    # The live room ---------------------------------------------------------------------

    def room(self, who, origin=None, key=None, cookie=None):
        """A page's live connection, as a browser would open it."""
        from websockets.sync.client import connect
        headers = {"Origin": self.url if origin is None else origin}
        if (who[0] if cookie is None else cookie):
            headers["Cookie"] = who[0] if cookie is None else cookie
        return connect(self.url.replace("http", "ws", 1) + "/api/ws?key=" + urllib.parse.quote(key or who[1], safe="/:"), additional_headers=headers, open_timeout=5)

    def two_players(self):
        first = self.player(1)
        second = self.sign_in(2)
        self.assertEqual(self.post("/api/runs/join", second, code=self.me(first[0])["run"]["invite"])[0], 200)
        return first, (second, self.me(second)["player"])

    def test_the_live_room_is_only_for_the_players_of_a_run_who_ask_from_their_own_page(self):
        from websockets.exceptions import InvalidStatus
        first, second = self.two_players()
        stranger = (self.sign_in(3), "x")
        for label, attempt in (
            ("another website", lambda: self.room(first, origin="https://example.com")),
            ("no origin", lambda: self.room(first, origin="")),
            ("signed out", lambda: self.room(first, cookie="")),
            ("another account's key", lambda: self.room(first, key=second[1])),
            ("a made-up key", lambda: self.room(first, key="made-up/discord:1")),
            ("not in any run", lambda: self.room(stranger, key=first[1])),
        ):
            with self.assertRaises((InvalidStatus, ConnectionError), msg=label):
                attempt().recv(2)

    def next_trade(self, socket, what):
        """The first trade message of this kind on a page's line that has not been taken yet. Others are kept for later, in the order they came (the partner's offer can arrive
        before one's own is acknowledged)."""
        kept = self.__dict__.setdefault("_kept", {}).setdefault(id(socket), [])
        for _ in range(40):
            for message in kept:
                if message["what"] == what:
                    kept.remove(message)
                    return message
            message = json.loads(socket.recv(5))
            if message.get("t") == "trade":
                kept.append(message)
        raise AssertionError(f"no trade message '{what}'")

    def test_a_whole_trade_over_the_live_line_between_two_real_trackers(self):
        """Through the real server: two pages on the room's line, each player's tracker told what they own, the steps of the trade, and each tracker marking what it gave away."""
        first, second = self.two_players()
        mine = sample(pid=0x1111, nickname="Sprout", party=(5, 20, 20))
        theirs = make_pokemon(390, pid=0x2222, nickname="Chim", party=(5, 20, 20), trainer=(111, 222), trainer_name="Ash")
        self.assertEqual(self.send(first, make_snapshot([mine], {}))[0], 200)
        self.assertEqual(self.send(second, make_snapshot([theirs], {}, trainer_ids=(111, 222)))[0], 200)

        def offer(raw):
            return json.dumps({"t": "trade", "what": "offer", "mon": raw[:136].hex(), "party": raw.hex(), "trainer": "11" * 32})

        with self.room(first) as a, self.room(second) as b:
            a.send(offer(mine))
            b.send(offer(theirs))
            a_id, b_id = self.next_trade(a, "mine")["id"], self.next_trade(b, "mine")["id"]
            # Each is shown the other's Pokémon, described by the tracker of the player who owns it.
            self.assertEqual(self.next_trade(a, "offered")["summary"]["species"], "Chimchar")
            self.assertEqual(self.next_trade(b, "offered")["summary"]["species"], "Turtwig")
            a.send(json.dumps({"t": "trade", "what": "confirm", "mine": a_id, "theirs": b_id}))
            b.send(json.dumps({"t": "trade", "what": "confirm", "mine": b_id, "theirs": a_id}))
            asked = self.next_trade(a, "prepare")
            self.assertEqual(self.next_trade(b, "prepare")["trade"], asked["trade"])
            # Each page is given the other's whole Pokémon to write into its game.
            self.assertEqual(asked["get"], theirs.hex())
            for page in (a, b):
                page.send(json.dumps({"t": "trade", "what": "ready", "trade": asked["trade"], "ok": True}))
            self.next_trade(a, "commit")
            self.next_trade(b, "commit")
            for page in (a, b):
                page.send(json.dumps({"t": "trade", "what": "done", "trade": asked["trade"], "ok": True}))
            self.assertEqual(self.next_trade(a, "complete")["gave"]["species"], "Turtwig")
            self.assertEqual(self.next_trade(b, "complete")["gave"]["species"], "Chimchar")
        # Each tracker now shows what its player gave away as traded, and no longer lets it be linked.
        for who, species in ((first, "Turtwig"), (second, "Chimchar")):
            (entry,) = [one for one in self.state(who[0])["pokemon"] if one["species"] == species]
            self.assertEqual(entry["location"], "traded")

    def test_a_pokemon_from_a_pc_box_is_offered_and_traded_like_one_from_the_party(self):
        """The server cannot tell where in the game an offered Pokémon is (the page sends the same box form and a whole party form made from it): a boxed one that the player's tracker
        has, and no other, is accepted, shown to the partner, and marked as traded when the trade is done."""
        first, second = self.two_players()
        kept = sample(pid=0x1111, nickname="Sprout", party=(5, 20, 20))
        boxed = sample(pid=0x3333, nickname="Boxy")
        theirs = make_pokemon(390, pid=0x2222, nickname="Chim", party=(5, 20, 20), trainer=(111, 222), trainer_name="Ash")
        self.assertEqual(self.send(first, make_snapshot([kept], {(2, 5): boxed}))[0], 200)
        self.assertEqual(self.send(second, make_snapshot([theirs], {}, trainer_ids=(111, 222)))[0], 200)

        def offer(raw, box=None):
            return json.dumps({"t": "trade", "what": "offer", "mon": raw[:136].hex(), "party": raw.hex() if len(raw) == 236 else (raw[:136] + bytes(100)).hex(), "trainer": "11" * 32})

        with self.room(first) as a, self.room(second) as b:
            # A Pokémon the player's game has not reported is refused, boxed or not.
            a.send(offer(sample(pid=0x4444, nickname="Nobody")))
            self.assertIn("has not reported", self.next_trade(a, "failed")["why"])
            a.send(offer(boxed))
            b.send(offer(theirs))
            a_id, b_id = self.next_trade(a, "mine")["id"], self.next_trade(b, "mine")["id"]
            self.assertEqual(self.next_trade(b, "offered")["summary"]["nickname"], "Boxy")
            self.assertEqual(self.next_trade(a, "offered")["summary"]["species"], "Chimchar")
            a.send(json.dumps({"t": "trade", "what": "confirm", "mine": a_id, "theirs": b_id}))
            b.send(json.dumps({"t": "trade", "what": "confirm", "mine": b_id, "theirs": a_id}))
            asked = self.next_trade(a, "prepare")
            self.assertEqual(self.next_trade(b, "prepare")["trade"], asked["trade"])
            for page in (a, b):
                page.send(json.dumps({"t": "trade", "what": "ready", "trade": asked["trade"], "ok": True}))
            self.next_trade(a, "commit")
            self.next_trade(b, "commit")
            for page in (a, b):
                page.send(json.dumps({"t": "trade", "what": "done", "trade": asked["trade"], "ok": True}))
            self.assertEqual(self.next_trade(a, "complete")["gave"]["nickname"], "Boxy")
        # Only the boxed Pokémon is marked as traded; the one in the party stays.
        entries = {one["nickname"]: one["location"] for one in self.state(first[0])["pokemon"]}
        self.assertEqual(entries["Boxy"], "traded")
        self.assertNotEqual(entries["Sprout"], "traded")

    def test_a_players_steps_reach_their_partner_at_once_and_the_map_still_hears_them(self):
        first, second = self.two_players()
        self.assertEqual(self.send(first)[0], 200)  # the map and the status read a position only while the game is being read
        with self.room(second) as theirs:
            self.assertEqual(json.loads(theirs.recv(2)), {"t": "welcome", "online": False, "pos": None})
            with self.room(first) as mine:
                self.assertEqual(json.loads(mine.recv(2)), {"t": "welcome", "online": True, "pos": None})
                self.assertEqual(json.loads(theirs.recv(2)), {"t": "presence", "online": True})
                mine.send(json.dumps({"t": "pos", "map": 3, "x": 174, "z": 777, "facing": 1}))
                self.assertEqual(json.loads(theirs.recv(2)), {"t": "pos", "map": 3, "x": 174, "z": 777, "facing": 1})
                # Not a position, and not allowed: nothing happens, and the line stays up.
                for text in ("nope", json.dumps({"t": "pos", "map": 99999, "x": 1, "z": 1}), json.dumps({"t": "trade"})):
                    mine.send(text)
                mine.send(json.dumps({"t": "ping"}))
                self.assertEqual(json.loads(mine.recv(2)), {"t": "pong"})
                # The page that polls (the map, the status) is told the same position.
                status, body, _ = self.request("/api/partner/position", headers={"Cookie": second[0]})
                self.assertEqual((status, json.loads(body)["location"]), (200, {"map": 3, "x": 174, "z": 777, "facing": 1}))
            self.assertEqual(json.loads(theirs.recv(2)), {"t": "presence", "online": False})

    def test_a_look_at_the_partners_party_goes_to_the_partner_and_nobody_else_and_nothing_is_kept(self):
        first, second = self.two_players()
        party = "02" + "cd" * (2 * 236)
        with self.room(second) as theirs, self.room(first) as mine:
            theirs.recv(2)
            mine.recv(2)
            theirs.recv(2)  # presence of the first
            mine.send(json.dumps({"t": "look", "what": "ask"}))
            self.assertEqual(json.loads(theirs.recv(2)), {"t": "look", "what": "ask"})
            theirs.send(json.dumps({"t": "look", "what": "show", "party": party}))
            self.assertEqual(json.loads(mine.recv(2)), {"t": "look", "what": "show", "party": party})
            # Not hex, or far too long: dropped, the line stays up.
            theirs.send(json.dumps({"t": "look", "what": "show", "party": "zz"}))
            theirs.send(json.dumps({"t": "look", "what": "show", "party": "ab" * 5000}))
            theirs.send(json.dumps({"t": "ping"}))
            self.assertEqual(json.loads(theirs.recv(2)), {"t": "pong"})

    def test_a_page_that_connects_later_is_told_where_the_partner_already_is(self):
        first, second = self.two_players()
        self.assertEqual(self.send(first)[0], 200)
        with self.room(first) as mine:
            mine.recv(2)
            mine.send(json.dumps({"t": "pos", "map": 3, "x": 5, "z": 6, "facing": 0}))
            time.sleep(0.2)
            with self.room(second) as theirs:
                self.assertEqual(json.loads(theirs.recv(2)), {"t": "welcome", "online": True, "pos": {"map": 3, "x": 5, "z": 6, "facing": 0}})

    def test_discord_is_asked_without_its_screen_unless_switching_or_it_must(self):
        prompt = lambda headers: urllib.parse.parse_qs(urllib.parse.urlsplit(headers["Location"]).query)["prompt"]
        _, _, headers = self.request("/auth/discord/login")
        self.assertEqual(prompt(headers), ["none"])
        _, _, headers = self.request("/auth/discord/login?switch=1")
        self.assertEqual(prompt(headers), ["consent"])
        # Someone who never approved the site is sent on to Discord's screen, not told that it was cancelled.
        state, cookie = self.start_sign_in()
        for error in ("consent_required", "interaction_required", "login_required"):
            status, _, headers = self.request(f"/auth/discord/callback?error={error}&state={state}", headers={"Cookie": cookie})
            self.assertEqual(status, 303, error)
            self.assertEqual(prompt(headers), ["consent"], error)
        # Saying no on that screen is a cancel.
        status, _, headers = self.request(f"/auth/discord/callback?error=access_denied&state={state}", headers={"Cookie": cookie})
        self.assertEqual((status, headers["Location"]), (303, "/?signin=cancelled"))

    def test_the_browsers_cookie_is_made_longer_with_the_sign_in(self):
        cookie = self.sign_in(1)
        token = cookie.split("=", 1)[1]
        # Make the session look nearly used up, then ask who is signed in.
        old = self.store.sessions[hashlib.sha256(token.encode()).hexdigest()]
        self.store.sessions[hashlib.sha256(token.encode()).hexdigest()] = (old[0], datetime.now(timezone.utc) + timedelta(days=5))
        status, _, headers = self.request("/api/me", headers={"Cookie": cookie})
        self.assertEqual(status, 200)
        renewed = [c for c in headers.get_all("Set-Cookie") if c.startswith("soul_link_session=")]
        self.assertEqual(len(renewed), 1)
        self.assertIn(f"Max-Age={SESSION_SECONDS}", renewed[0])
        # Once is enough.
        _, _, again = self.request("/api/me", headers={"Cookie": cookie})
        self.assertFalse([c for c in (again.get_all("Set-Cookie") or []) if c.startswith("soul_link_session=")])

    def test_nothing_works_without_signing_in(self):
        nobody = ("soul_link_session=made-up", "run/discord:1")
        self.assertEqual(self.me(), {"user": None})
        self.assertEqual(self.request("/api/state")[0], 401)
        self.assertEqual(self.send(nobody)[0], 401)
        self.assertEqual(self.request("/api/heartbeat", b"", self.headers(*nobody))[0], 401)
        self.assertEqual(self.post("/api/runs", nobody[0], name="Run")[0], 401)
        self.assertEqual(self.post("/api/runs/join", nobody[0], code="x")[0], 401)
        self.assertEqual(self.post("/api/runs/leave", nobody[0])[0], 401)
        self.assertEqual(self.store.documents, {})
        self.assertEqual(self.store.runs, {})

    def test_tracking_needs_a_run(self):
        cookie = self.sign_in(1)
        self.assertEqual(self.request("/api/state", headers={"Cookie": cookie})[0], 409)
        self.assertEqual(self.send((cookie, ""))[0], 409)
        self.assertEqual(self.store.documents, {})

    def test_players_cannot_touch_each_others_game(self):
        first = self.player(1)
        second_cookie = self.sign_in(2)
        invite = self.me(first[0])["run"]["invite"]
        self.assertEqual(self.post("/api/runs/join", second_cookie, code=invite)[0], 200)
        second = (second_cookie, self.me(second_cookie)["player"])
        self.assertEqual(self.send(first)[0], 200)
        self.assertEqual(self.state(second_cookie)["pokemon"], [])
        # Naming the partner's key does not let one player write their data.
        self.assertEqual(self.send((second_cookie, first[1]))[0], 409)
        self.assertEqual(self.request("/api/heartbeat", b"",
                                      self.headers(second_cookie, first[1]))[0], 409)
        self.assertEqual([d["owner"] for d in self.store.documents.values()], [first[1]])
        self.assertEqual(self.send(second)[0], 200)
        self.assertEqual(sorted(d["owner"] for d in self.store.documents.values()),
                         sorted([first[1], second[1]]))
        # Neither player learns the other's Discord ID from the run details.
        self.assertNotIn("discord:2", json.dumps(self.me(first[0])))

    def partner(self, cookie, since=None):
        query = f"?since={since}" if since else ""
        status, body, _ = self.request("/api/partner/state" + query,
                                       headers={"Cookie": cookie})
        return status, json.loads(body)

    def pair(self):
        """Two players in one run, as (cookie, player key) each."""
        first = self.player(1)
        cookie = self.sign_in(2)
        invite = self.me(first[0])["run"]["invite"]
        self.assertEqual(self.post("/api/runs/join", cookie, code=invite)[0], 200)
        return first, (cookie, self.me(cookie)["player"])

    def test_a_partner_sees_where_you_are(self):
        first, second = self.pair()
        self.send(first)
        sent = lambda text: self.request("/api/position", text.encode(), self.headers(*first))[0]
        self.assertEqual(sent('{"map": 45, "x": 300, "z": 736, "facing": 1}'), 200)
        status, body, _ = self.request("/api/partner/position", headers={"Cookie": second[0]})
        self.assertEqual((status, json.loads(body)["location"]), (200, {"map": 45, "x": 300, "z": 736, "facing": 1}))
        # Nonsense is refused and changes nothing; so is a position for someone else's game.
        self.assertEqual(sent('{"map": 99999, "x": 1, "z": 1}'), 400)
        self.assertEqual(sent("not json"), 400)
        self.assertEqual(self.request("/api/position", b'{"map": 45, "x": 1, "z": 1}', self.headers(second[0], first[1]))[0], 409)
        self.assertEqual(json.loads(self.request("/api/partner/position", headers={"Cookie": second[0]})[1])["location"]["x"], 300)

    def test_a_partner_gets_the_last_few_steps_with_the_time_each_was_written(self):
        first, second = self.pair()
        self.send(first)
        # The page that forwards the position says how long ago the game wrote it (the file's own time), so a late look at the file moves nothing.
        for x, ago in ((300, "0.9"), (302, "0.4"), (304, "0.0")):
            body = f'{{"map": 45, "x": {x}, "z": 736, "facing": 1}}'.encode()
            self.assertEqual(self.request("/api/position", body, self.headers(*first, **{"X-Position-Age": ago}))[0], 200)
        answer = json.loads(self.request("/api/partner/position", headers={"Cookie": second[0]})[1])
        self.assertEqual(answer["location"]["x"], 304)
        self.assertEqual([step[2] for step in answer["recent"]], [300, 302, 304])
        ages = [step[0] for step in answer["recent"]]
        self.assertEqual(ages, sorted(ages, reverse=True))
        self.assertGreaterEqual(ages[0], 0.9)
        # A made-up age (not a number, or less than nothing) is taken as now.
        for ago in ("soon", "-5", "nan"):
            self.assertEqual(self.request("/api/position", b'{"map": 45, "x": 310, "z": 736}', self.headers(*first, **{"X-Position-Age": ago}))[0], 200)
        self.assertLess(json.loads(self.request("/api/partner/position", headers={"Cookie": second[0]})[1])["recent"][-1][0], 1.0)

    def test_partners_see_each_others_game(self):
        first, second = self.pair()
        self.send(first)
        status, seen = self.partner(second[0])
        self.assertEqual((status, seen["status"]), (200, "ok"))
        self.assertEqual([p["nickname"] for p in seen["pokemon"]], ["Sprout"])
        # Only these: nothing about the other player's setup or their account.
        self.assertEqual(sorted(seen), ["pokemon", "revision", "status", "trainer"])
        self.assertEqual(sorted(seen["trainer"]), ["id", "name"])
        self.assertNotIn("discord:", json.dumps(seen))
        # Each sees the other, never themselves.
        self.assertEqual(self.partner(first[0])[1]["pokemon"], [])
        again = self.partner(second[0], seen["revision"])[1]
        self.assertNotIn("pokemon", again)

    def test_only_a_partner_can_see_a_game(self):
        first = self.player(1)
        self.send(first)
        self.assertEqual(self.partner("")[0], 401)
        self.assertEqual(self.partner(first[0])[0], 404)  # nobody has joined
        outsider = self.sign_in(3)
        self.assertEqual(self.partner(outsider)[0], 409)  # no run
        self.assertEqual(self.post("/api/runs", outsider, name="Mine")[0], 200)
        self.assertEqual(self.partner(outsider)[0], 404)  # their own run only
        # Asking for someone by name does nothing.
        status, body, _ = self.request(
            "/api/partner/state?player=" + urllib.parse.quote(first[1]),
            headers={"Cookie": outsider})
        self.assertEqual(status, 404)
        self.assertNotIn(b"Sprout", body)

    def test_leaving_ends_access_both_ways_at_once(self):
        first, second = self.pair()
        self.send(first)
        self.send(second)
        self.assertEqual(self.partner(second[0])[0], 200)  # now cached
        self.assertEqual(self.post("/api/runs/leave", second[0])[0], 200)
        self.assertEqual(self.partner(second[0])[0], 409)
        self.assertEqual(self.partner(first[0])[0], 404)
        # Whoever takes the empty place sees only the player who stayed.
        third = self.sign_in(3)
        invite = self.me(first[0])["run"]["invite"]
        self.assertEqual(self.post("/api/runs/join", third, code=invite)[0], 200)
        self.assertEqual(self.partner(first[0])[1]["pokemon"], [])
        self.assertEqual(len(self.partner(third)[1]["pokemon"]), 1)

    def test_either_player_can_delete_the_whole_run(self):
        first, second = self.pair()
        self.send(first)
        self.send(second)
        self.assertEqual(self.post("/api/runs/delete", "")[0], 401)
        self.assertEqual(self.post("/api/runs/delete", second[0])[0], 200)
        # Both are out of the run, and nobody can see the other's game.
        self.assertIsNone(self.me(first[0])["run"])
        self.assertIsNone(self.me(second[0])["run"])
        self.assertEqual(self.partner(first[0])[0], 409)
        # Without a run there is nothing to delete.
        self.assertEqual(self.post("/api/runs/delete", second[0])[0], 404)
        # They can start again, and the old games are not carried over.
        self.assertEqual(self.post("/api/runs", first[0], name="Again")[0], 200)
        self.assertEqual(self.partner(first[0])[0], 404)

    def linkable(self):
        """Two partners, each with two Pokémon. Returns players and their keys."""
        first, second = self.pair()
        keys = []
        for who, base in ((first, 100), (second, 200)):
            party = [sample(base + 1, party=(5, 20, 20)), sample(base + 2, party=(6, 21, 21))]
            self.send(who, make_snapshot(party, {}))
            keys.append(sorted(p["key"] for p in self.state(who[0])["pokemon"]))
        return first, second, keys[0], keys[1]

    def links(self, cookie):
        status, body, _ = self.request("/api/links", headers={"Cookie": cookie})
        return status, json.loads(body).get("links")

    def link(self, cookie, mine, theirs):
        return self.post("/api/links", cookie, mine=mine, theirs=theirs)[0]

    def test_a_link_is_seen_from_both_sides_and_either_can_remove_it(self):
        first, second, a, b = self.linkable()
        self.assertEqual(self.link(first[0], a[0], b[1]), 200)
        (seen,) = self.links(first[0])[1]
        (other,) = self.links(second[0])[1]
        self.assertEqual((seen["mine"], seen["theirs"]), (a[0], b[1]))
        self.assertEqual((other["mine"], other["theirs"]), (b[1], a[0]))
        self.assertNotIn("discord:", json.dumps(other))
        self.assertEqual(self.post("/api/links/remove", second[0], id=seen["id"])[0], 200)
        self.assertEqual(self.links(first[0])[1], [])
        # Removing it again is fine, in case both click at once.
        self.assertEqual(self.post("/api/links/remove", first[0], id=seen["id"])[0], 200)

    def test_a_pokemon_has_at_most_one_link(self):
        first, second, a, b = self.linkable()
        self.assertEqual(self.link(first[0], a[0], b[0]), 200)
        self.assertEqual(self.link(first[0], a[0], b[1]), 409)
        self.assertEqual(self.link(second[0], b[0], a[1]), 409)
        self.assertEqual(self.link(second[0], b[0], a[0]), 409)  # the same pair
        self.assertEqual(self.link(second[0], b[1], a[1]), 200)
        self.assertEqual(len(self.links(first[0])[1]), 2)

    def test_links_survive_moving_and_a_server_restart(self):
        first, second, a, b = self.linkable()
        self.link(first[0], a[0], b[0])
        boxed = {(1, 1): sample(101), (1, 2): sample(102)}
        self.send(first, make_snapshot([], boxed), **{"X-Content-Id": "moved"})
        self.assertEqual(len(self.links(second[0])[1]), 1)
        # A new Links on the same database, as after a restart.
        player = Accounts(self.store).player(second[0].split("=", 1)[1])
        restarted = Links(self.store, Trackers(self.store))
        self.assertEqual([(x["mine"], x["theirs"]) for x in restarted.list(player)],
                         [(b[0], a[0])])

    def test_only_real_pokemon_of_the_right_player_can_be_linked(self):
        first, _, a, b = self.linkable()
        for mine, theirs in ((a[0], "made-up"), ("made-up", b[0]),
                             (b[0], a[0]), (a[0], a[1])):
            self.assertEqual(self.link(first[0], mine, theirs), 404, (mine, theirs))
        self.assertEqual(self.store.link_documents, {})

    def test_other_players_cannot_see_or_change_links(self):
        first, _, a, b = self.linkable()
        self.link(first[0], a[0], b[0])
        (made,) = self.links(first[0])[1]
        self.assertEqual(self.links("")[0], 401)
        self.assertEqual(self.post("/api/links", "", mine=a[1], theirs=b[1])[0], 401)
        outsider = self.sign_in(3)
        self.assertEqual(self.links(outsider)[0], 409)
        self.post("/api/runs", outsider, name="Other")
        self.assertEqual(self.links(outsider), (200, []))
        self.assertEqual(self.link(outsider, a[1], b[1]), 409)  # no partner
        self.post("/api/links/remove", outsider, id=made["id"])
        self.assertEqual(len(self.links(first[0])[1]), 1)
        # Another website cannot link or unlink as the player.
        for path, body in (("/api/links", {"mine": a[1], "theirs": b[1]}),
                           ("/api/links/remove", {"id": made["id"]})):
            self.assertEqual(self.request(path, json.dumps(body).encode(),
                                          {"Cookie": first[0]})[0], 403, path)
        self.assertEqual(len(self.store.link_documents), 1)

    def test_a_partner_who_returns_finds_the_links_again(self):
        first, second, a, b = self.linkable()
        self.link(first[0], a[0], b[0])
        self.post("/api/runs/leave", second[0])
        self.assertEqual(self.links(first[0]), (200, []))
        invite = self.me(first[0])["run"]["invite"]
        self.post("/api/runs/join", second[0], code=invite)
        self.assertEqual(len(self.links(first[0])[1]), 1)

    def test_a_new_partner_is_not_blocked_by_the_old_ones_links(self):
        first, second, a, b = self.linkable()
        self.link(first[0], a[0], b[0])
        self.post("/api/runs/leave", second[0])
        cookie = self.sign_in(3)
        invite = self.me(first[0])["run"]["invite"]
        self.post("/api/runs/join", cookie, code=invite)
        third = (cookie, self.me(cookie)["player"])
        self.send(third, make_snapshot([sample(301, party=(5, 20, 20))], {}))
        new_key = self.state(cookie)["pokemon"][0]["key"]
        self.assertEqual(self.links(first[0])[1], [])
        self.assertEqual(self.link(first[0], a[0], new_key), 200)
        self.assertEqual(len(self.store.link_documents), 1)

    def test_deleting_a_run_deletes_its_links(self):
        first, second, a, b = self.linkable()
        self.link(first[0], a[0], b[0])
        self.post("/api/runs/leave", second[0])
        self.post("/api/runs/leave", first[0])
        self.assertEqual(self.store.link_documents, {})

    def test_join_errors_are_explained(self):
        cookie = self.sign_in(1)
        status, body, _ = self.post("/api/runs/join", cookie, code="WRONG")
        self.assertEqual(status, 404)
        self.assertIn("doesn't work", json.loads(body)["detail"])
        self.assertEqual(self.post("/api/runs", cookie, wrong="field")[0], 400)

    def test_signing_out_ends_the_session(self):
        who = self.player()
        status, _, headers = self.post("/auth/logout", who[0])
        self.assertEqual(status, 200)
        self.assertIn("max-age=0", headers["Set-Cookie"].lower())
        # The old cookie no longer works even if someone kept it.
        self.assertEqual(self.request("/api/state", headers={"Cookie": who[0]})[0], 401)

    def test_sign_in_must_start_in_the_same_browser(self):
        state, cookie = self.start_sign_in()
        for path, sent in ((f"code=user-1&state={state}", ""),
                           ("code=user-1&state=forged", cookie),
                           ("code=user-1", cookie)):
            status, _, headers = self.request(
                f"/auth/discord/callback?{path}", headers={"Cookie": sent})
            self.assertEqual((status, headers["Location"]), (303, "/?signin=expired"))
        self.assertEqual(self.store.sessions, {})

    def test_cancelled_and_failed_sign_in(self):
        for query, problem in (("error=access_denied", "cancelled"), ("code=bad", "failed")):
            state, cookie = self.start_sign_in()
            _, _, headers = self.request(
                f"/auth/discord/callback?{query}&state={state}", headers={"Cookie": cookie})
            self.assertEqual(headers["Location"], f"/?signin={problem}")
        self.assertEqual(self.store.sessions, {})

    def test_sign_in_moves_to_the_registered_host_name(self):
        port = self.url.rsplit(":", 1)[1]
        status, _, headers = self.request("/auth/discord/login",
                                          headers={"Host": f"localhost:{port}"})
        self.assertEqual((status, headers["Location"]),
                         (303, f"{self.url}/auth/discord/login"))
        self.assertIsNone(headers["Set-Cookie"])

    def test_serves_the_page_with_security_headers(self):
        for path in ("/", "/assets/app-1a2b.js"):
            status, _, headers = self.request(path)
            self.assertEqual(status, 200, path)
            self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
            # The browser emulator is WebAssembly (and makes more of it as the game runs): allowed, and nothing else may evaluate code.
            self.assertIn("script-src 'self' 'wasm-unsafe-eval'", headers["Content-Security-Policy"])
            self.assertNotIn("'unsafe-eval'", headers["Content-Security-Policy"].replace("'wasm-unsafe-eval'", ""))
            self.assertIn("object-src 'none'", headers["Content-Security-Policy"])
            # No website may put the site in a frame, its own pages included (a copy of the app in a frame was tried and taken out again: the start page shows pictures of the app).
            self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
            self.assertIn("microphone=()", headers["Permissions-Policy"])
        self.assertEqual(self.request("/%2e%2e/%2e%2e/.env")[0], 404)

    def test_only_hashed_files_are_cached(self):
        self.assertIn("immutable", self.request("/assets/app-1a2b.js")[2]["Cache-Control"])
        for path in ("/", "/api/me", "/assets/missing.js"):
            self.assertEqual(self.request(path)[2]["Cache-Control"], "no-store", path)

    def test_large_replies_are_compressed(self):
        _, body, headers = self.request("/assets/app-1a2b.js",
                                        headers={"Accept-Encoding": "gzip"})
        self.assertEqual(headers["Content-Encoding"], "gzip")
        self.assertEqual(gzip.decompress(body)[:2], b"//")

    def test_pokemon_are_only_sent_when_they_change(self):
        who = self.player()
        self.send(who)
        first = self.state(who[0])
        status, body, _ = self.request(f"/api/state?since={first['revision']}",
                                       headers={"Cookie": who[0]})
        again = json.loads(body)
        self.assertEqual((status, again["revision"]), (200, first["revision"]))
        self.assertNotIn("pokemon", again)
        stale = json.loads(self.request("/api/state?since=old",
                                        headers={"Cookie": who[0]})[1])
        self.assertEqual(len(stale["pokemon"]), 1)

    def test_health_check_answers_to_any_host_name(self):
        status, body, _ = self.request("/healthz", headers={"Host": "10.0.0.5"})
        self.assertEqual((status, json.loads(body)), (200, {"ok": True}))
        # Only that address; nothing else is opened up.
        for path in ("/", "/healthz/", "/api/me"):
            self.assertEqual(
                self.request(path, headers={"Host": "10.0.0.5"})[0], 400, path)

    def test_a_renamed_site_sends_its_old_name_on_to_the_new_one(self):
        self.url = self.serve(aliases=("old.example.com",))
        old = {"Host": "old.example.com"}
        # A page, with its query; a post keeps its method (308); and the path is only ever put after the public address.
        status, _, headers = self.request("/runs?x=1&y=2", headers=old)
        self.assertEqual((status, headers["Location"]), (308, self.url + "/runs?x=1&y=2"))
        status, _, headers = self.request("/api/helper/pair", body=b"{}", headers=old)
        self.assertEqual((status, headers["Location"]), (308, self.url + "/api/helper/pair"))
        status, _, headers = self.request("//evil.example/x", headers=old)
        self.assertEqual((status, headers["Location"]), (308, self.url + "//evil.example/x"))
        # The port does not matter, nor the case; the new name and the health check are served as before; any other name is still refused.
        self.assertEqual(self.request("/", headers={"Host": "OLD.example.com:443"})[0], 308)
        self.assertEqual(self.request("/")[0], 200)
        self.assertEqual(self.request("/healthz", headers=old)[0], 200)
        self.assertEqual(self.request("/", headers={"Host": "other.example.com"})[0], 400)
        # Nothing is sent to a name that is not listed.
        self.assertEqual(self.request("/", headers={"Host": "old.example.com.evil.test"})[0], 400)

    def test_tracker_download(self):
        status, body, headers = self.request("/download/SoulLinkTracker.zip")
        self.assertEqual(status, 200)
        self.assertIn("attachment", headers["Content-Disposition"])
        with zipfile.ZipFile(BytesIO(body)) as archive:
            self.assertEqual(sorted(archive.namelist()), ["READ ME.txt", "soullink_reader.lua"])
            script = archive.read("soullink_reader.lua").decode()
        # The script must write beside itself, wherever the folder is.
        self.assertIn('script_dir .. "snapshot.json"', script)

    def test_a_page_that_runs_the_game_itself_says_so(self):
        who = self.player()
        # The folder the Lua script writes (no header) and the emulator in the page (X-Reader) are told apart: the site words its messages for each.
        self.assertEqual(self.send(who)[0], 200)
        self.assertEqual(self.state(who[0])["via"], "page")
        text = make_snapshot([sample(party=(5, 20, 20), nickname="Browser")], {})
        status, body, _ = self.send(who, text, **{"X-Reader": "emulator", "X-Content-Id": "emu-1"})
        self.assertEqual((status, json.loads(body)), (200, {"accepted": True}))
        state = self.state(who[0])
        self.assertEqual((state["via"], state["status"]), ("emulator", "ok"))
        self.assertEqual([p["nickname"] for p in state["pokemon"]], ["Browser"])
        # Anything but the one word is the folder's way, so a typo cannot make up a new kind of sender: it is treated as the folder, which the emulator outranks.
        status, body, _ = self.send(who, text, **{"X-Reader": "something else", "X-Content-Id": "emu-2"})
        self.assertEqual((status, json.loads(body)), (200, {"accepted": True, "emulator": True}))
        self.assertEqual(self.state(who[0])["via"], "emulator")

    def test_other_websites_cannot_act_for_a_player(self):
        who = self.player()
        without_header = self.headers(*who)
        del without_header["X-Soul-Link"]
        self.assertEqual(self.request("/api/snapshot", b"{}", without_header)[0], 403)
        self.assertEqual(self.send(who, "{}", Origin="https://example.com")[0], 403)
        for path in ("/api/runs/leave", "/auth/logout"):
            self.assertEqual(self.request(path, b"", {"Cookie": who[0]})[0], 403, path)
        self.assertEqual(
            self.request("/api/runs", b'{"name": "x"}', {"Cookie": who[0]})[0], 403)
        self.assertEqual(self.request("/api/state", headers={"Host": "example.com"})[0], 400)
        self.assertEqual(self.store.documents, {})
        self.assertEqual(self.me(who[0])["player"], who[1])  # still in the run

    def test_bad_uploads_are_refused(self):
        who = self.player()
        self.assertEqual(self.send(who, " " * (MAX_SNAPSHOT_BYTES * 20))[0], 413)
        self.assertIn(
            self.request("/api/snapshot", os.urandom(300_000), self.headers(*who))[0],
            (413, None))
        self.assertEqual(self.store.documents, {})
        self.assertEqual(self.send(who, "not json")[0], 400)
        self.assertEqual(self.send(who, "{}", **{"X-Snapshot-Age": "nan"})[0], 400)
        compressed = self.headers(*who, **{"Content-Encoding": "gzip"})
        self.assertEqual(self.request("/api/snapshot", b"junk", compressed)[0], 400)

    def test_database_failure_is_reported(self):
        who = self.player()
        self.store.failing = True
        status, body, _ = self.send(who)
        self.assertEqual(status, 503)
        self.assertIn("MongoDB", json.loads(body)["detail"])

    # The helper ------------------------------------------------------------

    def ask_for_code(self, cookie, expect=200):
        status, body, _ = self.post("/api/helper/code", cookie)
        self.assertEqual(status, expect)
        return json.loads(body)

    def pair_helper(self, code, name="My PC"):
        return self.request("/api/helper/pair", json.dumps({"code": code, "name": name}).encode(), {"Content-Type": "application/json"})

    def helper_headers(self, token, **extra):
        return {"Authorization": f"Bearer {token}", "X-Content-Id": "helper-1", "X-Snapshot-Age": "0.5", **extra}

    def helper_for(self, cookie):
        """A paired helper's token for the player behind this cookie."""
        status, body, _ = self.pair_helper(self.ask_for_code(cookie)["code"])
        self.assertEqual(status, 200)
        return json.loads(body)["token"]

    def helper_sends(self, token, text=None, **extra):
        text = text or make_snapshot([sample(party=(5, 20, 20))], {})
        return self.request("/api/snapshot", gzip.compress(text.encode()), self.helper_headers(token, **{"Content-Encoding": "gzip", **extra}))

    def test_a_helper_uploads_with_its_token_and_nothing_else(self):
        cookie, key = self.player(1)
        token = self.helper_for(cookie)
        # No cookie, no page header: only the token.
        status, body, _ = self.helper_sends(token)
        self.assertEqual((status, json.loads(body)), (200, {"accepted": True}))
        state = self.state(cookie)
        self.assertEqual((state["status"], state["via"], state["pokemon"][0]["nickname"]), ("ok", "helper", "Sprout"))
        self.assertEqual([d["owner"] for d in self.store.documents.values()], [key])
        self.assertEqual(json.loads(self.request("/api/heartbeat", b"", self.helper_headers(token))[1]), {"resend": False})
        position = b'{"map": 45, "x": 300, "z": 736, "facing": 1}'
        self.assertEqual(self.request("/api/position", position, self.helper_headers(token, **{"X-Position-Age": "0.2"}))[0], 200)
        # It can say who it is working for.
        status, body, _ = self.request("/api/helper/me", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual((status, json.loads(body)), (200, {"player": "Player 1", "run": "Run", "partner": None}))

    def test_a_token_opens_nothing_but_uploads(self):
        cookie, _ = self.player(1)
        token = self.helper_for(cookie)
        bearer = {"Authorization": f"Bearer {token}"}
        for path in ("/api/state", "/api/me", "/api/links", "/api/partner/state", "/api/helper/devices"):
            status, body, _ = self.request(path, headers=bearer)
            self.assertIn(status, (401, 200), path)
            if path != "/api/me":
                self.assertEqual(status, 401, path)
            else:
                self.assertEqual(json.loads(body), {"user": None})
        self.assertEqual(self.request("/auth/logout", b"", bearer)[0], 403)

    def test_a_helper_uploads_for_its_player_only(self):
        first, second = self.pair()
        token = self.helper_for(first[0])
        # A made-up claim in the page's header does nothing: the token decides.
        self.assertEqual(self.helper_sends(token, **{"X-Player": second[1]})[0], 200)
        self.assertEqual(sorted(d["owner"] for d in self.store.documents.values()), [first[1]])
        self.assertEqual(self.state(second[0])["pokemon"], [])
        self.assertEqual(self.partner(second[0])[1]["pokemon"][0]["nickname"], "Sprout")

    def test_bad_tokens_are_refused(self):
        cookie, _ = self.player(1)
        token = self.helper_for(cookie)
        for header in ("Bearer nonsense", f"Basic {token}", "Bearer ", "nonsense"):
            self.assertEqual(self.request("/api/snapshot", b"{}", {"Authorization": header, "X-Content-Id": "x", "X-Snapshot-Age": "1"})[0], 401, header)
        self.assertEqual(self.request("/api/position", b'{"map": 1, "x": 1, "z": 1}', {"Authorization": "Bearer nonsense"})[0], 401)
        self.assertEqual(self.request("/api/helper/me", headers={"Authorization": "Bearer nonsense"})[0], 401)
        self.assertEqual(self.request("/api/helper/me")[0], 401)
        # A bad token is not turned into the page's cookie path: the cookie is not tried.
        self.assertEqual(self.request("/api/snapshot", b"{}", self.headers(*self.pair_cookie_player(cookie), Authorization="Bearer nonsense"))[0], 401)

    def pair_cookie_player(self, cookie):
        return cookie, self.me(cookie)["player"]

    def test_a_removed_helper_is_refused_at_once(self):
        cookie, _ = self.player(1)
        token = self.helper_for(cookie)
        self.assertEqual(self.helper_sends(token)[0], 200)
        (device,) = json.loads(self.request("/api/helper/devices", headers={"Cookie": cookie})[1])["devices"]
        self.assertEqual(device["name"], "My PC")
        self.assertNotIn("token", device)
        self.assertEqual(self.post("/api/helper/revoke", cookie, id=device["id"])[0], 200)
        self.assertEqual(self.helper_sends(token)[0], 401)
        self.assertEqual(json.loads(self.request("/api/helper/devices", headers={"Cookie": cookie})[1])["devices"], [])
        # Removing needs the page's own header, as everything that changes things does.
        self.assertEqual(self.request("/api/helper/revoke", b'{"id": "x"}', {"Cookie": cookie})[0], 403)

    def test_leaving_the_run_ends_the_helper(self):
        first, second = self.pair()
        token = self.helper_for(second[0])
        self.assertEqual(self.helper_sends(token)[0], 200)
        self.assertEqual(self.post("/api/runs/leave", second[0])[0], 200)
        self.assertEqual(self.helper_sends(token)[0], 401)

    def test_a_code_needs_a_signed_in_player_in_a_run_and_the_pages_header(self):
        self.assertEqual(self.request("/api/helper/code", b"{}", {"X-Soul-Link": "1"})[0], 401)
        cookie = self.sign_in(1)
        self.assertEqual(self.ask_for_code(cookie, 409)["detail"], "Create or join a run first.")
        self.assertEqual(self.post("/api/runs", cookie, name="Run")[0], 200)
        self.assertEqual(self.request("/api/helper/code", b"{}", {"Cookie": cookie})[0], 403)
        self.assertEqual(len(self.ask_for_code(cookie)["code"]), PAIRING_LENGTH)

    def test_the_helper_download_is_only_offered_when_it_is_published(self):
        status, body, _ = self.request("/api/helper/download")
        self.assertEqual((status, json.loads(body)), (200, {"available": False}))
        self.assertEqual(self.request("/download/SoulLinkHelperSetup.exe")[0], 404)
        self.url = self.serve(helper_download=HelperDownload("https://example.test/SoulLinkHelperSetup.exe", "0.1.0", "ab" * 32))
        status, body, _ = self.request("/api/helper/download")
        self.assertEqual(json.loads(body), {"available": True, "link": "/download/SoulLinkHelperSetup.exe", "version": "0.1.0", "sha256": "ab" * 32})
        status, _, headers = self.request("/download/SoulLinkHelperSetup.exe")
        self.assertEqual((status, headers["Location"]), (302, "https://example.test/SoulLinkHelperSetup.exe"))

    def test_the_hash_is_read_from_the_small_file_beside_the_download(self):
        asked = []

        def fetch(url):
            asked.append(url)
            return f"{'CD' * 32} *SoulLinkHelperSetup.exe\n"
        self.url = self.serve(helper_download=HelperDownload("https://example.test/dl/SoulLinkHelperSetup.exe", "0.1.0"), helper_fetch=fetch)
        for _ in range(3):
            self.assertEqual(json.loads(self.request("/api/helper/download")[1])["sha256"], "cd" * 32)
        self.assertEqual(asked, ["https://example.test/dl/SoulLinkHelperSetup.exe.sha256"])  # once, then remembered
        # The exe itself is never fetched, and one the owner typed in is not looked up at all.
        self.url = self.serve(helper_download=HelperDownload("https://example.test/h.exe", "", "ab" * 32), helper_fetch=fetch)
        self.assertEqual(json.loads(self.request("/api/helper/download")[1])["sha256"], "ab" * 32)
        self.assertEqual(len(asked), 1)

    def test_a_player_in_several_runs_pairs_the_one_they_name(self):
        cookie = self.sign_in(1)
        ids = []
        for name in ("One", "Two"):
            self.post("/api/runs", cookie, name=name)
            ids.append(self.me(cookie)["run"]["id"])
        # Without saying which, it is refused, as everything that changes a run is.
        self.assertEqual(self.post("/api/helper/code", cookie)[0], 400)
        status, body, _ = self.request(f"/api/helper/code?run={ids[0]}", b"{}", {"X-Soul-Link": "1", "Cookie": cookie})
        self.assertEqual(status, 200)
        token = json.loads(self.pair_helper(json.loads(body)["code"])[1])["token"]
        self.assertEqual(json.loads(self.request("/api/helper/me", headers={"Authorization": f"Bearer {token}"})[1])["run"], "One")

    def test_a_wrong_code_is_refused_and_guessing_is_slowed(self):
        cookie, _ = self.player(1)
        code = self.ask_for_code(cookie)["code"]
        wrong = "AAAAAA" if code != "AAAAAA" else "BBBBBB"
        statuses = [self.pair_helper(wrong)[0] for _ in range(PAIR_ATTEMPTS + 1)]
        self.assertEqual(statuses, [404] * PAIR_ATTEMPTS + [429])
        # Even the right code is held back for a minute from the same place.
        self.assertEqual(self.pair_helper(code)[0], 429)

    def test_a_page_is_ignored_while_a_helper_is_reading_the_game(self):
        cookie, key = self.player(1)
        token = self.helper_for(cookie)
        self.assertEqual(self.helper_sends(token)[0], 200)
        # The browser still has the old folder script open: it is told it is not needed, and changes nothing.
        other = make_snapshot([sample(pid=0x2222, nickname="Other", party=(7, 30, 30))], {})
        status, body, _ = self.send((cookie, key), other)
        self.assertEqual((status, json.loads(body)), (200, {"accepted": True, "helper": True}))
        self.assertEqual(json.loads(self.request("/api/heartbeat", b"", self.headers(cookie, key))[1]), {"resend": False, "helper": True})
        self.assertEqual([p["nickname"] for p in self.state(cookie)["pokemon"]], ["Sprout"])

    def test_the_helper_reads_a_made_up_game_and_the_site_shows_it(self):
        """The whole way, with only the emulator made up: pair with a code, read the memory, upload with the token, and see it from the other player."""
        from helper_fakes import FakeEmulator, put_position, put_save
        from tools.helper import uplink as helper_uplink
        from tools.helper.app import Helper
        from tools.helper.reader import Reader

        first, second = self.pair()
        with self.assertRaises(helper_uplink.UplinkError) as refused:
            helper_uplink.pair(self.url, "ZZZZZZ", "My PC")
        self.assertEqual(refused.exception.status, 404)
        code = self.ask_for_code(first[0])["code"]
        paired = helper_uplink.pair(self.url, code[:3].lower() + " " + code[3:], "My PC")
        up = helper_uplink.Uplink(self.url, paired["token"])
        self.assertEqual(up.me()["partner"], "Player 2")

        emulator = FakeEmulator()
        put_save(emulator, make_snapshot([sample(party=(5, 20, 20))], {(1, 1): sample(pid=0x2222, nickname="Boxed")}, trainer_name="Dawn"))
        put_position(emulator, 45, 300, 736, 1)
        now = [100.0]
        clock = lambda: now[0]
        positions = helper_uplink.PositionSender(up, clock=clock)
        helper = Helper(Reader(emulator, clock=clock, sleep=lambda _s: None), helper_uplink.Sync(up, clock=clock), positions, clock=clock)
        for _ in range(8):
            helper.step()
            now[0] += 0.25
        positions.flush()
        self.assertEqual(helper.status(), "Reading Dawn's game.")

        state = self.state(first[0])
        self.assertEqual((state["status"], state["via"]), ("ok", "helper"))
        self.assertEqual(sorted(p["nickname"] for p in state["pokemon"]), ["Boxed", "Sprout"])
        # The other player sees it all, and where the helper's player is standing.
        self.assertEqual(sorted(p["nickname"] for p in self.partner(second[0])[1]["pokemon"]), ["Boxed", "Sprout"])
        located = json.loads(self.request("/api/partner/position", headers={"Cookie": second[0]})[1])
        self.assertEqual(located["location"], {"map": 45, "x": 300, "z": 736, "facing": 1})
        # Moving in the game moves the marker; the old folder script's page, still open, changes nothing.
        put_position(emulator, 45, 301, 736, 3)
        for _ in range(4):
            helper.step()
            now[0] += 0.25
        positions.flush()
        located = json.loads(self.request("/api/partner/position", headers={"Cookie": second[0]})[1])
        self.assertEqual((located["location"]["x"], located["location"]["facing"]), (301, 3))
        self.assertEqual(json.loads(self.send(first)[1]), {"accepted": True, "helper": True})
        # Removed in Settings: the helper is told at once.
        (device,) = json.loads(self.request("/api/helper/devices", headers={"Cookie": first[0]})[1])["devices"]
        self.post("/api/helper/revoke", first[0], id=device["id"])
        with self.assertRaises(helper_uplink.Unpaired):
            up.me()

    def keep_game_save(self, cookie, rom, raw, method="PUT", page=True, **headers):
        """Sends a game's save the way the page does: gzipped, with who and what it is. Returns (status, body, headers)."""
        details = {"X-Modified": str(int(time.time() * 1000)), "X-Code": "CPUE", "X-Title": "POKEMON PL", "X-Browser": "browser-one", **headers}
        if page:
            details["X-Soul-Link"] = "1"
        if cookie:
            details["Cookie"] = cookie
        data = raw if isinstance(raw, bytes) and headers.pop("as_is", False) else (gzip.compress(raw) if method == "PUT" else None)
        request = urllib.request.Request(f"{self.url}/api/game-saves/{rom}", data=data, headers=details, method=method)
        try:
            with urllib.request.build_opener(NoRedirects).open(request, timeout=5) as response:
                return response.status, response.read(), response.headers
        except urllib.error.HTTPError as error:
            return error.code, error.read(), error.headers
        except (ConnectionError, urllib.error.URLError):
            return None, b"", {}

    def test_a_player_keeps_a_copy_of_a_games_save_for_another_computer(self):
        mine, theirs = self.sign_in(1), self.sign_in(2)
        rom = "a" * 40
        save = bytes(range(256)) * 2050
        # Only for the signed-in player, and only from the app's own page.
        self.assertEqual(self.keep_game_save(None, rom, save)[0], 401)
        self.assertEqual(self.keep_game_save(mine, rom, save, page=False)[0], 403)
        self.assertEqual(self.keep_game_save(None, rom, None, method="GET")[0], 401)
        self.assertEqual(self.keep_game_save(mine, rom, None, method="GET")[0], 404)

        self.assertEqual(self.keep_game_save(mine, rom, save)[0], 200)
        status, body, headers = self.keep_game_save(mine, rom, None, method="GET")
        self.assertEqual(status, 200)
        # Sent as kept, gzipped; a browser undoes that by itself.
        self.assertEqual(headers["Content-Encoding"], "gzip")
        self.assertEqual(gzip.decompress(body), save)
        self.assertEqual(headers["X-Browser"], "browser-one")
        self.assertGreater(int(headers["X-Modified"]), 0)
        # Another player's account has no such save.
        self.assertEqual(self.keep_game_save(theirs, rom, None, method="GET")[0], 404)

        # A newer one replaces it, and says which browser sent it.
        newer = bytes(reversed(save))
        self.assertEqual(self.keep_game_save(mine, rom, newer, **{"X-Browser": "browser-two"})[0], 200)
        status, body, headers = self.keep_game_save(mine, rom, None, method="GET")
        self.assertEqual((gzip.decompress(body), headers["X-Browser"]), (newer, "browser-two"))

        # Removed.
        self.assertEqual(self.keep_game_save(mine, rom, None, method="DELETE")[0], 200)
        self.assertEqual(self.keep_game_save(mine, rom, None, method="GET")[0], 404)

    def test_a_game_save_that_is_not_one_is_refused(self):
        cookie = self.sign_in(1)
        rom = "b" * 40
        save = bytes(range(256)) * 2050
        self.assertEqual(self.keep_game_save(cookie, "not-a-game", save)[0], 400)
        self.assertEqual(self.keep_game_save(cookie, rom, b"not gzip at all" * 100, as_is=True)[0], 400)
        self.assertEqual(self.keep_game_save(cookie, rom, b"tiny")[0], 400)
        # Small packed, huge unpacked: refused before it is unpacked.
        self.assertEqual(self.keep_game_save(cookie, rom, bytes(1024 * 1024 + 1))[0], 413)
        self.assertIn(self.keep_game_save(cookie, rom, os.urandom(140 * 1024))[0], (413, None))
        for bad in ({"X-Code": "cpue"}, {"X-Code": "CPUEX"}, {"X-Modified": "yesterday"}, {"X-Modified": "0"}, {"X-Browser": ""}, {"X-Title": "x" * 41}):
            self.assertEqual(self.keep_game_save(cookie, rom, save, **bad)[0], 400, bad)
        self.assertEqual(self.keep_game_save(cookie, rom, None, method="GET")[0], 404)

    def test_an_account_keeps_the_saves_of_twenty_games_and_no_more(self):
        cookie = self.sign_in(1)
        save = bytes(range(256)) * 2050
        for number in range(20):
            self.assertEqual(self.keep_game_save(cookie, f"{number:040x}", save)[0], 200)
        self.assertEqual(self.keep_game_save(cookie, "f" * 40, save)[0], 409)
        # A game it already has can still be saved over, and room can be made.
        self.assertEqual(self.keep_game_save(cookie, f"{3:040x}", save)[0], 200)
        self.assertEqual(self.keep_game_save(cookie, f"{3:040x}", None, method="DELETE")[0], 200)
        self.assertEqual(self.keep_game_save(cookie, "f" * 40, save)[0], 200)

    def test_a_player_can_take_a_copy_of_their_data_and_delete_all_of_it(self):
        first, second = self.two_players()
        run_id = first[1].split("/")[0]
        self.assertEqual(self.send(first)[0], 200)
        self.assertEqual(self.send(second)[0], 200)
        self.assertEqual(self.keep_game_save(first[0], "a" * 40, bytes(range(256)) * 2050)[0], 200)
        self.assertEqual(self.keep_game_save(second[0], "b" * 40, bytes(range(256)) * 2050)[0], 200)
        self.store.add_link({"_id": "pair-1", "run_id": run_id, "refs": [f"{first[1]}|mon-a", f"{second[1]}|mon-b"], "created_at": datetime.now(timezone.utc)})
        first_name, second_name = self.me(first[0])["user"]["name"], self.me(second[0])["user"]["name"]
        invite = self.me(first[0])["run"]["invite"]

        # A copy: signed in only, from the page or not; nothing of the partner's own.
        self.assertEqual(self.request("/api/account/export")[0], 401)
        status, body, headers = self.request("/api/account/export", headers={"Cookie": first[0]})
        self.assertEqual(status, 200)
        self.assertIn("attachment", headers["Content-Disposition"])
        mine = json.loads(body)
        self.assertEqual((mine["account"]["name"], len(mine["runs"]), mine["runs"][0]["players"]), (first_name, 1, 2))
        self.assertTrue(mine["runs"][0]["yourGameAsLastReported"]["pokemon"])
        self.assertEqual([one["yourPokemon"] for one in mine["runs"][0]["yourLinks"]], ["mon-a"])
        self.assertEqual([one["rom"] for one in mine["gameSaves"]], ["a" * 40])
        text = body.decode("utf-8")
        for theirs in (second_name, second[1], "mon-b", "b" * 40):
            self.assertNotIn(theirs, text)

        # Deleting: only from the page, only when sure, only when signed in.
        self.assertEqual(self.request("/api/account/delete", json.dumps({"confirm": True}).encode(), {"Cookie": first[0]})[0], 403)
        self.assertEqual(self.post("/api/account/delete", first[0])[0], 400)
        self.assertEqual(self.post("/api/account/delete", first[0], confirm="yes")[0], 400)
        self.assertEqual(self.post("/api/account/delete", "", confirm=True)[0], 401)
        self.assertEqual(self.post("/api/account/delete", first[0], confirm=True)[0], 200)

        # Everything about them is gone, and they are signed out everywhere.
        self.assertEqual(self.me(first[0]), {"user": None})
        self.assertNotIn("discord:1", self.store.users)
        self.assertEqual([one for one in self.store.game_save_documents.values() if one["rom"] == "a" * 40], [])
        self.assertEqual([one for one in self.store.documents.values() if one["owner"] == first[1]], [])
        self.assertEqual(self.store.links(run_id), [])
        self.assertEqual(self.request("/api/state", headers={"Cookie": first[0]})[0], 401)

        # The partner's run carries on without them, with the partner's own things as they were, and the old invite no longer works.
        again = self.me(second[0])
        self.assertEqual((len(again["run"]["players"]), again["run"]["players"][0]["name"]), (1, second_name))
        self.assertNotEqual(again["run"]["invite"], invite)
        self.assertTrue(any(one["owner"] == second[1] for one in self.store.documents.values()))
        self.assertEqual([one["rom"] for one in self.store.game_saves_for("discord:2")], ["b" * 40])
        self.assertEqual(self.request("/api/state", headers={"Cookie": second[0]})[0], 200)

    def test_a_run_only_the_deleted_player_was_in_goes_with_them(self):
        alone = self.player(3)
        self.assertEqual(self.send(alone)[0], 200)
        run_id = alone[1].split("/")[0]
        self.assertIn(run_id, self.store.runs)
        self.assertEqual(self.post("/api/account/delete", alone[0], confirm=True)[0], 200)
        self.assertNotIn(run_id, self.store.runs)
        self.assertEqual([one for one in self.store.documents.values() if one["owner"].startswith(run_id)], [])

    def test_the_pages_about_the_site_are_there_for_anyone_and_say_who_to_write_to(self):
        for path in ("/about", "/privacy", "/terms", "/credits"):
            status, body, headers = self.request(path)
            self.assertEqual(status, 200, path)
            self.assertIn("text/html", headers["Content-Type"])
            self.assertIn(b"<title>test</title>", body)
        self.assertEqual(json.loads(self.request("/api/site")[1]), {"contact": None, "source": None, "version": None})
        url = self.serve(site={"contact": "write@example.org", "source": "https://example.org/code", "version": "abc123"})
        listening = urllib.request.urlopen(url + "/api/site", timeout=5)
        self.assertEqual(json.loads(listening.read()), {"contact": "write@example.org", "source": "https://example.org/code", "version": "abc123"})

    def test_only_the_sprite_keeper_may_fetch_from_the_sprite_site(self):
        status, _, page = self.request("/")
        status_worker, _, worker = self.request("/sw.js")
        self.assertEqual((status, status_worker), (200, 200))
        # The page may show pictures from the sprite site but not fetch from it; the worker file, whose rules are its own, may.
        self.assertNotIn("connect-src", page["Content-Security-Policy"])
        self.assertIn("connect-src 'self' https://raw.githubusercontent.com", worker["Content-Security-Policy"])
        # It is looked at afresh each time, so an update reaches everyone.
        self.assertEqual(worker["Cache-Control"], "no-store")

    def test_a_players_pokemon_are_described_with_their_runs_game_from_its_pack(self):
        extras = FakeCollection()
        extras.database = FakeDatabase()
        extras.database["map_packs"].documents.append(
            {"_id": "platinum:a", "game": "platinum", "published": 1, "pack": {"game": "platinum", "dex": HACK_DEX}})
        self.store = FlakyStore()
        self.store.extras = extras
        self.url = self.serve()
        who = self.player()
        self.assertEqual(self.send(who)[0], 200)
        # Turtwig is Grass in the baseline; this game's own data (its pack's dex) says Grass and Dark.
        self.assertEqual(self.state(who[0])["pokemon"][0]["types"], ["Grass", "Dark"])

    def test_without_a_pack_the_baseline_describes_them(self):
        extras = FakeCollection()
        extras.database = FakeDatabase()
        self.store = FlakyStore()
        self.store.extras = extras
        self.url = self.serve()
        who = self.player()
        self.assertEqual(self.send(who)[0], 200)
        self.assertEqual(self.state(who[0])["pokemon"][0]["types"], ["Grass"])

    def test_the_map_is_kept_by_the_browser_but_asked_about_before_it_is_used(self):
        extras = FakeCollection()
        extras.database = FakeDatabase()
        packs = extras.database["map_packs"]
        packs.documents.append({"_id": "platinum:a", "game": "platinum", "published": 1,
                                "pack": {"game": "platinum", "areas": [{"id": 1, "at": [3, 4]}], "trainers": [1, 2]}})
        self.store = FlakyStore()
        self.store.extras = extras
        self.url = self.serve()

        status, body, headers = self.request("/api/map?game=platinum")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["trainers"], [1, 2])
        # Kept, but never used without asking: not "no-store" like the rest of the API.
        self.assertEqual(headers["Cache-Control"], "no-cache")
        tag = headers["ETag"]
        self.assertTrue(tag.startswith('W/"'))

        # Asked again with the tag: unchanged, and nothing is sent.
        status, body, headers = self.request("/api/map?game=platinum", headers={"If-None-Match": tag})
        self.assertEqual((status, body), (304, b""))
        self.assertEqual((headers["Cache-Control"], headers["ETag"]), ("no-cache", tag))

        # Changed in place with the same id and published time, as update_trainers.py does: a new tag and the new map.
        packs.documents[0]["pack"]["trainers"] = [1, 2, 3]
        status, body, headers = self.request("/api/map?game=platinum", headers={"If-None-Match": tag})
        self.assertEqual(status, 200)
        self.assertNotEqual(headers["ETag"], tag)
        self.assertEqual(json.loads(body)["trainers"], [1, 2, 3])

        # A marker the editor moved changes it too.
        tag = headers["ETag"]
        extras.database["map_markers"].documents.append({"_id": "platinum:a", "positions": {"1": [9, 9]}})
        status, body, headers = self.request("/api/map?game=platinum", headers={"If-None-Match": tag})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["areas"][0]["at"], [9, 9])

        # A game with no map is a plain refusal, never kept.
        status, _, headers = self.request("/api/map?game=nothing")
        self.assertEqual((status, headers["Cache-Control"]), (404, "no-store"))


class ServingTests(unittest.TestCase):
    def settings(self, **values):
        return lambda name: values.get(name, "")

    def test_local_use_stays_on_this_computer(self):
        # A PUBLIC_URL or PORT left in .env must not affect a local run.
        read = self.settings(PUBLIC_URL="https://example.test", PORT="10000")
        self.assertEqual(serving(False, 8777, read),
                         Serving("127.0.0.1", 8777, "http://127.0.0.1:8777"))

    def test_hosted(self):
        read = self.settings(PUBLIC_URL="https://Example.test/", PORT="4321")
        self.assertEqual(serving(True, read=read),
                         Serving("0.0.0.0", 4321, "https://example.test"))

    def test_hosted_needs_an_address_and_a_real_port(self):
        for values in ({}, {"PUBLIC_URL": "https://example.test", "PORT": "x"}):
            with self.assertRaises(ConfigError, msg=values):
                serving(True, read=self.settings(**values))

    def test_other_names_of_the_site_are_read_from_alias_hosts(self):
        read = self.settings(PUBLIC_URL="https://new.example.test", PORT="4321", ALIAS_HOSTS=" Old.Example.test, www.old.example.test,new.example.test,old.example.test,")
        self.assertEqual(serving(True, read=read).aliases, ("old.example.test", "www.old.example.test"))
        self.assertEqual(serving(True, read=self.settings(PUBLIC_URL="https://new.example.test")).aliases, ())
        # Only host names: no address, no port, no path.
        for bad in ("https://old.example.test", "old.example.test:443", "old.example.test/x", "localhost", "old example.test", "-old.example.test"):
            with self.assertRaises(ConfigError, msg=bad):
                serving(True, read=self.settings(PUBLIC_URL="https://new.example.test", ALIAS_HOSTS=bad))
        # A local run never sends anyone anywhere.
        self.assertEqual(serving(False, 8777, self.settings(ALIAS_HOSTS="old.example.test")).aliases, ())

    def test_the_public_address_must_be_a_plain_https_site(self):
        for text in ("", "example.test", "http://example.test",
                     "https://example.test/app", "https://a:b@example.test",
                     "https://example.test:8000", "https://example.test:x",
                     "https://example.test?x=1"):
            with self.assertRaises(ConfigError, msg=text):
                public_address(text)
        self.assertEqual(public_address("https://example.test:443"),
                         "https://example.test")


class HostedSettingsTests(unittest.TestCase):
    def test_an_https_site_uses_secure_cookies(self):
        app = create_app(Accounts(MemoryStore()), Trackers(MemoryStore()), FakeDiscord(),
                         "https://example.test", ROOT / "tests")
        sent = []
        scope = {"type": "http", "method": "GET", "path": "/auth/discord/login",
                 "raw_path": b"/auth/discord/login", "query_string": b"", "scheme": "https",
                 "headers": [(b"host", b"example.test")], "root_path": "",
                 "http_version": "1.1", "client": ("127.0.0.1", 1),
                 "server": ("example.test", 443)}

        async def receive():
            return {"type": "http.request", "body": b""}

        async def send(message):
            sent.append(message)

        asyncio.run(app(scope, receive, send))
        headers = dict(sent[0]["headers"])
        self.assertIn("secure", headers[b"set-cookie"].decode().lower())
        self.assertIn(b"max-age", headers[b"strict-transport-security"])


class HelperDownloadSettingTests(unittest.TestCase):
    def read(self, **values):
        return lambda name: values.get(name, "")

    def test_nothing_set_means_the_helper_is_not_published(self):
        self.assertIsNone(helper_download(self.read()))

    def test_the_address_version_and_hash_are_read_and_checked(self):
        found = helper_download(self.read(HELPER_URL=" https://example.test/h.exe ", HELPER_VERSION="0.2.0", HELPER_SHA256="AB" * 32))
        self.assertEqual(found, HelperDownload("https://example.test/h.exe", "0.2.0", "ab" * 32))
        self.assertEqual(helper_download(self.read(HELPER_URL="https://example.test/h.exe")).sha256, "")
        for bad in (dict(HELPER_URL="http://example.test/h.exe"), dict(HELPER_URL="example.test/h.exe"),
                    dict(HELPER_URL="https://example.test/h.exe", HELPER_SHA256="nothex")):
            with self.assertRaises(ConfigError):
                helper_download(self.read(**bad))


class HelperHashTests(unittest.TestCase):
    """The helper's hash, read from the small file beside the release (tracker/helper_hash.py)."""

    def test_the_small_file_is_the_download_address_with_sha256_on_the_end(self):
        self.assertEqual(hash_file_url("https://github.com/o/r/releases/download/v1/SoulLinkHelperSetup.exe"),
                         "https://github.com/o/r/releases/download/v1/SoulLinkHelperSetup.exe.sha256")
        self.assertEqual(hash_file_url("https://example.test/h.exe?raw=1#x"), "https://example.test/h.exe.sha256")

    def test_a_hash_is_found_in_what_sha256sum_or_a_bare_file_holds(self):
        digest = hashlib.sha256(b"x").hexdigest()
        self.assertEqual(parse_hash(f"{digest.upper()} *SoulLinkHelperSetup.exe\n"), digest)
        self.assertEqual(parse_hash(f"\n{digest}\r\n"), digest)
        for text in ("", "Not Found", "ab" * 31, "ab" * 33, "zz" * 32):
            self.assertEqual(parse_hash(text), "", text)

    def test_it_asks_once_then_again_after_a_while_and_keeps_what_it_knew_when_it_cannot(self):
        now, replies, asked = [0.0], ["aa" * 32, None, "bb" * 32], []

        def fetch(url):
            asked.append(url)
            return replies.pop(0)
        found = HelperHash(HelperDownload("https://example.test/h.exe"), fetch, lambda: now[0])
        self.assertEqual((found.get(), found.get(), len(asked)), ("aa" * 32, "aa" * 32, 1))
        now[0] += FOUND_SECONDS
        self.assertEqual((found.get(), len(asked)), ("aa" * 32, 2))  # asked again, could not read it: the old one stays
        self.assertEqual((found.get(), len(asked)), ("aa" * 32, 2))  # and it waits before trying again
        now[0] += MISSED_SECONDS
        self.assertEqual((found.get(), len(asked)), ("bb" * 32, 3))

    def test_a_file_with_no_hash_in_it_shows_none_and_a_typed_hash_wins(self):
        self.assertEqual(HelperHash(HelperDownload("https://example.test/h.exe"), lambda url: "Not Found").get(), "")
        self.assertEqual(HelperHash(HelperDownload("https://example.test/h.exe"), lambda url: None).get(), "")
        self.assertEqual(HelperHash(HelperDownload("https://example.test/h.exe", "", "ab" * 32), lambda url: "cd" * 32).get(), "ab" * 32)
        self.assertEqual(HelperHash(None).get(), "")

    def test_the_real_fetch_reads_a_small_file_and_will_not_follow_a_redirect_away_from_https(self):
        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path == "/moved":
                    self.send_response(302)
                    self.send_header("Location", f"http://127.0.0.1:{self.server.server_port}/h.sha256")
                    self.end_headers()
                elif self.path == "/h.sha256":
                    self.send_response(200)
                    self.send_header("Content-Length", "64")
                    self.end_headers()
                    self.wfile.write(b"ab" * 32)
                else:
                    self.send_error(404)

            def log_message(self, *args):
                pass

        server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        base = f"http://127.0.0.1:{server.server_port}"
        self.assertEqual(fetch_text(base + "/h.sha256"), "ab" * 32)
        self.assertIsNone(fetch_text(base + "/moved"))
        self.assertIsNone(fetch_text(base + "/gone"))


class DiscordTests(unittest.TestCase):
    def test_only_the_identify_scope_is_requested(self):
        url = DiscordSignIn("123", "top-secret").authorize_url("http://x/callback", "abc")
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
        self.assertEqual(query["scope"], ["identify"])
        self.assertEqual(query["state"], ["abc"])
        self.assertNotIn("top-secret", url)

    def test_returning_players_skip_the_approval_screen_unless_switching(self):
        sign_in = DiscordSignIn("123", "top-secret")
        prompt = lambda url: urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)["prompt"]
        self.assertEqual(prompt(sign_in.authorize_url("http://x/callback", "abc")), ["none"])
        self.assertEqual(prompt(sign_in.authorize_url("http://x/callback", "abc", "consent")), ["consent"])


class ConfigTests(unittest.TestCase):
    def test_env_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / ".env"
            path.write_text('# note\nMONGODB_URI="mongodb://x/?a=b"\n\nOTHER = 1\n',
                            encoding="utf-8")
            self.assertEqual(read_env_file(path),
                             {"MONGODB_URI": "mongodb://x/?a=b", "OTHER": "1"})
            self.assertEqual(read_env_file(Path(folder) / "none"), {})


class LocationTests(unittest.TestCase):
    """Where the player is: the game's Location struct, as a real save held it (map 344 is Route 203)."""

    def test_a_real_saved_location(self):
        raw = struct.pack("<5i", 344, -1, 240, 750, 3)
        self.assertEqual(platinum.decode_location(raw), {"map": 344, "x": 240, "z": 750, "facing": 3})

    def test_bytes_that_are_not_a_location_are_ignored(self):
        self.assertIsNone(platinum.decode_location(bytes(20 * [0xFF])))
        self.assertIsNone(platinum.decode_location(struct.pack("<5i", 5000, -1, 1, 1, 0)))

    def test_the_location_is_kept_in_memory_and_never_stored(self):
        store = MemoryStore()
        now = [1000.0]
        service = TrackerService(store, "local", clock=lambda: now[0])
        snapshot = json.loads(make_snapshot([], {}))
        snapshot["location"] = struct.pack("<5i", 344, -1, 240, 750, 3).hex()
        service.upload(json.dumps(snapshot), "one", 1.0)
        self.assertEqual(service.location()["map"], 344)
        saved = store.latest("local")
        self.assertTrue(saved is None or "location" not in saved)
        # A closed game leaves no marker behind.
        now[0] += 60
        self.assertIsNone(service.location())

    def test_a_live_position_wins_while_fresh_then_the_snapshot_again(self):
        now = [1000.0]
        service = TrackerService(MemoryStore(), "local", clock=lambda: now[0])
        snapshot = json.loads(make_snapshot([], {}))
        snapshot["location"] = struct.pack("<5i", 344, -1, 240, 750, 3).hex()
        service.upload(json.dumps(snapshot), "one", 1.0)
        service.set_position({"map": 45, "x": 300, "z": 736, "facing": 1})
        self.assertEqual(service.location()["x"], 300)
        now[0] += 11  # the game is still being read, but the live position has gone quiet
        self.assertEqual(service.location()["x"], 240)

    def test_the_trail_keeps_the_steps_in_order_and_forgets_the_old_ones(self):
        trail = PositionTrail()
        at = lambda x: {"map": 1, "x": x, "z": 0, "facing": 0}
        for time_, x in ((10.0, 1), (10.5, 3), (11.0, 5)):
            trail.add(at(x), time_)
        self.assertEqual([(step["x"], age) for step, age in trail.recent(11.2)], [(1, 1.2), (3, 0.7), (5, 0.2)])
        # The same position again is not a step, but it shows the game is still being played.
        trail.add(at(5), 14.0)
        self.assertEqual(trail.heard, 14.0)
        self.assertEqual([step["x"] for step, _ in trail.recent(14.1)], [3, 5])
        # Steps from long ago go, the newest never does.
        self.assertEqual([step["x"] for step, _ in trail.recent(60.0)], [5])
        # One said to be written before the last is put just after it, so they never run backwards.
        trail.add(at(7), 10.0)
        times = [age for _, age in trail.recent(11.5)]
        self.assertEqual(times, sorted(times, reverse=True))
        self.assertEqual(trail.latest["x"], 7)
        # Only so many are kept.
        for number in range(50):
            trail.add(at(100 + number), 20.0 + number * 0.01)
        self.assertLessEqual(len(trail.recent(20.6)), PositionTrail.LENGTH)
        self.assertEqual(PositionTrail().recent(5.0), [])

    def test_a_live_position_says_how_old_it_is_and_the_snapshots_does_not(self):
        # The page plays a partner's steps back at the times they were taken, so the server says how long ago the reader sent the position it holds.
        now = [1000.0]
        service = TrackerService(MemoryStore(), "local", clock=lambda: now[0])
        snapshot = json.loads(make_snapshot([], {}))
        snapshot["location"] = struct.pack("<5i", 344, -1, 240, 750, 3).hex()
        service.upload(json.dumps(snapshot), "one", 1.0)
        self.assertEqual(service.locate(), ({"map": 344, "x": 240, "z": 750, "facing": 3}, None))
        service.set_position({"map": 45, "x": 300, "z": 736, "facing": 1})
        now[0] += 0.25
        location, age = service.locate()
        self.assertEqual(location["x"], 300)
        self.assertAlmostEqual(age, 0.25)
        now[0] += 11
        self.assertEqual(service.locate()[1], None)

    def test_picked_up_items_are_read_from_the_games_flags(self):
        snapshot = json.loads(make_snapshot([], {}, defeated=(0,)))
        flags = bytearray(bytes.fromhex(snapshot["trainer_flags"]))
        for number in (730, 1013, 1014, 1339, 1500, 729, 5):  # a hidden item's flags and two item balls', a trainer flag, and two before the range
            flags[number // 8] |= 1 << number % 8
        snapshot["trainer_flags"] = flags.hex()
        self.assertEqual(platinum.parse_snapshot(json.dumps(snapshot)).item_flags, [730, 1013, 1014, 1339])

    def test_a_snapshot_with_a_location_carries_it(self):
        snapshot = json.loads(make_snapshot([], {}))
        snapshot["location"] = struct.pack("<5i", 344, -1, 240, 750, 3).hex()
        self.assertEqual(platinum.parse_snapshot(json.dumps(snapshot)).location["map"], 344)


if __name__ == "__main__":
    unittest.main()
