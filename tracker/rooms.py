"""Live rooms: the players of a run who have their game open in the browser, and what they tell each other at the moment they say it.

The game player in a page keeps one WebSocket to the site while a game is being played. Through it a player's position goes to their partner at once (each step, a few dozen
bytes, instead of the partner asking twice a second), so the partner's figure in the game moves with no wait; and who is playing right now is known from who is connected.
Everything here is in memory and gone with the connection. Later messages (a look at the partner's party, a trade) go the same way.

The run is the room: the server decides from the sign-in who a socket belongs to and who their partner is, and a page can name nothing but what it says (a position).
"""

from __future__ import annotations

import json
import time
from collections import deque
from collections.abc import Callable
from typing import Protocol

from .service import parse_position

#: A position is about 50 bytes; anything bigger than this is not one of ours.
MAX_MESSAGE_BYTES = 512
#: A party shown to the partner (`look`) is up to six Pokémon of 236 bytes, as hex: about 2.9 kB. Nothing else is more than MAX_MESSAGE_BYTES.
MAX_LOOK_BYTES = 3200
#: What a party on the line is at most (a count, then up to six Pokémon of 236 bytes), as characters of hex.
LOOK_HEX_MAX = 2 * (1 + 6 * 236)
#: A page says where its player is up to about 22 times a second while they move (so that their walk can be played back smoothly); this leaves room and stops one that goes wrong.
MAX_MESSAGES_PER_SECOND = 40
#: A page that says nothing for this long (it pings every 20 seconds) is gone.
IDLE_SECONDS = 60.0


class Socket(Protocol):
    async def send_text(self, data: str) -> None: ...


class Rate:
    """Counts messages in the last second."""

    def __init__(self, limit: int = MAX_MESSAGES_PER_SECOND, clock: Callable[[], float] = time.monotonic) -> None:
        self._limit = limit
        self._clock = clock
        self._times: deque[float] = deque()

    def allow(self) -> bool:
        now = self._clock()
        while self._times and now - self._times[0] > 1.0:
            self._times.popleft()
        if len(self._times) >= self._limit:
            return False
        self._times.append(now)
        return True


def parse_message(text: str) -> dict | None:
    """What a page said, or None if it is not something this accepts: `{"t": "pos", map, x, z, facing}` (made into a plain position) or `{"t": "ping"}`."""
    if len(text) > MAX_LOOK_BYTES:
        return None
    try:
        data = json.loads(text)
    except (ValueError, RecursionError):
        return None
    if not isinstance(data, dict):
        return None
    kind = data.get("t")
    if kind == "look":
        return parse_look(data)
    # Everything else but a trade's offer (which carries a party Pokémon) is small.
    if len(text) > MAX_MESSAGE_BYTES and not (kind == "trade" and data.get("what") == "offer"):
        return None
    if kind == "ping":
        return {"t": "ping"}
    if kind == "pos":
        try:
            message = {"t": "pos", **parse_position(data)}
        except (ValueError, KeyError, TypeError, AttributeError):
            return None
        # What the player is doing (walking, on the bike, surfing...), if they say: the partner's page puts their Pokémon away while they ride or surf.
        state = data.get("state")
        if type(state) is int and 0 <= state < 64:
            message["state"] = state
        # The game has their figure hidden (it went into a door): the partner's Pokémon that follows them goes in after them.
        hid = data.get("hid")
        if type(hid) is int and hid in (0, 1):
            message["hid"] = hid
        # How high their figure stands (the game's own units: a stair or a ramp rises): the partner's page draws them at it, not at its own player's height.
        height = data.get("hy")
        if type(height) in (int, float) and -4096 <= height < 4096:
            message["hy"] = round(float(height), 2)
        # Where they are between the tiles, their page's clock and their game's frame, to play the walk back by: passed on to the partner, never stored.
        for name in ("fx", "fz"):
            value = data.get(name)
            if type(value) in (int, float) and 0 <= value < 4096:
                message[name] = round(float(value), 3)
        for name in ("ms", "f"):
            value = data.get(name)
            if type(value) is int and 0 <= value < 10**13:
                message[name] = value
        return message
    if kind == "trade":
        return parse_trade(data)
    return None


def _whole(value: object) -> bool:
    return type(value) is int and 0 <= value < 1_000_000_000


def parse_trade(data: dict) -> dict | None:
    """A trade step a page may take (tracker/trades.py): `offer` (a box Pokémon as hex, checked by the desk), `withdraw`, `confirm` (the two offers seen), `ready` and `done` (the
    trade's number and whether it worked, with a short reason). Anything else, or the wrong kind of value, is not accepted."""
    what = data.get("what")
    if what == "offer" and isinstance(data.get("mon"), str):
        # The party form and trainer block go along as they are (the desk checks them: tracker/trades.py read_extras).
        return {"t": "trade", "what": "offer", "mon": data["mon"], **{name: data[name] for name in ("party", "trainer") if isinstance(data.get(name), str)}}
    if what == "withdraw":
        return {"t": "trade", "what": "withdraw"}
    if what == "confirm" and _whole(data.get("mine")) and _whole(data.get("theirs")):
        return {"t": "trade", "what": "confirm", "mine": data["mine"], "theirs": data["theirs"]}
    if what in ("ready", "done") and _whole(data.get("trade")) and type(data.get("ok")) is bool:
        why = data.get("why", "")
        if not isinstance(why, str) or len(why) > 120:
            return None
        return {"t": "trade", "what": what, "trade": data["trade"], "ok": data["ok"], "why": why}
    return None


def parse_look(data: dict) -> dict | None:
    """A look at the partner's party (the game's own screens show it: web/src/emulator/partyView.ts): `ask` (show me yours), `show` (here is mine: a count and up to six Pokémon as hex, which
    the other page checks whole before it writes any of it into its game) or `none` (I cannot, with a short reason). The server passes it on and keeps nothing of it."""
    what = data.get("what")
    if what == "ask":
        return {"t": "look", "what": "ask"}
    if what == "show":
        party = data.get("party")
        if not isinstance(party, str) or not 0 < len(party) <= LOOK_HEX_MAX or len(party) % 2 or any(character not in "0123456789abcdefABCDEF" for character in party):
            return None
        return {"t": "look", "what": "show", "party": party.lower()}
    if what == "none":
        why = data.get("why", "")
        if not isinstance(why, str) or len(why) > 120:
            return None
        return {"t": "look", "what": "none", "why": why}
    return None


def position_message(position: dict) -> str:
    message = {"t": "pos", "map": position["map"], "x": position["x"], "z": position["z"], "facing": position["facing"]}
    for name in ("state", "hid", "hy", "fx", "fz", "ms", "f"):
        if position.get(name) is not None:
            message[name] = position[name]
    return json.dumps(message, separators=(",", ":"))


def presence_message(online: bool) -> str:
    return json.dumps({"t": "presence", "online": online}, separators=(",", ":"))


def welcome_message(partner_online: bool, position: dict | None) -> str:
    """The first thing a page is told: whether its partner is playing now, and where they are if it is known."""
    return json.dumps({"t": "welcome", "online": partner_online, "pos": position}, separators=(",", ":"))


PONG = json.dumps({"t": "pong"})


class RoomHub:
    """Who is connected, by tracking key (`run/player`), and the way to tell a player's sockets something."""

    def __init__(self) -> None:
        self._sockets: dict[str, list[Socket]] = {}

    def online(self, key: str | None) -> bool:
        return bool(key and self._sockets.get(key))

    async def tell(self, key: str | None, text: str) -> None:
        """Sends `text` to every socket the player has open. One that fails is dropped: it is closing, and its own loop will say so."""
        for socket in list(self._sockets.get(key or "", ())):
            try:
                await socket.send_text(text)
            except Exception:  # noqa: BLE001 - a socket in any state of closing
                self._drop(key or "", socket)

    def _drop(self, key: str, socket: Socket) -> bool:
        sockets = self._sockets.get(key)
        if not sockets or socket not in sockets:
            return False
        sockets.remove(socket)
        if not sockets:
            del self._sockets[key]
        return True

    async def join(self, key: str, partner: str | None, socket: Socket) -> None:
        """A player's page connected. Their partner hears of it only if this is the player's first connection (a second tab is not news)."""
        first = not self._sockets.get(key)
        self._sockets.setdefault(key, []).append(socket)
        if first:
            await self.tell(partner, presence_message(True))

    async def leave(self, key: str, partner: str | None, socket: Socket) -> None:
        """A page went away. The partner is told if it was the player's last one."""
        self._drop(key, socket)
        if not self._sockets.get(key):
            await self.tell(partner, presence_message(False))
