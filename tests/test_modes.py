"""A run's mode: a Nuzlocke on one's own, or a Soul Link of two (tracker/catalogue.py), and what each keeps."""

from __future__ import annotations

import copy
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi import HTTPException  # noqa: E402

from tracker.accounts import AccountError, Accounts  # noqa: E402
from tracker.catalogue import catalogue, max_players, mode_of, playable_games  # noqa: E402
from tracker.discord import Identity  # noqa: E402
from tracker.runview import RunViews  # noqa: E402
from tracker.service import Trackers  # noqa: E402
from tracker.storage import MemoryStore  # noqa: E402

KEY_A, KEY_B = "0a0a0a0a-1b1b1b1b", "0c0c0c0c-1d1d1d1d"
_MISSING = object()


class FakeDatabase:
    """Collections that are never filled: a game's pack and the like are simply not there."""

    def __getitem__(self, name):
        return self

    def find_one(self, *args, **kwargs):
        return None


class FakeExtras:
    """Just enough of the collection a run's extras live in: find by id, and update_one with $set, $unset, $pull and $addToSet on dotted names."""

    def __init__(self):
        self.docs: dict[str, dict] = {}
        self.database = FakeDatabase()

    def find_one(self, query, *args, **kwargs):
        return copy.deepcopy(self.docs.get(query["_id"]))

    def insert(self, doc):
        self.docs[doc["_id"]] = copy.deepcopy(doc)

    @staticmethod
    def _walk(doc, path, make=False):
        *parents, last = path.split(".")
        for part in parents:
            if part not in doc:
                if not make:
                    return None, last
                doc[part] = {}
            doc = doc[part]
        return doc, last

    def update_one(self, query, update, upsert=False):
        doc = self.docs.get(query["_id"])
        if doc is None:
            if not upsert:
                return
            doc = self.docs[query["_id"]] = {"_id": query["_id"]}
        for path, condition in query.items():
            if path != "_id" and condition == {"$exists": False}:
                parent, last = self._walk(doc, path)
                if parent is not None and last in parent:
                    return
        for path, value in update.get("$set", {}).items():
            parent, last = self._walk(doc, path, make=True)
            parent[last] = copy.deepcopy(value)
        for path in update.get("$unset", {}):
            parent, last = self._walk(doc, path)
            if parent is not None:
                parent.pop(last, None)
        for path, value in update.get("$pull", {}).items():
            parent, last = self._walk(doc, path)
            if parent is not None and last in parent:
                parent[last] = [one for one in parent[last] if one != value]
        for path, value in update.get("$addToSet", {}).items():
            parent, last = self._walk(doc, path, make=True)
            if value not in parent.setdefault(last, []):
                parent[last].append(value)


def mon(key, hp, location="party", **more):
    return {"key": key, "species_id": 387, "species": "Turtwig", "nickname": "Sprout", "level": 10, "is_egg": False, "location": location,
            "hp": hp, "max_hp": 30, "box": None, "slot": 1, **more}


class ModeTests(unittest.TestCase):
    def setUp(self):
        self.store = MemoryStore()
        self.accounts = Accounts(self.store)
        self.tokens: dict[str, str] = {}

    def sign_in(self, number, name="Player"):
        token = self.accounts.sign_in(Identity(str(number), name, None))
        player = self.accounts.player(token)
        self.tokens[player.user["_id"]] = token
        return token, player

    def made(self, player, name="Run", **options):
        self.accounts.create_run(player, name, **options)
        return self.accounts.player(self.tokens[player.user["_id"]]).run

    # What can be made --------------------------------------------------

    def test_a_run_made_with_no_mode_is_a_soul_link_on_platinum(self):
        # A page that was open before modes existed sends neither.
        _, player = self.sign_in(1)
        run = self.made(player)
        self.assertEqual((mode_of(run), run["game"]), ("soullink", "platinum"))

    def test_a_run_made_before_modes_existed_reads_as_a_soul_link(self):
        self.assertEqual(mode_of({"members": ["a"]}), "soullink")
        self.assertEqual(max_players({"members": ["a"]}), 2)
        self.assertEqual(mode_of({"mode": "something-new"}), "soullink")

    def test_the_mode_and_the_game_are_checked(self):
        _, player = self.sign_in(1)
        with self.assertRaises(AccountError):
            self.accounts.create_run(player, "Run", mode="hardcore")
        with self.assertRaises(AccountError):
            self.accounts.create_run(player, "Run", game="diamond")  # listed, but not built
        with self.assertRaises(AccountError):
            self.accounts.create_run(player, "Run", game="no-such-game")
        self.assertEqual(self.store.runs, {})

    def test_every_game_a_run_may_be_made_on_is_in_the_catalogue_and_built(self):
        listed = {one["id"]: one["status"] for one in catalogue()["games"]}
        self.assertEqual(playable_games(), ["platinum"])
        self.assertTrue(all(listed[one] == "playable" for one in playable_games()))
        # Each hack names a game that is listed.
        self.assertTrue(all(one["base"] in listed for one in catalogue()["hacks"]))

    # A Nuzlocke has one player -----------------------------------------

    def test_a_nuzlocke_has_no_invite_and_the_page_is_told_its_mode(self):
        token, player = self.sign_in(1, "Ash")
        run = self.made(player, mode="nuzlocke")
        described = self.accounts.describe(self.accounts.player(token))
        self.assertEqual((described["run"]["mode"], described["run"]["game"]), ("nuzlocke", "platinum"))
        self.assertIsNone(described["run"]["invite"])
        # It still has a code in the database (the index on codes is unique), which is not shown.
        self.assertTrue(run["invite"])

    def test_nobody_can_join_a_nuzlocke_by_its_code(self):
        _, owner = self.sign_in(1, "Ash")
        run = self.made(owner, mode="nuzlocke")
        _, other = self.sign_in(2, "Misty")
        # The answer is the one for a code that does not exist, so a Nuzlocke's name and owner are not given away.
        for ask in (self.accounts.join_run, self.accounts.peek_invite):
            with self.assertRaises(AccountError) as refused:
                ask(other, run["invite"])
            self.assertEqual(refused.exception.status, 404)
        self.assertEqual(self.store.runs[run["_id"]]["members"], [owner.user["_id"]])

    def test_a_soul_link_still_takes_a_partner_and_is_then_full(self):
        token, owner = self.sign_in(1, "Ash")
        run = self.made(owner, mode="soullink")
        self.assertEqual(self.accounts.describe(self.accounts.player(token))["run"]["invite"], run["invite"])
        _, other = self.sign_in(2, "Misty")
        self.assertEqual(self.accounts.peek_invite(other, run["invite"])["mode"], "soullink")
        self.accounts.join_run(other, run["invite"])
        _, third = self.sign_in(3, "Brock")
        with self.assertRaises(AccountError):
            self.accounts.join_run(third, run["invite"])

    def test_the_export_says_each_runs_mode(self):
        _, player = self.sign_in(1)
        self.made(player, "Solo", mode="nuzlocke")
        self.assertEqual([one["mode"] for one in self.accounts.export_account(player)["runs"]], ["nuzlocke"])


class SoloFallTests(unittest.TestCase):
    def setUp(self):
        self.store = MemoryStore()
        self.store.extras = FakeExtras()
        self.accounts = Accounts(self.store)
        self.views = RunViews(self.store, self.accounts, Trackers(self.store), live_status=False)
        token = self.accounts.sign_in(Identity("1", "Ash", None))
        self.accounts.create_run(self.accounts.player(token), "Solo", mode="nuzlocke")
        self.player = self.accounts.player(token)
        self.run_id = self.player.run["_id"]
        self.store.extras.insert({"_id": self.run_id, "rulesSet": True, "rules": {}, "fallen": {}, "dismissed": []})

    def save(self, *mons):
        self.store.save({"_id": f"{self.player.tracking_key}-save", "owner": self.player.tracking_key, "trainer": None,
                         "pokemon": {one["key"]: one for one in mons}})

    def read(self):
        return self.views.read(self.player)

    def test_the_view_says_the_mode_and_has_no_partner_data(self):
        self.save(mon(KEY_A, 20))
        data = self.read()
        self.assertEqual(data["run"]["mode"], "nuzlocke")
        self.assertEqual((data["links"], data["fallen"]), ([], []))
        self.assertEqual(data["runs"][0]["mode"], "nuzlocke")
        self.assertEqual(data["runs"][0]["partner"], "")

    def test_a_pokemon_that_faints_is_remembered_as_it_was(self):
        self.save(mon(KEY_A, 20), mon(KEY_B, 0, nickname="Pip"))
        fallen = self.read()["fallen"]
        self.assertEqual([one["id"] for one in fallen], [KEY_B])
        self.assertEqual((fallen[0]["mon"]["nickname"], fallen[0]["mon"]["hp"]), ("Pip", 0))
        # It stays recorded after the player releases it, and is not recorded twice.
        self.save(mon(KEY_A, 20))
        self.assertEqual([one["id"] for one in self.read()["fallen"]], [KEY_B])
        self.assertEqual(self.read()["fallen"][0]["mon"]["nickname"], "Pip")

    def test_a_faint_before_a_second_catch_does_not_count(self):
        self.save(mon(KEY_A, 0))
        self.assertEqual(self.read()["fallen"], [])
        # Once there is a second Pokémon, the same faint counts.
        self.save(mon(KEY_A, 0), mon(KEY_B, 12))
        self.assertEqual([one["id"] for one in self.read()["fallen"]], [KEY_A])

    def test_nothing_is_marked_when_the_rule_is_off_or_the_rules_are_not_agreed(self):
        self.save(mon(KEY_A, 20), mon(KEY_B, 0))
        self.store.extras.docs[self.run_id]["rules"] = {"autoFall": False}
        self.assertEqual(self.read()["fallen"], [])
        self.store.extras.docs[self.run_id].update(rules={}, rulesSet=False)
        self.assertEqual(self.read()["fallen"], [])

    def test_a_player_can_mark_one_by_hand_and_take_it_back(self):
        self.store.extras.docs[self.run_id]["rules"] = {"autoFall": False}
        self.save(mon(KEY_A, 20), mon(KEY_B, 5))
        self.assertEqual(self.read()["fallen"], [])
        self.views.fall(self.player, KEY_B)
        self.assertEqual([one["id"] for one in self.read()["fallen"]], [KEY_B])
        self.views.revive(self.player, KEY_B)
        self.assertEqual(self.read()["fallen"], [])

    def test_a_faint_that_a_player_said_did_not_count_is_not_marked_again_until_it_is_up(self):
        self.save(mon(KEY_A, 20), mon(KEY_B, 0))
        self.assertEqual([one["id"] for one in self.read()["fallen"]], [KEY_B])
        self.views.revive(self.player, KEY_B)
        # Still down: it stays unmarked, however often the page asks.
        self.assertEqual((self.read()["fallen"], self.read()["fallen"]), ([], []))
        # Back on its feet, and the next faint counts again.
        self.save(mon(KEY_A, 20), mon(KEY_B, 9))
        self.read()
        self.save(mon(KEY_A, 20), mon(KEY_B, 0))
        self.assertEqual([one["id"] for one in self.read()["fallen"]], [KEY_B])

    def test_only_a_pokemon_in_the_players_own_save_can_be_marked(self):
        self.save(mon(KEY_A, 20))
        for bad in ("0c0c0c0c-1d1d1d1d", "x.y", "a" * 17):
            with self.assertRaises(HTTPException):
                self.views.fall(self.player, bad)
        with self.assertRaises(HTTPException):
            self.views.revive(self.player, "not.a.key")

    def test_a_nuzlocke_has_nothing_to_link_or_blame(self):
        self.save(mon(KEY_A, 20))
        for act in (lambda: self.views.link(self.player, KEY_A, KEY_B), lambda: self.views.unlink(self.player, "x"),
                    lambda: self.views.blame(self.player, KEY_A, "mine")):
            with self.assertRaises(HTTPException) as refused:
                act()
            self.assertEqual(refused.exception.status_code, 409)


class ExampleRunTests(unittest.TestCase):
    def test_each_example_has_an_invite_of_its_own(self):
        """The database keeps one run per invite code, so publishing the second example failed with a duplicate key when both shared one."""
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
        import publish_example

        ids = [example_id for _source, example_id, _players, _renames in publish_example.EXAMPLES]
        codes = [publish_example.INVITES[example_id] for example_id in ids]
        self.assertEqual(len(set(codes)), len(codes))


if __name__ == "__main__":
    unittest.main()
