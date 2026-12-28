"""The live rooms (tracker/rooms.py): what a page may say, how fast, and who is told when someone connects, leaves or moves."""

import asyncio
import json
import unittest

from tracker.rooms import MAX_MESSAGE_BYTES, Rate, RoomHub, parse_message, position_message, presence_message, welcome_message


class FakeSocket:
    def __init__(self, fail=False):
        self.sent = []
        self.fail = fail

    async def send_text(self, data):
        if self.fail:
            raise RuntimeError("closing")
        self.sent.append(json.loads(data))


class MessageTests(unittest.TestCase):
    def test_a_position_is_taken_as_the_server_takes_one(self):
        self.assertEqual(parse_message('{"t":"pos","map":3,"x":174,"z":777,"facing":1}'), {"t": "pos", "map": 3, "x": 174, "z": 777, "facing": 1})
        # The facing is optional, as the reader's is; anything else the page adds is left out.
        self.assertEqual(parse_message('{"t":"pos","map":3,"x":1,"z":2,"extra":"x"}'), {"t": "pos", "map": 3, "x": 1, "z": 2, "facing": 0})

    def test_how_the_player_travels_is_passed_on_when_it_is_a_small_number(self):
        # 0 walking, 1 on the bike, 2 surfing: the partner's page hides a Pokemon that follows when it is not 0.
        self.assertEqual(parse_message('{"t":"pos","map":3,"x":1,"z":2,"state":2}'), {"t": "pos", "map": 3, "x": 1, "z": 2, "facing": 0, "state": 2})
        for bad in ('"x"', "64", "-1", "1.5", "true", "null"):
            self.assertNotIn("state", parse_message('{"t":"pos","map":3,"x":1,"z":2,"state":' + bad + '}'), bad)
        self.assertEqual(json.loads(position_message({"map": 3, "x": 1, "z": 2, "facing": 0, "state": 1}))["state"], 1)
        self.assertNotIn("state", json.loads(position_message({"map": 3, "x": 1, "z": 2, "facing": 0, "state": None})))

    def test_where_a_player_is_between_tiles_and_when_is_passed_on_and_nothing_else_odd(self):
        said = parse_message('{"t":"pos","map":3,"x":1,"z":2,"fx":1.25,"fz":2,"ms":123456,"f":7777}')
        self.assertEqual((said["fx"], said["fz"], said["ms"], said["f"]), (1.25, 2.0, 123456, 7777))
        sent = position_message(said)
        for piece in ('"fx":1.25', '"fz":2.0', '"ms":123456', '"f":7777'):
            self.assertIn(piece, sent)
        for bad in ('"fx":-1', '"fx":1e9', '"fx":"1"', '"fx":true', '"ms":1.5', '"ms":-3', '"f":"x"'):
            name = bad.split(":")[0].strip('"')
            self.assertNotIn(name, parse_message('{"t":"pos","map":3,"x":1,"z":2,' + bad + '}'), bad)

    def test_that_the_player_has_gone_into_a_door_is_passed_on_as_a_0_or_a_1(self):
        # The game hides the player's figure on a door's tile: the partner's page takes the Pokemon that follows them in after them.
        said = parse_message('{"t":"pos","map":3,"x":1,"z":2,"hid":1}')
        self.assertEqual(said["hid"], 1)
        self.assertEqual(json.loads(position_message(said))["hid"], 1)
        self.assertEqual(parse_message('{"t":"pos","map":3,"x":1,"z":2,"hid":0}')["hid"], 0)
        for bad in ("2", "-1", "1.0", "true", '"1"', "null"):
            self.assertNotIn("hid", parse_message('{"t":"pos","map":3,"x":1,"z":2,"hid":' + bad + '}'), bad)
        self.assertNotIn("hid", json.loads(position_message({"map": 3, "x": 1, "z": 2, "facing": 0, "hid": None})))

    def test_how_high_the_player_stands_is_passed_on_as_a_small_number(self):
        said = parse_message('{"t":"pos","map":3,"x":1,"z":2,"hy":8.456}')
        self.assertEqual(said["hy"], 8.46)
        self.assertEqual(json.loads(position_message(said))["hy"], 8.46)
        self.assertEqual(parse_message('{"t":"pos","map":3,"x":1,"z":2,"hy":0}')["hy"], 0.0)
        for bad in ('"1"', "true", "null", "1e9", "-5000"):
            self.assertNotIn("hy", parse_message('{"t":"pos","map":3,"x":1,"z":2,"hy":' + bad + '}'), bad)

    def test_a_ping_is_a_ping(self):
        self.assertEqual(parse_message('{"t":"ping","more":1}'), {"t": "ping"})

    def test_anything_else_is_refused(self):
        for text in ("", "nope", "[]", "3", '{"t":"unknown"}', '{"t":"pos"}', '{"t":"pos","map":"a","x":1,"z":1}', '{"t":"pos","map":5000,"x":1,"z":1}',
                     '{"t":"pos","map":3,"x":-1,"z":1}', '{"t":"pos","map":3,"x":1,"z":99999}', "[" * 100000, '{"t":"pos","map":3,"x":1,"z":1,"pad":"' + "x" * MAX_MESSAGE_BYTES + '"}'):
            self.assertIsNone(parse_message(text), text[:40])

    def test_what_is_sent_on_is_small_and_complete(self):
        self.assertEqual(json.loads(position_message({"map": 3, "x": 1, "z": 2, "facing": 3, "secret": "no"})), {"t": "pos", "map": 3, "x": 1, "z": 2, "facing": 3})
        self.assertEqual(json.loads(presence_message(True)), {"t": "presence", "online": True})
        self.assertEqual(json.loads(welcome_message(False, None)), {"t": "welcome", "online": False, "pos": None})
        self.assertEqual(json.loads(welcome_message(True, {"map": 3, "x": 1, "z": 2, "facing": 0}))["pos"]["x"], 1)


class LookTests(unittest.TestCase):
    def test_a_look_at_the_partners_party_is_asked_for_and_shown(self):
        self.assertEqual(parse_message('{"t":"look","what":"ask"}'), {"t": "look", "what": "ask"})
        party = "01" + "ab" * 236
        self.assertEqual(parse_message('{"t":"look","what":"show","party":"' + party.upper() + '"}'), {"t": "look", "what": "show", "party": party})
        self.assertEqual(parse_message('{"t":"look","what":"none","why":"in a battle"}'), {"t": "look", "what": "none", "why": "in a battle"})

    def test_a_party_is_the_only_big_message_and_only_hex(self):
        full = "06" + "ab" * (6 * 236)
        self.assertEqual(parse_message('{"t":"look","what":"show","party":"' + full + '"}')["party"], full)
        for text in ('{"t":"look","what":"show","party":"' + full + 'aa"}',  # one byte more than six Pokemon
                     '{"t":"look","what":"show","party":"abc"}',  # odd
                     '{"t":"look","what":"show","party":"zz"}',  # not hex
                     '{"t":"look","what":"show","party":""}',
                     '{"t":"look","what":"show"}',
                     '{"t":"look","what":"none","why":"' + "x" * 200 + '"}',
                     '{"t":"look","what":"steal"}',
                     '{"t":"pos","map":3,"x":1,"z":1,"pad":"' + "x" * 600 + '"}'):  # other messages stay small
            self.assertIsNone(parse_message(text), text[:50])


class BattleMessageTests(unittest.TestCase):
    PARTY = "06" + "ab" * (6 * 236)
    TRAINER = "cd" * 32

    def test_a_challenge_and_an_acceptance_carry_a_party_and_a_trainer_block(self):
        text = json.dumps({"t": "battle", "what": "challenge", "party": self.PARTY.upper(), "trainer": self.TRAINER})
        self.assertGreater(len(text), MAX_MESSAGE_BYTES)  # the one kind of battle message that is big
        self.assertEqual(parse_message(text), {"t": "battle", "what": "challenge", "party": self.PARTY, "trainer": self.TRAINER})
        accepted = parse_message(json.dumps({"t": "battle", "what": "accept", "party": self.PARTY, "trainer": self.TRAINER, "battle": 4}))
        self.assertEqual(accepted["battle"], 4)
        self.assertNotIn("battle", parse_message(json.dumps({"t": "battle", "what": "accept", "party": self.PARTY, "trainer": self.TRAINER, "battle": -1})))

    def test_a_party_that_is_too_big_or_not_hex_and_a_trainer_that_is_not_32_bytes_are_refused(self):
        for party, trainer in [(self.PARTY + "aa", self.TRAINER), ("zz", self.TRAINER), ("abc", self.TRAINER), ("", self.TRAINER), (self.PARTY, "cd" * 31), (self.PARTY, "zz" * 32), (5, self.TRAINER), (self.PARTY, None)]:
            self.assertIsNone(parse_message(json.dumps({"t": "battle", "what": "challenge", "party": party, "trainer": trainer})), (str(party)[:10], str(trainer)[:10]))

    def test_the_small_steps(self):
        self.assertEqual(parse_message('{"t":"battle","what":"decline"}'), {"t": "battle", "what": "decline"})
        self.assertEqual(parse_message('{"t":"battle","what":"cancel"}'), {"t": "battle", "what": "cancel"})
        self.assertEqual(parse_message('{"t":"battle","what":"answer","battle":2,"ask":5,"word":255}'), {"t": "battle", "what": "answer", "battle": 2, "ask": 5, "word": 255})
        self.assertEqual(parse_message('{"t":"battle","what":"check","battle":2,"battler":1,"ask":0,"hash":4294967295}')["hash"], 4294967295)
        self.assertEqual(parse_message('{"t":"battle","what":"over","battle":2,"result":1}'), {"t": "battle", "what": "over", "battle": 2})
        self.assertEqual(parse_message('{"t":"battle","what":"abort","battle":2,"why":"No."}'), {"t": "battle", "what": "abort", "battle": 2, "why": "No."})

    def test_a_number_out_of_its_range_or_of_the_wrong_kind_is_refused(self):
        for text in ('{"t":"battle","what":"answer","battle":2,"ask":5,"word":256}', '{"t":"battle","what":"answer","battle":2,"ask":-1,"word":1}', '{"t":"battle","what":"answer","battle":2,"ask":600,"word":1}',
                     '{"t":"battle","what":"answer","battle":2,"ask":1.5,"word":1}', '{"t":"battle","what":"answer","battle":"2","ask":1,"word":1}', '{"t":"battle","what":"answer","ask":1,"word":1}',
                     '{"t":"battle","what":"check","battle":2,"battler":2,"ask":0,"hash":1}', '{"t":"battle","what":"check","battle":2,"battler":true,"ask":0,"hash":1}',
                     '{"t":"battle","what":"check","battle":2,"battler":0,"ask":0,"hash":4294967296}', '{"t":"battle","what":"abort","battle":2,"why":"' + "x" * 200 + '"}',
                     '{"t":"battle","what":"steal","battle":2}', '{"t":"battle"}'):
            self.assertIsNone(parse_message(text), text)

    def test_the_other_kinds_of_message_stay_small(self):
        big = json.dumps({"t": "battle", "what": "answer", "battle": 1, "ask": 1, "word": 1, "pad": "x" * 600})
        self.assertIsNone(parse_message(big))


class RateTests(unittest.TestCase):
    def test_a_page_that_talks_too_much_is_held_to_a_limit_that_renews(self):
        now = [0.0]
        rate = Rate(3, lambda: now[0])
        self.assertEqual([rate.allow() for _ in range(5)], [True, True, True, False, False])
        now[0] = 1.2
        self.assertTrue(rate.allow())


class HubTests(unittest.IsolatedAsyncioTestCase):
    async def test_the_partner_hears_when_a_player_arrives_and_leaves(self):
        hub = RoomHub()
        theirs, mine = FakeSocket(), FakeSocket()
        await hub.join("run/b", "run/a", theirs)
        self.assertTrue(hub.online("run/b"))
        self.assertFalse(hub.online("run/a"))
        await hub.join("run/a", "run/b", mine)
        self.assertEqual(theirs.sent, [{"t": "presence", "online": True}])
        self.assertEqual(mine.sent, [])  # nobody is told of their own arrival
        await hub.leave("run/a", "run/b", mine)
        self.assertEqual(theirs.sent[-1], {"t": "presence", "online": False})
        self.assertFalse(hub.online("run/a"))

    async def test_a_second_page_is_not_news_and_the_player_stays_online_until_the_last_goes(self):
        hub = RoomHub()
        theirs, one, two = FakeSocket(), FakeSocket(), FakeSocket()
        await hub.join("run/b", "run/a", theirs)
        await hub.join("run/a", "run/b", one)
        await hub.join("run/a", "run/b", two)
        self.assertEqual(len(theirs.sent), 1)
        await hub.leave("run/a", "run/b", one)
        self.assertTrue(hub.online("run/a"))
        self.assertEqual(len(theirs.sent), 1)
        await hub.leave("run/a", "run/b", two)
        self.assertEqual(theirs.sent[-1], {"t": "presence", "online": False})

    async def test_a_message_reaches_each_page_of_the_partner_and_a_dead_one_is_dropped(self):
        hub = RoomHub()
        good, dead = FakeSocket(), FakeSocket(fail=True)
        await hub.join("run/b", None, good)
        await hub.join("run/b", None, dead)
        await hub.tell("run/b", position_message({"map": 1, "x": 2, "z": 3, "facing": 0}))
        self.assertEqual(good.sent[-1]["x"], 2)
        await hub.tell("run/b", presence_message(True))
        self.assertEqual(len(good.sent), 2)
        await hub.leave("run/b", None, good)
        self.assertFalse(hub.online("run/b"))

    async def test_telling_nobody_is_fine(self):
        await RoomHub().tell("run/none", "x")
        await RoomHub().tell(None, "x")


if __name__ == "__main__":
    unittest.main()
