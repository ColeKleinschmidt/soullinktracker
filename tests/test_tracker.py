"""Run with: .venv/Scripts/python -m unittest discover -s tests

These use made-up data. They check the tracker's logic, not that the memory
addresses match a real game.
"""

import asyncio
import gzip
import hashlib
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
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from fake_snapshot import encode_string, make_pokemon, make_snapshot  # noqa: E402

import uvicorn  # noqa: E402

from tracker import pk4, platinum  # noqa: E402
from tracker.accounts import (  # noqa: E402
    CACHE_SECONDS, INVITE_LENGTH, JOIN_ATTEMPTS, MAX_RUNS, SESSION_SECONDS, AccountError, Accounts, clean_invite)
from tracker.config import (  # noqa: E402
    ConfigError, Serving, public_address, read_env_file, serving)
from tracker.diagnostics import log_failures  # noqa: E402
from tracker.discord import DiscordSignIn, Identity, SignInError  # noqa: E402
from tracker.game_data import GameData  # noqa: E402
from tracker.links import Links  # noqa: E402
from tracker.roster import MISSING_AFTER_SECONDS  # noqa: E402
from tracker.server import MAX_SNAPSHOT_BYTES, create_app  # noqa: E402
from tracker.service import (  # noqa: E402
    CONTACT_STALE_AFTER_SECONDS, TrackerService, Trackers)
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
        self.assertEqual(seen, {"name": "Sinnoh", "players": ["Ash"], "joined": False, "full": False, "limit": False})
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


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.store = FlakyStore()
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        self.url = f"http://127.0.0.1:{listener.getsockname()[1]}"
        # A stand-in for the built web app, so these tests don't need Node.
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        web = Path(folder.name)
        (web / "assets").mkdir()
        (web / "index.html").write_text("<!doctype html><title>test</title>", encoding="utf-8")
        (web / "assets" / "app-1a2b.js").write_text("//" + "x" * 5000, encoding="utf-8")
        app = create_app(Accounts(self.store), Trackers(self.store), FakeDiscord(),
                         self.url, web)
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

    def test_tracker_download(self):
        status, body, headers = self.request("/download/SoulLinkTracker.zip")
        self.assertEqual(status, 200)
        self.assertIn("attachment", headers["Content-Disposition"])
        with zipfile.ZipFile(BytesIO(body)) as archive:
            self.assertEqual(sorted(archive.namelist()), ["READ ME.txt", "soullink_reader.lua"])
            script = archive.read("soullink_reader.lua").decode()
        # The script must write beside itself, wherever the folder is.
        self.assertIn('script_dir .. "snapshot.json"', script)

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
