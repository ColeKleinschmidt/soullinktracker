"""Trading (tracker/trades.py): what an offer must be, and the steps of a trade between two players, all or nothing."""

import struct
import unittest

from tracker import pk4
from tracker.trades import Board, TradeError, read_offer

A, B = "run/a", "run/b"


def make_mon(pid: int, species: int, trainer_id: int = 1234, secret_id: int = 55, egg: bool = False) -> bytes:
    """A valid box Pokémon built the way the game stores one: blocks shuffled by the PID, checksummed, encrypted with the checksum."""
    plain = bytearray(128)
    order = pk4.block_order(pid)

    def put(letter: int, offset: int, fmt: str, value: int) -> None:
        struct.pack_into(fmt, plain, order[letter] * 32 + offset, value)

    put(0, 0, "<H", species)
    put(0, 4, "<H", trainer_id)
    put(0, 6, "<H", secret_id)
    put(1, 0x10, "<I", (1 << 30) if egg else 0)
    total = pk4.checksum(bytes(plain))
    return struct.pack("<IHH", pid, 0, total) + pk4.crypt(bytes(plain), total)


PIP = bytes.fromhex("7cf370710000c06eff8acac1f9b729815cb7f3756f0123a4f6eed0dba6eddfef88659a9692fe107354743914c656a445fb43d6b70beb1722d2473c5e98801275b2881ccc9004884c42a0732ff95bf429c7567ea64ce99a1732f192d0ba7befe856f90f034c57383f9b28622fe6c18ecbfa7708b6b949cad1727944728e7c48a0409e2cb783cef267")


class OfferTests(unittest.TestCase):
    def test_a_real_pokemon_is_taken(self):
        raw, mon = read_offer(PIP.hex())
        self.assertEqual((raw, mon.species, mon.key), (PIP, 393, "7170f37c-6966989e"))

    def test_a_built_one_is_taken(self):
        self.assertEqual(read_offer(make_mon(0x11111111, 25).hex())[1].species, 25)

    def test_an_egg_is_taken_as_the_games_own_trades_take_one(self):
        raw, mon = read_offer(make_mon(0x22222222, 25, egg=True).hex())
        self.assertTrue(mon.is_egg)

    def test_anything_else_is_refused_in_words(self):
        damaged = bytearray(PIP)
        damaged[50] ^= 1
        mid_change = bytearray(PIP)
        mid_change[4] = 2
        cases = {
            "not text": 5, "short": "abcd", "not hex": "zz" * 136, "damaged": bytes(damaged).hex(), "mid change": bytes(mid_change).hex(),
            "empty": pk4.crypt(bytes(128), 0).hex().rjust(272, "0"), "unknown species": make_mon(0x33333333, 900).hex(),
        }
        for label, value in cases.items():
            with self.assertRaises(TradeError, msg=label):
                read_offer(value)


def two_offers(board: Board):
    board.offer(A, *(lambda raw, mon: (raw, mon.key, {"species": "Pikachu"}))(*read_offer(make_mon(0x11111111, 25).hex())))
    return board.offer(B, *(lambda raw, mon: (raw, mon.key, {"species": "Mewtwo"}))(*read_offer(make_mon(0x22222222, 150).hex())))


class BoardTests(unittest.TestCase):
    def setUp(self):
        self.now = [0.0]
        self.board = Board(A, B, lambda: self.now[0])

    def whats(self, out):
        return [(who, message["what"]) for who, message in out]

    def agreed(self):
        two_offers(self.board)
        ids = {who: offer.id for who, offer in self.board.offers.items()}
        self.board.confirm(A, ids[A], ids[B])
        return self.board.confirm(B, ids[B], ids[A])

    def test_an_offer_is_told_to_the_sender_and_shown_to_the_partner(self):
        raw, mon = read_offer(make_mon(0x11111111, 25).hex())
        out = self.board.offer(A, raw, mon.key, {"species": "Pikachu"})
        self.assertEqual(self.whats(out), [(A, "mine"), (B, "offered")])
        self.assertEqual(out[1][1]["mon"], raw.hex())
        self.assertEqual(out[1][1]["summary"], {"species": "Pikachu"})

    def test_both_confirming_the_same_pair_starts_the_trade_and_each_is_sent_the_others_pokemon(self):
        out = self.agreed()
        prepares = {who: message for who, message in out if message["what"] == "prepare"}
        self.assertEqual(set(prepares), {A, B})
        self.assertEqual(prepares[A]["get"], self.board.offers[B].party)
        self.assertEqual(prepares[B]["get"], self.board.offers[A].party)
        self.assertEqual(self.board.phase, "preparing")

    def test_confirming_what_has_since_changed_is_refused(self):
        two_offers(self.board)
        ours, theirs = self.board.offers[A].id, self.board.offers[B].id
        self.board.offer(B, *read_offer(make_mon(0x44444444, 6).hex()), {"species": "Charizard"})
        out = self.board.confirm(A, ours, theirs)
        self.assertEqual(self.whats(out), [(A, "failed")])
        self.assertEqual(self.board.phase, "choosing")

    def test_changing_an_offer_withdraws_what_was_confirmed(self):
        two_offers(self.board)
        ids = (self.board.offers[A].id, self.board.offers[B].id)
        self.board.confirm(A, *ids)
        self.board.offer(A, *read_offer(make_mon(0x55555555, 1).hex()), {"species": "Bulbasaur"})
        self.assertEqual(self.board.confirmed, {})

    def test_one_not_ready_stops_it_and_writes_nothing(self):
        self.agreed()
        trade = self.board.trade
        self.assertEqual(self.board.report_ready(A, trade, True, ""), [])
        out = self.board.report_ready(B, trade, False, "the boxes are full")
        self.assertEqual(self.whats(out), [(B, "failed"), (A, "failed")])
        self.assertIn("boxes are full", out[0][1]["why"])
        self.assertEqual(self.board.phase, "choosing")
        self.assertEqual(len(self.board.offers), 2)  # still on the table, to try again

    def test_both_ready_commits_and_both_done_completes_it(self):
        self.agreed()
        trade = self.board.trade
        self.board.report_ready(A, trade, True, "")
        out = self.board.report_ready(B, trade, True, "")
        self.assertEqual(self.whats(out), [(A, "commit"), (B, "commit")])
        self.assertEqual(self.board.report_done(A, trade, True, ""), ([], None))
        out, result = self.board.report_done(B, trade, True, "")
        self.assertEqual(self.whats(out), [(A, "complete"), (B, "complete")])
        self.assertEqual(out[0][1]["got"], {"species": "Mewtwo"})
        self.assertEqual(result["keys"], {A: read_offer(make_mon(0x11111111, 25).hex())[1].key, B: read_offer(make_mon(0x22222222, 150).hex())[1].key})
        self.assertTrue(self.board.idle())

    def test_a_write_that_fails_on_one_side_rolls_the_other_back(self):
        self.agreed()
        trade = self.board.trade
        self.board.report_ready(A, trade, True, "")
        self.board.report_ready(B, trade, True, "")
        self.board.report_done(A, trade, True, "")
        out, result = self.board.report_done(B, trade, False, "the game changed")
        self.assertIsNone(result)
        self.assertEqual([(who, message["what"]) for who, message in out], [(A, "rollback"), (A, "failed"), (B, "failed")])
        self.assertTrue(self.board.idle())

    def test_a_partner_who_leaves_ends_it_and_tells_the_other(self):
        self.agreed()
        out = self.board.leave(A)
        self.assertEqual(self.whats(out), [(B, "failed")])
        self.assertTrue(self.board.idle())
        # During a commit the other may have written already, so they are told to roll back too.
        self.agreed()
        trade = self.board.trade
        self.board.report_ready(A, trade, True, "")
        self.board.report_ready(B, trade, True, "")
        self.assertEqual(self.whats(self.board.leave(A)), [(B, "rollback"), (B, "failed")])

    def test_old_or_wrong_trade_numbers_do_nothing(self):
        self.agreed()
        self.assertEqual(self.board.report_ready(A, self.board.trade + 1, True, ""), [])
        self.assertEqual(self.board.report_done(A, self.board.trade, True, ""), ([], None))


if __name__ == "__main__":
    unittest.main()


class FakeTracker:
    def __init__(self, owned):
        self.owned = set(owned)
        self.traded = []

    def knows(self, key):
        return key in self.owned

    def describe(self, mon, fields):
        return {"key": mon.key, "species_id": mon.species, "nickname": f"#{mon.species}"}

    def mark_traded(self, key):
        self.traded.append(key)


class DeskTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import json
        self.sent = []

        async def tell(key, text):
            self.sent.append((key, json.loads(text)))

        self.on = True
        from tracker.trades import TradeDesk
        self.online = {A: True, B: True}
        self.desk = TradeDesk(tell, lambda run: self.on, lambda key: self.online[key], grace=0.01)
        self.mon_a, self.mon_b = make_mon(0x11111111, 25), make_mon(0x22222222, 150)
        self.trackers = {A: FakeTracker({read_offer(self.mon_a.hex())[1].key}), B: FakeTracker({read_offer(self.mon_b.hex())[1].key})}

    async def say(self, who, **message):
        other = B if who == A else A
        # An offer carries the whole party Pokémon (the box form and its battle half) and the player's trainer block.
        if message.get("what") == "offer":
            message.setdefault("party", message["mon"] + "00" * 100)
            message.setdefault("trainer", "11" * 32)
        await self.desk.handle("run", who, other, self.trackers, {"t": "trade", **message})

    def last(self, who):
        return [message for key, message in self.sent if key == who][-1]

    async def test_a_whole_trade_through_the_desk_marks_both_pokemon_as_traded(self):
        await self.say(A, what="offer", mon=self.mon_a.hex())
        await self.say(B, what="offer", mon=self.mon_b.hex())
        mine_id, theirs_id = [m for k, m in self.sent if m["what"] == "mine" and k == A][0]["id"], [m for k, m in self.sent if m["what"] == "mine" and k == B][0]["id"]
        await self.say(A, what="confirm", mine=mine_id, theirs=theirs_id)
        await self.say(B, what="confirm", mine=theirs_id, theirs=mine_id)
        trade = self.last(A)["trade"]
        for who in (A, B):
            await self.say(who, what="ready", trade=trade, ok=True, why="")
        for who in (A, B):
            await self.say(who, what="done", trade=trade, ok=True, why="")
        self.assertEqual(self.last(A)["what"], "complete")
        self.assertEqual(self.trackers[A].traded, [read_offer(self.mon_a.hex())[1].key])
        self.assertEqual(self.trackers[B].traded, [read_offer(self.mon_b.hex())[1].key])
        self.assertTrue(any(key == B and message["what"] == "offered" for key, message in self.sent))

    async def test_what_the_other_game_is_given_is_the_whole_party_pokemon_and_the_trainer(self):
        await self.say(A, what="offer", mon=self.mon_a.hex())
        offered = [m for k, m in self.sent if k == B and m["what"] == "offered"][0]
        self.assertEqual(offered["party"], self.mon_a.hex() + "00" * 100)
        await self.say(B, what="offer", mon=self.mon_b.hex(), trainer="AB" * 32)
        ids = {who: [m for k, m in self.sent if k == who and m["what"] == "mine"][-1]["id"] for who in (A, B)}
        await self.say(A, what="confirm", mine=ids[A], theirs=ids[B])
        await self.say(B, what="confirm", mine=ids[B], theirs=ids[A])
        prepare = [m for k, m in self.sent if k == A and m["what"] == "prepare"][0]
        self.assertEqual((prepare["get"], prepare["trainer"]), (self.mon_b.hex() + "00" * 100, "ab" * 32))

    async def test_an_offer_whose_party_form_is_not_that_pokemon_is_refused(self):
        for extras in ({"party": self.mon_b.hex() + "00" * 100}, {"party": self.mon_a.hex()}, {"party": "zz" * 236}, {"trainer": "11" * 8}):
            self.sent.clear()
            await self.say(A, what="offer", mon=self.mon_a.hex(), **extras)
            self.assertEqual(self.last(A)["what"], "failed", extras.keys())
            self.assertEqual([m for k, m in self.sent if m["what"] == "offered"], [])

    async def test_a_pokemon_the_players_game_has_not_reported_cannot_be_offered(self):
        await self.say(A, what="offer", mon=self.mon_b.hex())
        self.assertEqual(self.last(A)["what"], "failed")
        self.assertIn("not reported", self.last(A)["why"])
        self.assertEqual([k for k, m in self.sent if m["what"] == "offered"], [])

    async def test_a_run_that_turned_trading_off_refuses_an_offer(self):
        self.on = False
        await self.say(A, what="offer", mon=self.mon_a.hex())
        self.assertIn("turned off", self.last(A)["why"])

    async def test_a_damaged_offer_is_refused_in_words(self):
        bad = bytearray(self.mon_a)
        bad[50] ^= 1
        await self.say(A, what="offer", mon=bytes(bad).hex())
        self.assertEqual(self.last(A)["what"], "failed")

    async def agreed_and_committing(self):
        await self.say(A, what="offer", mon=self.mon_a.hex())
        await self.say(B, what="offer", mon=self.mon_b.hex())
        ids = {key: message["id"] for key, message in self.sent if message["what"] == "mine"}
        await self.say(A, what="confirm", mine=ids[A], theirs=ids[B])
        await self.say(B, what="confirm", mine=ids[B], theirs=ids[A])
        trade = self.last(A)["trade"]
        for who in (A, B):
            await self.say(who, what="ready", trade=trade, ok=True, why="")
        return trade

    async def test_a_page_that_drops_while_both_write_is_waited_for_before_the_partner_is_rolled_back(self):
        await self.agreed_and_committing()
        self.sent.clear()
        # It came back in time (a dropped line mends itself): nobody is rolled back.
        await self.desk.left("run", A, B)
        self.assertEqual(self.sent, [])
        self.online[A] = False
        await self.desk.left("run", A, B)
        self.assertEqual([message["what"] for key, message in self.sent if key == B], ["rollback", "failed"])

    async def test_a_trade_that_went_quiet_is_not_dropped_silently(self):
        from tracker.trades import TRADE_SECONDS
        now = [0.0]
        self.desk.boards = type(self.desk.boards)(lambda: now[0])
        await self.say(A, what="offer", mon=self.mon_a.hex())
        now[0] = TRADE_SECONDS + 5
        self.sent.clear()
        await self.say(B, what="offer", mon=self.mon_b.hex())
        self.assertEqual(sorted(key for key, message in self.sent if message["what"] == "failed"), [A, B])
        self.assertIn("took too long", self.sent[0][1]["why"])

    async def test_a_page_that_closes_cancels_the_trade_for_the_other(self):
        await self.say(A, what="offer", mon=self.mon_a.hex())
        await self.desk.left("run", A, B)
        self.assertEqual(self.last(B)["what"], "failed")


class MessageParsingTests(unittest.TestCase):
    def test_trade_steps_a_page_may_say(self):
        from tracker.rooms import parse_message
        offer = '{"t":"trade","what":"offer","mon":"' + "ab" * 136 + '"}'
        self.assertEqual(parse_message(offer)["what"], "offer")
        # An offer is the one trade message that is big: the party form and the trainer block go with it.
        whole = '{"t":"trade","what":"offer","mon":"' + "ab" * 136 + '","party":"' + "cd" * 236 + '","trainer":"' + "ef" * 32 + '"}'
        self.assertEqual((len(parse_message(whole)["party"]), len(parse_message(whole)["trainer"])), (472, 64))
        self.assertIsNone(parse_message('{"t":"trade","what":"confirm","mine":3,"theirs":4,"pad":"' + "x" * 600 + '"}'))
        self.assertEqual(parse_message('{"t":"trade","what":"confirm","mine":3,"theirs":4}'), {"t": "trade", "what": "confirm", "mine": 3, "theirs": 4})
        self.assertEqual(parse_message('{"t":"trade","what":"ready","trade":1,"ok":true}'), {"t": "trade", "what": "ready", "trade": 1, "ok": True, "why": ""})
        for bad in ('{"t":"trade"}', '{"t":"trade","what":"confirm","mine":"3","theirs":4}', '{"t":"trade","what":"done","trade":1,"ok":"yes"}', '{"t":"trade","what":"done","trade":1,"ok":false,"why":"' + "x" * 200 + '"}',
                    '{"t":"trade","what":"complete"}', '{"t":"trade","what":"offer","mon":5}'):
            self.assertIsNone(parse_message(bad), bad[:50])


class TradedPokemonTests(unittest.TestCase):
    """What the tracker keeps of a Pokémon that was traded away (TrackerService.mark_traded)."""

    def setUp(self):
        from tracker.service import Trackers
        from tracker.storage import MemoryStore
        store = MemoryStore()
        entry = {"key": "k1", "species": "Piplup", "nickname": "Pip", "location": "box", "box": 1, "slot": 1, "is_egg": False}
        store.save({"_id": "run/a:00001-00002", "owner": "run/a", "trainer": {"name": "AA", "id": 1}, "pokemon": {"k1": entry, "k2": {**entry, "key": "k2", "location": "party", "box": None, "slot": 0}}})
        self.service = Trackers(store).get("run/a")

    def test_a_traded_pokemon_is_kept_as_traded_to_whom_and_can_no_longer_be_linked(self):
        self.assertTrue(self.service.knows("k1"))
        self.service.mark_traded("k1")
        self.assertFalse(self.service.knows("k1"))
        shown = {one["key"]: one for one in self.service.state()["pokemon"]}
        self.assertEqual(shown["k1"]["location"], "traded")
        self.assertNotIn("traded_to", shown["k1"])  # who it went to is not kept
        self.assertEqual(shown["k2"]["location"], "party")

    def test_a_pokemon_the_tracker_never_saw_is_ignored(self):
        self.service.mark_traded("nope")
        self.assertEqual(len(self.service.state()["pokemon"]), 2)
