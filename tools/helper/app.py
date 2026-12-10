"""The helper's loop: read the game now and then, send what changed, and say in plain words what it is doing.

Nothing here runs per frame. It wakes about four times a second to compare the clock, reads the save once a second and the player's position twice a second
(only when it moved, else every few seconds, as the Lua script does), and sleeps in between, so it cannot make the game stutter.
"""

from __future__ import annotations

import json
import time
from typing import Callable

from .reader import Reader
from .uplink import PositionSender, Sync, Unpaired

SNAPSHOT_EVERY_SECONDS = 1.0
POSITION_EVERY_SECONDS = 0.5
SAME_POSITION_EVERY_SECONDS = 4.0
LOOP_SLEEP_SECONDS = 0.25


def trainer_name(text: str) -> str | None:
    """The player's name from a snapshot, for the status line (the site decodes the rest)."""
    try:
        from tracker import pk4

        return pk4.decode_string(bytes.fromhex(json.loads(text)["trainer"])[:16]) or None
    except Exception:
        return None


class Helper:
    def __init__(self, reader: Reader, sync: Sync, positions: PositionSender, clock: Callable[[], float] = time.monotonic) -> None:
        self.reader, self.sync, self.positions, self._clock = reader, sync, positions, clock
        self.reading = None
        self._last_snapshot = -float("inf")
        self._last_position = -float("inf")
        self._last_position_sent = -float("inf")
        self._last_position_text: str | None = None
        self.last_position: str | None = None

    def step(self) -> None:
        """One pass of the loop. Raises Unpaired if the site no longer knows this helper."""
        now = self._clock()
        if self.reader.ram is None:
            self.reader.attach()
        if self.reader.ram is not None and now - self._last_snapshot >= SNAPSHOT_EVERY_SECONDS:
            self._last_snapshot = now
            reading = self.reader.snapshot()
            if reading.state == "no_emulator":
                self.reading = None
            elif reading.state != "torn" and reading.text is not None:
                self.reading = reading
                self.sync.observe(reading.text)
        if self.reader.ram is not None and now - self._last_position >= POSITION_EVERY_SECONDS:
            self._last_position = now
            text = self.reader.position()
            if text and (text != self._last_position_text or now - self._last_position_sent >= SAME_POSITION_EVERY_SECONDS):
                self._last_position_text, self._last_position_sent = text, now
                self.last_position = text
                self.positions.add(text)
        self.sync.tick()
        if self.positions.unpaired:
            raise Unpaired("This helper was removed on the site.", 401)

    def status(self) -> str:
        """What the helper is doing, in plain words (the tray icon and the console show it)."""
        if self.sync.problem:
            return self.sync.problem
        if self.reader.ram is None:
            return "Looking for DeSmuME. Is it open with your game loaded?"
        reading = self.reading
        if reading is None:
            return "Looking for DeSmuME. Is it open with your game loaded?"
        if reading.state == "wrong_game":
            return f"This game ({reading.game_code}) is not one the helper can read yet."
        if reading.state == "no_save":
            return "Found your game. Waiting for a save to load."
        name = trainer_name(reading.text) if reading.text else None
        return f"Reading {name}'s game." if name else "Reading your game."

    def run(self, say: Callable[[str], None] = print, sleep: Callable[[float], None] = time.sleep, stop: Callable[[], bool] = lambda: False) -> None:
        """Runs until `stop()` or Ctrl+C. Says the status whenever it changes."""
        said = None
        while not stop():
            self.step()
            line = self.status()
            if line != said:
                said = line
                say(line)
            sleep(LOOP_SLEEP_SECONDS)
