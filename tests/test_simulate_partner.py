"""The partner simulator's path code (tools/simulate_partner.py) and the shared position check, on a small made-up pack: a town with a building whose door leads to a
ground floor with stairs to a second floor. They check the walk, not that the preview shows it (that is looked at in a browser).

Run with: .venv/Scripts/python -X utf8 -m unittest tests.test_simulate_partner
"""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import simulate_partner as sim  # noqa: E402
from tracker.service import parse_position  # noqa: E402

# Squares are 8 tiles across. Town A fills square (0, 0) and Route B square (1, 0); the overworld origin is (0, 100) as Platinum's is (0, 160).
# Maps: 0 is Town A outdoors, 1 is Route B outdoors, 2 is the house's ground floor, 3 its upper floor.
PACK = {
    "square": 8,
    "origin": [0, 100],
    "areas": [
        {"id": 1, "name": "Town A", "at": [4, 4], "squares": [[0, 0]]},
        {"id": 2, "name": "Route B", "at": [12, 4], "squares": [[1, 0]]},
        {"id": 3, "name": "Pokémon Center", "at": [6, 6], "squares": []},
    ],
    "maps": [[1, 1], [2, 1], [1, 0], [1, 0]],
    "buildings": [{"id": 10, "area": 1, "name": "House", "doors": [[2, 6, 2, 3, 9]]}],
    "submaps": [
        {"id": 2, "area": 1, "name": "House 1F", "w": 1, "h": 1, "box": [1, 1, 9, 9], "doors": [[4, 9, 0], [7, 2, 3, 7, 3]]},
        {"id": 3, "area": 1, "name": "House 2F", "w": 1, "h": 1, "box": [1, 1, 9, 9], "doors": [[7, 3, 2, 7, 2]]},
    ],
}


class WalkTests(unittest.TestCase):
    def test_a_walk_is_whole_tiles_one_at_a_time_and_ends_on_the_target(self):
        for start, end in [((0, 0), (5, 3)), ((4, 4), (4, 9)), ((9, 2), (1, 2)), ((3, 3), (3, 3)), ((7, 7), (2, 0))]:
            tiles = sim.walk(start, end)
            before = start
            for tile in tiles:
                self.assertEqual(abs(tile[0] - before[0]) + abs(tile[1] - before[1]), 1, (start, end, tiles))
                before = tile
            self.assertEqual(before, end)
            self.assertEqual(len(tiles), abs(end[0] - start[0]) + abs(end[1] - start[1]))

    def test_a_walk_goes_the_longer_way_first_and_turns_once_at_most(self):
        # As a player walks: along the longer way to the end of it, then the other. Every straight run is whole steps the same way, so a marker sampled twice a second
        # moves the same distance each time along it (a staircase of single steps made the steps long and short in turn).
        for start, end in [((0, 0), (8, 2)), ((0, 0), (3, 9)), ((10, 10), (0, 7)), ((5, 5), (5, 0))]:
            tiles = [start] + sim.walk(start, end)
            turns = sum(1 for a, b, c in zip(tiles, tiles[1:], tiles[2:]) if (b[0] - a[0], b[1] - a[1]) != (c[0] - b[0], c[1] - b[1]))
            self.assertLessEqual(turns, 1, (start, end))
            first_way = (tiles[1][0] - tiles[0][0], tiles[1][1] - tiles[0][1])
            self.assertEqual(abs(first_way[0]) == 1, abs(end[0] - start[0]) >= abs(end[1] - start[1]), (start, end))

    def test_the_way_a_step_faces(self):
        self.assertEqual([sim.facing_of((1, 1), after) for after in [(1, 0), (1, 2), (0, 1), (2, 1)]], [sim.NORTH, sim.SOUTH, sim.WEST, sim.EAST])


class TourTests(unittest.TestCase):
    def setUp(self):
        self.course = sim.Course(PACK)

    def test_the_partner_appears_at_the_first_place_in_the_game_s_own_numbers(self):
        steps = sim.tour(self.course, ["Town A"], speed=4, hold=3)
        self.assertEqual(len(steps), 1)
        # Outdoors the game's tile is the pack's plus the origin; the map is the town's.
        self.assertEqual((steps[0].map, steps[0].x, steps[0].z, steps[0].seconds), (0, 4, 104, 3))

    def test_the_map_follows_the_ground_under_the_walker(self):
        steps = sim.tour(self.course, ["Town A", "Route B"], speed=4, hold=1)
        self.assertEqual(steps[0].map, 0)
        self.assertEqual(steps[-1].map, 1)
        # The step that is first on the route's square is the first with its map; none goes back.
        maps = [step.map for step in steps]
        self.assertEqual(maps, sorted(maps))
        first_on_route = maps.index(1)
        self.assertEqual(steps[first_on_route].x // 8, 1)
        # Every step is one tile from the last, and they take one over the speed each, the last (the stop) as long as the hold.
        for before, after in zip(steps, steps[1:]):
            self.assertEqual(abs(after.x - before.x) + abs(after.z - before.z), 1)
        self.assertEqual([step.seconds for step in steps[:-1]][1:], [0.25] * (len(steps) - 2))
        self.assertEqual(steps[-1].seconds, 1)

    def test_a_room_is_entered_by_the_building_s_door_and_left_by_the_same(self):
        steps = sim.tour(self.course, ["Town A:House 1F"], speed=4, hold=2)
        maps = [step.map for step in steps]
        # Outdoors (the town's map), then inside the ground floor, then outdoors again at the door.
        self.assertEqual(maps[0], 0)
        self.assertIn(2, maps)
        self.assertEqual(maps[-1], 0)
        entered = maps.index(2)
        self.assertEqual((steps[entered].x, steps[entered].z), (3, 9))  # the tile the door lands on
        # It leaves by the door that leads out (its tile is not the one it arrived on), and reaches it.
        self.assertIn((4, 9), [(step.x, step.z) for step in steps if step.map == 2])
        self.assertEqual((steps[-1].x, steps[-1].z), (2, 6 + 100))  # the door, on the overworld, in the game's tiles
        # It stays where it was sent for the hold, in the middle of the room.
        held = [step for step in steps if step.seconds == 2 and step.map == 2]
        self.assertEqual(len(held), 1)
        self.assertEqual((held[0].x, held[0].z), (5, 5))

    def test_a_room_behind_another_is_reached_through_the_stairs_and_left_back_down_them(self):
        steps = sim.tour(self.course, ["Town A:House 2F"], speed=4, hold=2)
        maps = [step.map for step in steps]
        self.assertEqual([m for i, m in enumerate(maps) if i == 0 or m != maps[i - 1]], [0, 2, 3, 2, 0])
        upstairs = maps.index(3)
        self.assertEqual((steps[upstairs].x, steps[upstairs].z), (7, 3))  # where the stairs land
        # Every step inside moves a tile or changes room, never jumps.
        for before, after in zip(steps, steps[1:]):
            if before.map == after.map and before.map in (2, 3):
                self.assertEqual(abs(after.x - before.x) + abs(after.z - before.z), 1)

    def test_it_says_what_it_is_doing(self):
        notes = [step.note for step in sim.tour(self.course, ["Town A", "Town A:House 1F"]) if step.note]
        self.assertTrue(any("Walking to Town A" in note for note in notes))
        self.assertTrue(any("Going in" in note for note in notes))
        self.assertTrue(any("Back outside" in note for note in notes))

    def test_names_need_no_capitals_or_marks_and_a_wrong_one_says_what_it_might_be(self):
        self.assertEqual(self.course.place("town a")["id"], 1)
        self.assertEqual(self.course.place("pokemon center")["id"], 3)
        with self.assertRaises(sim.UnknownPlace) as error:
            self.course.place("Town B")
        self.assertIn("Town A", str(error.exception))
        with self.assertRaises(sim.UnknownPlace) as error:
            sim.tour(self.course, ["Town A:Attic"])
        self.assertIn("House 1F", str(error.exception))

    def test_a_place_with_no_door_to_the_room_is_said_so(self):
        pack = {**PACK, "buildings": []}
        with self.assertRaises(sim.UnknownPlace):
            sim.tour(sim.Course(pack), ["Town A:House 1F"])

    def test_the_timeline_says_when_each_step_begins_and_which_one_a_moment_is_in(self):
        steps = sim.tour(self.course, ["Town A", "Route B"], speed=4, hold=2)
        starts, total = sim.timeline(steps)
        self.assertEqual(starts[0], 0)
        self.assertAlmostEqual(total, sum(step.seconds for step in steps))
        self.assertEqual(sim.at_time(steps, starts, 0), 0)
        self.assertEqual(sim.at_time(steps, starts, total + 5), len(steps) - 1)
        self.assertEqual(sim.at_time(steps, starts, starts[3] + 0.01), 3)

    def test_where_it_may_talk_to(self):
        self.assertEqual(sim.only_this_computer("http://127.0.0.1:8790/"), "http://127.0.0.1:8790")
        self.assertEqual(sim.only_this_computer("http://localhost:8790"), "http://localhost:8790")
        for elsewhere in ("https://thesoullinktracker.com", "http://192.168.1.5:8790"):
            with self.assertRaises(SystemExit):
                sim.only_this_computer(elsewhere)


class PositionTests(unittest.TestCase):
    """The check the real server's /api/position and the preview's simulator share."""

    def test_a_position_is_a_map_and_two_tiles_in_range(self):
        self.assertEqual(parse_position({"map": 3, "x": 160, "z": 610}), {"map": 3, "x": 160, "z": 610, "facing": 0})
        self.assertEqual(parse_position({"map": "3", "x": 1, "z": 2, "facing": 3})["facing"], 3)

    def test_anything_else_is_refused(self):
        for nonsense in ({"map": 1024, "x": 0, "z": 0}, {"map": 0, "x": 4096, "z": 0}, {"map": 0, "x": 0, "z": -1}, {"map": 1, "x": 2},
                         {"map": "a", "x": 1, "z": 2}, [], None, 5, "text"):
            with self.assertRaises((ValueError, KeyError, TypeError, AttributeError)):
                parse_position(nonsense)


if __name__ == "__main__":
    unittest.main()
