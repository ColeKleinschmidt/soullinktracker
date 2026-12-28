"""Battling (tracker/battles.py): what a party must be, and the steps of a battle between two players, from the challenge to its end."""

import json
import struct
import unittest

from tracker import pk4
from tracker.battles import CHALLENGE_SECONDS, IDLE_SECONDS, MAX_ASKS, BattleDesk, BattleError, read_party
from tracker.trades import read_offer
from tests.test_trades import make_mon

A, B = "run/a", "run/b"
TRAINER = "11" * 32


def party_slot(box: bytes, level: int = 9, hp: int = 28, max_hp: int = 28) -> bytes:
    """A party Pokémon: the box form and a battle half (status, level, hit points) encrypted with the personality value, as the game keeps it."""
    pid = struct.unpack_from("<I", box)[0]
    plain = struct.pack("<IBBHH", 0, level, 0, hp, max_hp) + bytes(90)
    return box + pk4.crypt(plain, pid)


def party_of(*slots: bytes) -> str:
    return (bytes([len(slots)]) + b"".join(slots)).hex()


class FakeTracker:
    def __init__(self, owned):
        self.owned = set(owned)

    def knows(self, key):
        return key in self.owned


MON_A = party_slot(make_mon(0x11111111, 25))
MON_B = party_slot(make_mon(0x22222222, 150))


def key_of(slot: bytes) -> str:
    return read_offer(slot[:136].hex())[1].key


class PartyTests(unittest.TestCase):
    def setUp(self):
        self.tracker = FakeTracker({key_of(MON_A), key_of(MON_B)})

    def test_a_whole_party_of_pokemon_the_game_reported_is_taken(self):
        party, trainer = read_party(party_of(MON_A, MON_B).upper(), self.tracker, TRAINER.upper())
        self.assertEqual((party, trainer), (party_of(MON_A, MON_B), TRAINER))

    def test_anything_else_is_refused_in_words(self):
        egg = party_slot(make_mon(0x33333333, 25, egg=True))
        stranger = party_slot(make_mon(0x44444444, 25))
        damaged = bytearray(MON_A)
        damaged[50] ^= 1
        cases = {
            "not text": 5, "empty": "", "short": "01abcd", "odd": party_of(MON_A) + "0", "not hex": "zz" * 237,
            "no Pokémon": "00", "seven": "07" + MON_A.hex() * 7, "the count is wrong": "02" + MON_A.hex(),
            "damaged": party_of(bytes(damaged)), "an Egg": party_of(egg), "one the game never reported": party_of(MON_A, stranger),
            "level 0": party_of(party_slot(make_mon(0x11111111, 25), level=0)), "more hit points than the most": party_of(party_slot(make_mon(0x11111111, 25), hp=50, max_hp=28)),
        }
        for label, value in cases.items():
            with self.assertRaises(BattleError, msg=label):
                read_party(value, self.tracker, TRAINER)
        for label, trainer in {"short": "11" * 31, "not hex": "zz" * 32, "not text": 7}.items():
            with self.assertRaises(BattleError, msg=label):
                read_party(party_of(MON_A), self.tracker, trainer)


class DeskTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.sent = []

        async def tell(key, text):
            self.sent.append((key, json.loads(text)))

        self.on = True
        self.online = {A: True, B: True}
        self.now = 1000.0
        self.desk = BattleDesk(tell, lambda run: self.on, lambda key: self.online[key], lambda: self.now, lambda: 0xDEADBEEF)
        self.trackers = {A: FakeTracker({key_of(MON_A)}), B: FakeTracker({key_of(MON_B)})}

    async def say(self, who, **message):
        other = B if who == A else A
        if message.get("what") in ("challenge", "accept"):
            message.setdefault("party", party_of(MON_A if who == A else MON_B))
            message.setdefault("trainer", TRAINER)
        await self.desk.handle("run", who, other, self.trackers, {"t": "battle", **message})

    def told(self, who):
        return [message for key, message in self.sent if key == who]

    def last(self, who):
        return self.told(who)[-1]

    async def started(self):
        await self.say(A, what="challenge")
        await self.say(B, what="accept")
        return self.last(A)["battle"]

    # Setting up -----------------------------------------------------------------------

    async def test_a_challenge_is_put_to_the_partner_who_takes_it_and_both_are_given_the_same_battle(self):
        await self.say(A, what="challenge")
        self.assertEqual(self.last(A)["what"], "challenging")
        self.assertEqual(self.last(B)["what"], "challenged")
        await self.say(B, what="accept", battle=self.last(B)["battle"])
        host, guest = self.last(A), self.last(B)
        self.assertEqual((host["what"], host["role"], guest["role"]), ("start", "host", "guest"))
        # One seed, one pair of parties and trainers, the host's first: the pages build the battle from the same bytes.
        for field in ("battle", "seed", "parties", "trainers"):
            self.assertEqual(host[field], guest[field], field)
        self.assertEqual(host["seed"], 0xDEADBEEF)
        self.assertEqual(host["parties"], [party_of(MON_A), party_of(MON_B)])
        self.assertEqual(host["trainers"], [TRAINER, TRAINER])

    async def test_the_rules_the_partner_and_a_second_battle_can_stop_a_challenge(self):
        self.on = False
        await self.say(A, what="challenge")
        self.assertIn("turned off", self.last(A)["why"])
        self.on = True
        self.online[B] = False
        await self.say(A, what="challenge")
        self.assertIn("not playing", self.last(A)["why"])
        self.online[B] = True
        await self.say(A, what="challenge")
        await self.say(B, what="challenge")
        self.assertEqual(self.last(B)["what"], "failed")
        self.assertIn("already", self.last(B)["why"])

    async def test_a_party_the_game_did_not_report_is_refused_for_either_player(self):
        await self.say(A, what="challenge", party=party_of(MON_B))
        self.assertEqual(self.last(A)["what"], "failed")
        self.assertIsNone(self.desk.get("run"))
        await self.say(A, what="challenge")
        await self.say(B, what="accept", party=party_of(MON_A))
        self.assertEqual(self.last(B)["what"], "failed")
        self.assertEqual(self.desk.get("run").phase, "challenged")

    async def test_declining_or_taking_back_a_challenge_tells_the_other_and_clears_it(self):
        await self.say(A, what="challenge")
        await self.say(B, what="decline")
        self.assertEqual(self.last(A)["what"], "declined")
        self.assertIsNone(self.desk.get("run"))
        await self.say(A, what="challenge")
        await self.say(A, what="cancel")
        self.assertEqual(self.last(B)["what"], "cancelled")
        self.assertIsNone(self.desk.get("run"))

    async def test_only_the_one_who_was_challenged_can_accept(self):
        await self.say(A, what="challenge")
        await self.say(A, what="accept")
        self.assertEqual(self.desk.get("run").phase, "challenged")

    async def test_an_unanswered_challenge_runs_out_and_both_are_told(self):
        await self.say(A, what="challenge")
        self.now += CHALLENGE_SECONDS + 1
        await self.desk.expire("run")
        self.assertEqual((self.last(A)["what"], self.last(B)["what"]), ("cancelled", "cancelled"))
        self.assertIsNone(self.desk.get("run"))

    # Playing --------------------------------------------------------------------------

    async def test_an_answer_goes_to_the_other_page_with_its_menu_number_and_word(self):
        battle = await self.started()
        await self.say(A, what="answer", battle=battle, ask=3, word=2)
        self.assertEqual(self.last(B), {"t": "battle", "what": "answer", "battle": battle, "ask": 3, "word": 2})
        self.assertEqual(self.last(A)["what"], "start")

    async def test_a_message_for_another_battle_is_ignored(self):
        battle = await self.started()
        before = len(self.sent)
        await self.say(A, what="answer", battle=battle + 1, ask=0, word=1)
        await self.say(A, what="check", battle=battle + 1, battler=0, ask=0, hash=5)
        self.assertEqual(len(self.sent), before)

    async def test_a_game_that_says_more_than_a_battle_has_menus_ends_it(self):
        battle = await self.started()
        for ask in range(MAX_ASKS + 1):
            await self.say(A, what="answer", battle=battle, ask=ask % 50, word=1)
        self.assertEqual(self.last(A)["what"], "abort")
        self.assertIsNone(self.desk.get("run"))

    async def test_the_two_pages_hashes_are_compared_by_player_and_menu_whatever_order_they_come_in(self):
        battle = await self.started()
        for who, battler, ask, digest in [(A, 1, 0, 7), (B, 0, 0, 9), (B, 1, 0, 7), (A, 0, 0, 9), (A, 0, 1, 4), (B, 0, 1, 4)]:
            await self.say(who, what="check", battle=battle, battler=battler, ask=ask, hash=digest)
        self.assertEqual(self.desk.get("run").phase, "playing")
        self.assertEqual(self.desk.get("run").checks, {})

    async def test_a_page_ahead_of_the_other_leaves_its_hashes_waiting(self):
        battle = await self.started()
        for ask in range(5):
            await self.say(A, what="check", battle=battle, battler=0, ask=ask, hash=ask)
        self.assertEqual(len(self.desk.get("run").checks), 5)
        await self.say(A, what="check", battle=battle, battler=0, ask=0, hash=999)  # the same page again changes nothing
        await self.say(B, what="check", battle=battle, battler=0, ask=0, hash=0)
        self.assertEqual(len(self.desk.get("run").checks), 4)
        self.assertEqual(self.desk.get("run").phase, "playing")

    async def test_hashes_that_differ_end_the_battle_for_both(self):
        battle = await self.started()
        await self.say(A, what="check", battle=battle, battler=1, ask=2, hash=1)
        await self.say(B, what="check", battle=battle, battler=1, ask=2, hash=2)
        self.assertEqual((self.last(A)["what"], self.last(B)["what"]), ("abort", "abort"))
        self.assertIsNone(self.desk.get("run"))

    async def test_a_page_that_calls_it_off_ends_it_for_both_and_a_new_challenge_can_follow(self):
        battle = await self.started()
        await self.say(B, what="abort", battle=battle, why="My game could not go on.")
        self.assertEqual((self.last(A)["what"], self.last(B)["what"], self.last(A)["why"]), ("abort", "abort", "My game could not go on."))
        await self.say(A, what="challenge")
        self.assertEqual(self.last(B)["what"], "challenged")
        self.assertEqual(self.last(B)["battle"], battle + 1)

    async def test_a_battle_both_pages_have_the_result_of_is_closed_and_an_abort_after_it_tells_only_the_one_still_playing(self):
        battle = await self.started()
        await self.say(A, what="over", battle=battle)
        before = len(self.told(A))
        await self.say(B, what="abort", battle=battle, why="Slow.")
        self.assertEqual(len(self.told(A)), before)  # A has its result: the map is already coming back, nothing is asked of it
        self.assertEqual(self.last(B)["what"], "abort")
        battle = await self.started()
        for who in (A, B):
            await self.say(who, what="over", battle=battle)
        self.assertIsNone(self.desk.get("run"))

    async def test_a_battle_that_goes_quiet_is_called_off_for_both(self):
        await self.started()
        self.now += IDLE_SECONDS - 1
        await self.desk.expire("run")
        self.assertIsNotNone(self.desk.get("run"))
        self.now += 2
        await self.desk.expire("run")
        self.assertEqual((self.last(A)["what"], self.last(B)["what"]), ("abort", "abort"))
        self.assertIsNone(self.desk.get("run"))

    # Leaving --------------------------------------------------------------------------

    async def test_a_player_who_leaves_while_a_challenge_is_open_tells_the_other(self):
        await self.say(A, what="challenge")
        await self.desk.left("run", A, B)
        self.assertEqual(self.last(B)["what"], "cancelled")
        await self.say(A, what="challenge")
        await self.desk.left("run", B, A)
        self.assertEqual(self.last(A)["what"], "declined")

    async def test_a_player_who_leaves_a_battle_ends_it_for_the_other_unless_the_other_is_done(self):
        await self.started()
        await self.desk.left("run", A, B)
        self.assertEqual(self.last(B)["what"], "abort")
        self.assertIn("left", self.last(B)["why"])
        self.assertIsNone(self.desk.get("run"))
        battle = await self.started()
        await self.say(B, what="over", battle=battle)
        before = len(self.told(B))
        await self.desk.left("run", A, B)
        self.assertEqual(len(self.told(B)), before)
        battle = await self.started()
        await self.say(A, what="over", battle=battle)
        before = len(self.told(B))
        await self.desk.left("run", A, B)
        self.assertEqual(len(self.told(B)), before)  # A had its result: B's game ends on its own
        self.assertIsNone(self.desk.get("run"))

    async def test_nothing_is_kept_of_the_parties_once_the_battle_has_begun(self):
        await self.started()
        battle = self.desk.get("run")
        self.assertEqual((battle.party, battle.trainer), ({}, {}))


if __name__ == "__main__":
    unittest.main()
