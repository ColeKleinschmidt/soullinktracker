"""Run with: .venv/Scripts/python -X utf8 -m unittest tests.test_helper

The helper reads the game from outside DeSmuME. These use a made-up emulator (tests/helper_fakes.py), so they check the helper's logic, and that its offsets
agree with the Lua script's; that the real emulator's memory matches is checked on a real game with `python -m tools.helper compare` (see docs/SETUP_FLOW.md).
"""

import json
import re
import struct
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools"), str(ROOT / "tests")]

from fake_snapshot import encode_string, make_snapshot  # noqa: E402
from helper_fakes import FakeEmulator, put_position, put_save  # noqa: E402

from test_tracker import sample  # noqa: E402
from tools.helper import config  # noqa: E402
from tools.helper.app import Helper  # noqa: E402
from tools.helper.reader import Reader, load_games, printable_code  # noqa: E402
from tools.helper.tray import Controller  # noqa: E402
from tools.helper.windows import resource  # noqa: E402
from tools.helper.uplink import (  # noqa: E402
    FRESH_SECONDS, HEARTBEAT_SECONDS, PositionSender, Sync, Unpaired, UplinkError, content_id, normalise)
from tracker import platinum  # noqa: E402

LOCATION = struct.pack("<5I", 45, 3, 300, 736, 1)


def a_game(**options):
    """An emulator with a Platinum save in it, and the snapshot text it was made from."""
    text = make_snapshot([sample(party=(5, 20, 20))], {(1, 1): sample(pid=0x2222, nickname="Boxed")}, defeated=(3, 5), gender=1, bag={437: 1, 428: 1, 17: 5})
    emulator = FakeEmulator(**options)
    put_save(emulator, text, rival=encode_string("Barry", 16), location=LOCATION)
    put_position(emulator, 45, 300, 736, 1)
    return emulator, text


def a_reader(emulator, **options):
    reader = Reader(emulator, **options)
    assert reader.attach(force=True)
    return reader


class ReadingTests(unittest.TestCase):
    def test_a_snapshot_has_every_key_the_lua_script_writes(self):
        emulator, text = a_game()
        reading = a_reader(emulator).snapshot()
        self.assertEqual(reading.state, "ok")
        mine, theirs = json.loads(reading.text), json.loads(text)
        self.assertEqual(list(mine), ["format", "sequence", "game_code", "state", "trainer", "party_header", "trainer_flags", "party", "rival", "location", "bag", "vars", "pc"])
        for key in ("trainer", "party_header", "trainer_flags", "party", "bag", "pc"):
            self.assertEqual(mine[key], theirs[key], key)
        self.assertEqual(bytes.fromhex(mine["rival"]).rstrip(b"\0"), encode_string("Barry", 16).rstrip(b"\0"))
        self.assertEqual(bytes.fromhex(mine["location"]), LOCATION.ljust(20, b"\0"))
        self.assertEqual((mine["format"], mine["game_code"], mine["state"]), (1, "CPUE", "ok"))

    def test_the_server_can_decode_what_it_reads(self):
        emulator, _ = a_game()
        state = platinum.parse_snapshot(a_reader(emulator).snapshot().text)
        party = [slot for slot in state.slots if slot.area == "party"]
        self.assertEqual((len(party), len(state.slots)), (1, 2))
        self.assertEqual((state.defeated, state.rival, state.gender), ([3, 5], "Barry", 1))
        self.assertEqual((state.location["map"], state.location["x"], state.location["z"]), (45, 300, 736))

    def test_the_sequence_counts_up_and_the_content_stays_the_same(self):
        reader = a_reader(a_game()[0])
        first, second = reader.snapshot(), reader.snapshot()
        self.assertEqual((json.loads(first.text)["sequence"], json.loads(second.text)["sequence"]), (1, 2))
        self.assertEqual(content_id(first.text), content_id(second.text))

    def test_the_position_is_the_scripts_line(self):
        reader = a_reader(a_game()[0])
        self.assertEqual(reader.position(), '{"map":45,"x":300,"z":736,"facing":1}')

    def test_no_position_while_the_pointers_lead_nowhere(self):
        emulator, _ = a_game()
        reader = a_reader(emulator)
        emulator.put(0x02200000 + 0x1C, struct.pack("<I", 0))  # a title screen: no field system yet
        self.assertIsNone(reader.position())
        emulator.put(0x02200000 + 0x1C, struct.pack("<I", 0xDEADBEEF))
        self.assertIsNone(reader.position())

    def test_a_game_that_is_not_supported_or_has_no_save_is_reported_as_the_script_does(self):
        emulator, _ = a_game(game_code=b"ADAE")  # Diamond
        reader = Reader(emulator, load_games() | {})
        emulator.ram[0x3FFE0C:0x3FFE10] = b"CPUE"
        self.assertTrue(reader.attach(force=True))
        emulator.ram[0x3FFE0C:0x3FFE10] = b"ADAE"
        reading = reader.snapshot()
        self.assertEqual((reading.state, json.loads(reading.text)["state"], reading.game_code), ("wrong_game", "wrong_game", "ADAE"))
        emulator.ram[0x3FFE0C:0x3FFE10] = b"CPUE"
        emulator.put(0x02200000 + 0xCFF4 + 0x98, struct.pack("<I", 0))  # the party header says no party: no save loaded
        reading = reader.snapshot()
        self.assertEqual((reading.state, json.loads(reading.text)["state"]), ("no_save", "no_save"))
        emulator.put(0x02101D2C, struct.pack("<I", 0))  # no save pointer at all
        self.assertEqual(reader.snapshot().state, "no_save")

    def test_odd_bytes_in_a_game_code_become_question_marks(self):
        self.assertEqual(printable_code(b"CP\x00\xffU"[:4]), "CP??")

    def test_a_read_that_lands_halfway_through_a_change_is_taken_again(self):
        emulator, text = a_game()
        reader = a_reader(emulator)
        party_at = 0x02200000 + 0xCFF4 + 0xA0
        seen = {"party_reads": 0}

        def hook(address, length):
            # The game changes one byte of the party between the first look and the second of the first try.
            if length == 1416:
                seen["party_reads"] += 1
                if seen["party_reads"] == 2:
                    emulator.ram[party_at - 0x02000000 + 9] ^= 0x01

        emulator.before_read = hook
        reading = reader.snapshot()
        self.assertEqual(reading.state, "ok")
        # The two looks disagreed, so it looked again, and used the new state (two looks that agree), never a mixture of old and new.
        original = bytes.fromhex(json.loads(text)["party"])
        self.assertEqual(bytes.fromhex(json.loads(reading.text)["party"]), original[:9] + bytes([original[9] ^ 1]) + original[10:])
        self.assertEqual(seen["party_reads"], 4)

    def test_a_game_that_never_holds_still_gives_no_reading(self):
        emulator, _ = a_game()
        reader = a_reader(emulator, sleep=lambda _seconds: None)
        party_at = 0x02200000 + 0xCFF4 + 0xA0 - 0x02000000

        def hook(address, length):
            if length == 1416:
                emulator.ram[party_at] = (emulator.ram[party_at] + 1) % 256

        emulator.before_read = hook
        reading = reader.snapshot()
        self.assertEqual((reading.state, reading.text), ("torn", None))

    def test_a_save_that_moves_while_it_is_read_is_not_mixed(self):
        emulator, _ = a_game()
        reader = a_reader(emulator, sleep=lambda _seconds: None)
        flipped = {"done": False}

        def hook(address, length):
            if length == 1416 and not flipped["done"]:
                flipped["done"] = True
                emulator.put(0x02101D2C, struct.pack("<I", 0x02210000))  # a different save loaded

        emulator.before_read = hook
        # The save the reading started with is gone, so this try is refused and the next one starts from the new address.
        self.assertIn(reader.snapshot().state, ("torn", "no_save"))

    def test_the_pc_is_read_again_only_now_and_then(self):
        emulator, text = a_game()
        reader = a_reader(emulator)
        pc_reads = {"n": 0}

        def hook(address, length):
            if length == platinum.PC_BYTES:
                pc_reads["n"] += 1

        emulator.before_read = hook
        for _ in range(7):
            reader.snapshot()
        # Read twice each time it is read (to be sure of it), on the 1st, 4th and 7th snapshot.
        self.assertEqual(pc_reads["n"], 6)
        # A change in the party reads it at once.
        emulator.ram[0x200000 + 0xCFF4 + 0xA0 + 0x100] ^= 1
        reader.snapshot()
        self.assertEqual(pc_reads["n"], 8)

    def test_other_copies_of_the_game_code_are_not_taken_for_the_game(self):
        emulator, _ = a_game(with_decoy=True)
        reader = Reader(emulator)
        self.assertTrue(reader.attach(force=True))
        self.assertEqual(len(reader.candidates), 1)
        self.assertEqual(reader.ram, emulator.host_base)

    def test_of_two_places_the_one_with_a_save_wins_and_a_title_screen_is_still_found(self):
        first, _ = a_game(host_base=0x1_4000_0000, with_decoy=False)
        # A second block, as a savestate copy might be: the same code, no save.
        second = FakeEmulator(host_base=0x2_0000_0000, with_decoy=False)

        class Both:
            def read(self, address, length):
                return first.read(address, length) if address < 0x1_8000_0000 else second.read(address, length)

            def find(self, needle):
                yield from second.find(needle)
                yield from first.find(needle)

        reader = Reader(Both())
        reader.attach(force=True)
        self.assertEqual(len(reader.candidates), 2)
        self.assertEqual(reader.snapshot().state, "ok")
        self.assertEqual(reader.ram, first.host_base)
        # With no save anywhere, the first place is used and it says so.
        blank = Reader(second)
        blank.attach(force=True)
        self.assertEqual(blank.snapshot().state, "no_save")

    def test_of_two_copies_with_saves_the_one_that_changes_is_the_live_game(self):
        stale, _ = a_game(host_base=0x2_0000_0000, with_decoy=False)  # an old copy the emulator keeps: it never changes
        live, _ = a_game(host_base=0x1_4000_0000, with_decoy=False)
        put_position(live, 50, 7, 8, 2)
        ticks = {"n": 0}

        def running(address, length):
            if length == 0x400000:  # a look at the whole memory: the game has run a little since the last
                ticks["n"] += 1
                live.ram[0x10000 + ticks["n"] * 4096] ^= 1

        live.before_read = running

        class Both:
            def read(self, address, length):
                return stale.read(address, length) if address >= 0x2_0000_0000 else live.read(address, length)

            def find(self, needle):
                yield from stale.find(needle)  # found first, so choosing the first with a save would choose it
                yield from live.find(needle)

        reader = Reader(Both(), sleep=lambda _seconds: None)
        reader.attach(force=True)
        self.assertEqual(len(reader.candidates), 2)
        self.assertEqual(reader.snapshot().state, "ok")
        self.assertEqual(reader.ram, live.host_base)
        self.assertEqual(reader.position(), '{"map":50,"x":7,"z":8,"facing":2}')

    def test_a_place_that_is_only_readable_at_its_ends_is_not_the_games_memory(self):
        emulator, _ = a_game(with_decoy=False)

        class Holey:
            def read(self, address, length):
                # Unreadable in the middle, as unrelated memory is; readable at both ends.
                if length > 8 and address != emulator.host_base:
                    return None
                return emulator.read(address, length)

            def find(self, needle):
                yield from emulator.find(needle)
                yield 0x9000000 + 0x3FFE0C  # a stray copy of the code in a block with readable ends

        reader = Reader(Holey())
        reader.attach(force=True)
        self.assertEqual([ram for ram, _ in reader.candidates], [emulator.host_base])

    def test_a_closed_emulator_is_noticed_and_found_again(self):
        emulator, _ = a_game()
        now = [100.0]
        reader = Reader(emulator, clock=lambda: now[0])
        self.assertTrue(reader.attach())
        self.assertEqual(reader.snapshot().state, "ok")
        emulator.alive = False
        self.assertEqual(reader.snapshot().state, "no_emulator")
        self.assertIsNone(reader.ram)
        self.assertFalse(reader.attach())
        # Searching is slow, so a failed search is not repeated at once.
        reads = emulator.reads
        self.assertFalse(reader.attach())
        self.assertEqual(emulator.reads, reads)
        emulator.alive = True
        now[0] += 6  # past the wait before searching again
        self.assertTrue(reader.attach())
        self.assertEqual(reader.snapshot().state, "ok")

    def test_nothing_is_attached_before_a_search(self):
        reader = Reader(FakeEmulator())
        self.assertEqual(reader.snapshot().state, "no_emulator")
        self.assertIsNone(reader.position())


class TableTests(unittest.TestCase):
    """The table the helper reads and the Lua script's own copy must say the same, until the Lua is made from the table."""

    @staticmethod
    def number(text):
        self_check = re.fullmatch(r"[0-9a-fA-Fx\s*+]+", text)
        assert self_check, text
        return eval(text, {"__builtins__": {}})  # a sum or product of numbers, as written in the Lua

    def test_the_table_matches_the_lua_script(self):
        lua = (ROOT / "lua" / "soullink_reader.lua").read_text(encoding="utf-8")
        game = load_games()["CPUE"]
        self.assertEqual(int(re.search(r"GAME_CODE_ADDRESS = (0x[0-9A-Fa-f]+)", lua).group(1), 16), game.code_address)
        self.assertEqual(int(re.search(r"base_pointer = (0x[0-9A-Fa-f]+)", lua).group(1), 16), game.base_pointer)
        self.assertEqual(int(re.search(r"save_from_pointer = (0x[0-9A-Fa-f]+)", lua).group(1), 16), game.save_from_pointer)
        names = {"trainer": "trainer", "party_header": "party_header", "party": "party", "pc": "pc", "flags": "flags", "rival": "rival", "location": "location", "bag": "bag", "vars": "vars"}
        for lua_name, table_name in names.items():
            found = re.search(rf"^\s+{lua_name} = \{{([^}}]+)\}}", lua, re.M)
            offset, length = (self.number(part.strip()) for part in found.group(1).split(","))
            self.assertEqual(game.fields[table_name], (offset, length), lua_name)
        position = re.search(r"position = \{([^}]+)\}", lua).group(1)
        in_lua = {name: self.number(value) for name, value in re.findall(r"(\w+) = (0x[0-9A-Fa-f]+)", position)}
        self.assertEqual(game.position, in_lua)

    def test_the_table_agrees_with_the_servers_decoder(self):
        game = load_games()["CPUE"]
        self.assertEqual(game.code, platinum.SUPPORTED_GAME_CODE)
        self.assertEqual(game.fields["party"][1], platinum.PARTY_BYTES)
        self.assertEqual(game.fields["pc"][1], platinum.PC_BYTES)
        self.assertEqual(game.fields["flags"][1], platinum.FLAG_BYTES)
        self.assertEqual(game.fields["bag"][1], platinum.BAG_BYTES)
        self.assertEqual(game.fields["vars"][1], platinum.VAR_BYTES)
        self.assertEqual(game.fields["trainer"][1], platinum.TRAINER_BYTES)


class FakeUplink:
    def __init__(self):
        self.sent = []
        self.reply = {"accepted": True}
        self.error = None

    def _maybe_fail(self):
        if self.error:
            raise self.error

    def snapshot(self, text, content_id_, age):
        self._maybe_fail()
        self.sent.append(("snapshot", content_id_, round(age, 1)))
        return self.reply

    def heartbeat(self, content_id_, age):
        self._maybe_fail()
        self.sent.append(("heartbeat", content_id_, round(age, 1)))
        return {"resend": False, **({"resend": True} if self.reply.get("resend") else {})}

    def position(self, text, age):
        self._maybe_fail()
        self.sent.append(("position", text, round(age, 1)))
        return {"ok": True}


class SyncTests(unittest.TestCase):
    def setUp(self):
        self.now = [1000.0]
        self.uplink = FakeUplink()
        self.sync = Sync(self.uplink, clock=lambda: self.now[0])
        self.text = make_snapshot([sample(party=(5, 20, 20))], {})

    def kinds(self):
        return [one[0] for one in self.uplink.sent]

    def test_a_new_reading_is_uploaded_once_and_then_only_heartbeats_are_sent(self):
        self.sync.observe(self.text)
        self.sync.tick()
        self.assertEqual(self.kinds(), ["snapshot"])
        for _ in range(12):  # twelve seconds of the same game, a new reading each second
            self.now[0] += 1
            self.sync.observe(self.text.replace('"sequence": 1', '"sequence": 2'))
            self.sync.tick()
        self.assertEqual(self.kinds(), ["snapshot", "heartbeat", "heartbeat"])
        self.assertEqual(self.uplink.sent[1][2], 0.0)

    def test_a_change_is_uploaded_after_the_pause_between_uploads(self):
        self.sync.observe(self.text)
        self.sync.tick()
        self.now[0] += 0.4
        self.sync.observe(make_snapshot([sample(party=(6, 20, 20))], {}))
        self.sync.tick()
        self.assertEqual(self.kinds(), ["snapshot"])
        self.now[0] += 0.7
        self.sync.tick()
        self.assertEqual(self.kinds(), ["snapshot", "snapshot"])

    def test_old_data_is_never_uploaded_only_its_age_is_reported(self):
        self.sync.observe(self.text)
        self.sync.acknowledged = self.sync.latest.id
        self.now[0] += FRESH_SECONDS + 1
        self.sync.tick()
        self.assertEqual(self.kinds(), ["heartbeat"])
        self.assertGreater(self.uplink.sent[0][2], FRESH_SECONDS)
        # Even when the data was never uploaded: a game closed before it could be sent is not sent late.
        sync = Sync(self.uplink, clock=lambda: self.now[0])
        sync.observe(self.text)
        self.now[0] += FRESH_SECONDS + 1
        self.uplink.sent.clear()
        sync.tick()
        self.assertEqual(self.kinds(), ["heartbeat"])

    def test_the_server_asking_for_the_data_again_gets_it(self):
        self.sync.observe(self.text)
        self.sync.tick()
        self.uplink.reply = {"accepted": True, "resend": True}
        self.now[0] += HEARTBEAT_SECONDS + 0.1
        self.sync.observe(self.text)
        self.sync.tick()
        self.now[0] += 1.1
        self.sync.observe(self.text)
        self.sync.tick()
        self.assertEqual(self.kinds(), ["snapshot", "heartbeat", "snapshot"])

    def test_with_no_game_read_yet_the_helper_still_says_it_is_running(self):
        self.sync.tick()
        self.assertEqual(self.uplink.sent, [("heartbeat", "none", 3600.0)])
        self.now[0] += 1
        self.sync.tick()
        self.assertEqual(len(self.uplink.sent), 1)
        self.now[0] += HEARTBEAT_SECONDS
        self.sync.tick()
        self.assertEqual(len(self.uplink.sent), 2)
        # Once a game is read, the ordinary uploads start.
        self.sync.observe(self.text)
        self.sync.tick()
        self.assertEqual(self.kinds()[-1], "snapshot")

    def test_a_site_that_cannot_be_reached_is_retried_and_named(self):
        self.sync.observe(self.text)
        self.uplink.error = UplinkError("Cannot reach the site. Retrying.")
        self.sync.tick()
        self.assertEqual(self.sync.problem, "Cannot reach the site. Retrying.")
        self.uplink.error = None
        self.now[0] += 1.5
        self.sync.observe(self.text)
        self.sync.tick()
        self.assertIsNone(self.sync.problem)
        self.assertEqual(self.kinds(), ["snapshot"])

    def test_a_removed_helper_is_not_retried_forever(self):
        self.sync.observe(self.text)
        self.uplink.error = Unpaired("not paired", 401)
        with self.assertRaises(Unpaired):
            self.sync.tick()

    def test_positions_go_with_how_long_ago_they_were_read(self):
        now = [50.0]
        sender = PositionSender(self.uplink, clock=lambda: now[0])
        sender.add('{"map":1,"x":1,"z":1,"facing":0}')
        now[0] += 0.4
        sender.add('{"map":1,"x":2,"z":1,"facing":0}')
        now[0] += 0.1
        sender.flush()
        self.assertEqual([(json.loads(one[1])["x"], one[2]) for one in self.uplink.sent], [(1, 0.5), (2, 0.1)])
        # Many waiting at once: only the newest few are kept.
        for number in range(20):
            sender.add(f'{{"map":1,"x":{number},"z":1,"facing":0}}')
        self.uplink.sent.clear()
        sender.flush()
        self.assertEqual(len(self.uplink.sent), 8)
        self.assertIn('"x":19', self.uplink.sent[-1][1])

    def test_a_position_for_a_removed_helper_is_noticed(self):
        sender = PositionSender(self.uplink)
        sender.add('{"map":1,"x":1,"z":1,"facing":0}')
        self.uplink.error = Unpaired("not paired", 401)
        sender.flush()
        self.assertTrue(sender.unpaired)


class LoopTests(unittest.TestCase):
    def setUp(self):
        self.now = [10.0]
        self.uplink = FakeUplink()
        self.emulator, self.text = a_game()
        self.reader = Reader(self.emulator, clock=lambda: self.now[0], sleep=lambda _s: None)
        self.positions = PositionSender(self.uplink, clock=lambda: self.now[0])
        self.helper = Helper(self.reader, Sync(self.uplink, clock=lambda: self.now[0]), self.positions, clock=lambda: self.now[0])

    def pass_seconds(self, seconds, step=0.25):
        for _ in range(int(seconds / step)):
            self.helper.step()
            self.now[0] += step
        self.positions.flush()

    def test_it_reads_sends_and_says_what_it_is_doing(self):
        self.assertIn("Looking for DeSmuME", self.helper.status())
        self.pass_seconds(2)
        self.assertEqual(self.helper.status(), "Reading Dawn's game.")
        kinds = [one[0] for one in self.uplink.sent]
        self.assertEqual(kinds.count("snapshot"), 1)
        self.assertGreaterEqual(kinds.count("position"), 1)

    def test_a_position_is_sent_when_it_changes_and_now_and_then_when_it_does_not(self):
        self.pass_seconds(1)
        self.uplink.sent.clear()
        self.pass_seconds(9)
        self.assertEqual(sum(one[0] == "position" for one in self.uplink.sent), 2)  # every four seconds, standing still
        self.uplink.sent.clear()
        put_position(self.emulator, 45, 301, 736, 1)
        self.pass_seconds(1)
        self.assertEqual([one[1] for one in self.uplink.sent if one[0] == "position"], ['{"map":45,"x":301,"z":736,"facing":1}'])

    def test_it_waits_for_a_save_and_for_the_emulator(self):
        self.emulator.put(0x02200000 + 0xCFF4 + 0x98, struct.pack("<I", 0))
        self.pass_seconds(2)
        self.assertIn("Waiting for a save", self.helper.status())
        self.emulator.alive = False
        self.pass_seconds(3)
        self.assertIn("Looking for DeSmuME", self.helper.status())

    def test_a_game_that_is_not_supported_is_named(self):
        self.emulator.ram[0x3FFE0C:0x3FFE10] = b"CPUE"
        self.pass_seconds(1.5)
        self.emulator.ram[0x3FFE0C:0x3FFE10] = b"ADAE"
        self.pass_seconds(1.5)
        self.assertIn("ADAE", self.helper.status())

    def test_it_stops_when_the_site_has_forgotten_it(self):
        self.pass_seconds(1)
        self.uplink.error = Unpaired("not paired", 401)
        self.positions.add('{"map":1,"x":1,"z":1,"facing":0}')
        self.positions.flush()
        with self.assertRaises(Unpaired):
            self.helper.step()


class FakeLoopHelper:
    """Stands in for Helper in the tray's controller: says one thing, then another."""

    def __init__(self, unpaired=False):
        self.calls = 0
        self.unpaired = unpaired

    def step(self):
        self.calls += 1
        if self.unpaired:
            raise Unpaired("not paired", 401)

    def status(self):
        return "Looking for DeSmuME." if self.calls < 3 else "Reading Dawn's game."


class FakePositions:
    stopped = False

    def stop(self):
        self.stopped = True


def wait_for(test, condition, seconds=3.0):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if condition():
            return
        time.sleep(0.005)
    test.fail("did not happen in time")


class TrayControllerTests(unittest.TestCase):
    def controller(self, helper):
        self.positions = FakePositions()
        controller = Controller({"server": "https://example.test", "token": "t"}, make_helper=lambda settings: (helper, self.positions), sleep=lambda _s: time.sleep(0.002))
        self.changes = []
        controller.on_change = lambda: self.changes.append(controller.status)
        self.addCleanup(controller.stop)
        return controller

    def test_the_status_follows_the_helper_and_stopping_ends_the_thread(self):
        controller = self.controller(FakeLoopHelper())
        controller.start()
        wait_for(self, lambda: controller.status == "Reading Dawn's game.")
        self.assertEqual(self.changes[:2], ["Looking for DeSmuME.", "Reading Dawn's game."])
        controller.stop()
        self.assertTrue(self.positions.stopped)

    def test_pausing_stops_the_reading_and_resuming_goes_on(self):
        helper = FakeLoopHelper()
        controller = self.controller(helper)
        controller.start()
        wait_for(self, lambda: controller.status == "Reading Dawn's game.")
        controller.toggle_pause()
        wait_for(self, lambda: controller.status.startswith("Paused"))
        calls = helper.calls
        time.sleep(0.05)
        self.assertLessEqual(helper.calls - calls, 1)
        controller.toggle_pause()
        wait_for(self, lambda: controller.status == "Reading Dawn's game.")

    def test_a_helper_the_site_has_forgotten_says_so_and_stops(self):
        controller = self.controller(FakeLoopHelper(unpaired=True))
        controller.start()
        wait_for(self, lambda: controller.removed)
        self.assertIn("removed on the site", controller.status)
        self.assertTrue(self.positions.stopped)

    def test_files_shipped_with_the_helper_are_found(self):
        self.assertTrue(resource("tools/helper/assets/soullink-256.png").exists())
        self.assertTrue(resource("tools/data/reader_platinum.json").exists())


class SettingsTests(unittest.TestCase):
    def test_what_is_saved_is_loaded_and_a_bad_file_is_not_trusted(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "inner" / "helper.json"
            self.assertEqual(config.load(path), {})
            config.save({"server": "https://example.test", "token": "abc", "player": "Ash", "run": "Run"}, path)
            self.assertEqual(config.load(path)["token"], "abc")
            path.write_text('{"server": 1, "token": 2}', encoding="utf-8")
            self.assertEqual(config.load(path), {})
            path.write_text("not json", encoding="utf-8")
            self.assertEqual(config.load(path), {})
            self.assertTrue(config.forget(path))
            self.assertFalse(config.forget(path))

    def test_the_site_address_must_say_how_to_reach_it(self):
        self.assertEqual(normalise(" https://thesoullinktracker.com/ "), "https://thesoullinktracker.com")
        with self.assertRaises(ValueError):
            normalise("thesoullinktracker.com")


if __name__ == "__main__":
    unittest.main()
