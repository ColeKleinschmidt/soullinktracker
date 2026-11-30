"""Run with: .venv/Scripts/python -m unittest discover -s tests

These use made-up data. They check the tracker's logic, not that the memory
addresses match a real game.
"""

import gzip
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
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

from fake_snapshot import make_pokemon, make_snapshot  # noqa: E402

import uvicorn  # noqa: E402

from tracker import pk4, platinum  # noqa: E402
from tracker.config import read_env_file  # noqa: E402
from tracker.diagnostics import log_failures  # noqa: E402
from tracker.game_data import GameData  # noqa: E402
from tracker.roster import MISSING_AFTER_SECONDS  # noqa: E402
from tracker.server import MAX_SNAPSHOT_BYTES, create_app  # noqa: E402
from tracker.service import CONTACT_STALE_AFTER_SECONDS, TrackerService  # noqa: E402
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
        self.service = TrackerService(self.store, clock=lambda: self.now)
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
        self.service = TrackerService(self.store, clock=lambda: self.now,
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
        restarted = TrackerService(self.store, clock=lambda: self.now)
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


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.store = FlakyStore()
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        self.url = f"http://127.0.0.1:{listener.getsockname()[1]}"
        config = uvicorn.Config(create_app(TrackerService(self.store)), log_level="critical")
        server = uvicorn.Server(config)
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
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, response.read(), response.headers
        except urllib.error.HTTPError as error:
            return error.code, error.read(), error.headers
        except (ConnectionError, urllib.error.URLError):
            # The server can hang up while an oversized upload is still arriving.
            return None, b"", {}

    def headers(self, **extra):
        return {"X-Soul-Link": "1", "X-Content-Id": "abc", "X-Snapshot-Age": "1.0", **extra}

    def send(self, text=None, **extra):
        text = text or make_snapshot([sample(party=(5, 20, 20))], {})
        return self.request("/api/snapshot", gzip.compress(text.encode()),
                            self.headers(**{"Content-Encoding": "gzip", **extra}))

    def test_upload_reaches_the_dashboard(self):
        status, body, _ = self.send()
        self.assertEqual((status, json.loads(body)), (200, {"accepted": True}))
        state = json.loads(self.request("/api/state")[1])
        self.assertEqual(state["status"], "ok")
        self.assertEqual(state["pokemon"][0]["met_location"], "Route 201")
        self.assertEqual(sorted(state["trainer"]), ["id", "name"])
        _, reply, _ = self.request("/api/heartbeat", b"", self.headers())
        self.assertEqual(json.loads(reply), {"resend": False})

    def test_serves_the_page_with_security_headers(self):
        for path in ("/", "/app.js", "/connect.js", "/sync.js", "/sync-worker.js", "/style.css"):
            status, _, headers = self.request(path)
            self.assertEqual(status, 200, path)
            self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
        self.assertEqual(self.request("/%2e%2e/service.py")[0], 404)

    def test_other_websites_cannot_upload(self):
        text = b"{}"
        without_header = self.headers()
        del without_header["X-Soul-Link"]
        self.assertEqual(self.request("/api/snapshot", text, without_header)[0], 403)
        self.assertEqual(self.send("{}", Origin="https://example.com")[0], 403)
        self.assertEqual(self.request("/api/state", headers={"Host": "example.com"})[0], 400)
        self.assertEqual(self.store.documents, {})

    def test_bad_uploads_are_refused(self):
        self.assertEqual(self.send(" " * (MAX_SNAPSHOT_BYTES * 20))[0], 413)
        self.assertIn(
            self.request("/api/snapshot", os.urandom(300_000), self.headers())[0], (413, None))
        self.assertEqual(self.store.documents, {})
        self.assertEqual(self.send("not json")[0], 400)
        self.assertEqual(self.send("{}", **{"X-Snapshot-Age": "nan"})[0], 400)
        compressed = self.headers(**{"Content-Encoding": "gzip"})
        self.assertEqual(self.request("/api/snapshot", b"junk", compressed)[0], 400)

    def test_database_failure_is_reported(self):
        self.store.failing = True
        status, body, _ = self.send()
        self.assertEqual(status, 503)
        self.assertIn("MongoDB", json.loads(body)["detail"])


class ConfigTests(unittest.TestCase):
    def test_env_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / ".env"
            path.write_text('# note\nMONGODB_URI="mongodb://x/?a=b"\n\nOTHER = 1\n',
                            encoding="utf-8")
            self.assertEqual(read_env_file(path),
                             {"MONGODB_URI": "mongodb://x/?a=b", "OTHER": "1"})
            self.assertEqual(read_env_file(Path(folder) / "none"), {})


if __name__ == "__main__":
    unittest.main()
