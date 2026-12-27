"""Trading between the two players of a run (docs/MULTIPLAYER_PLAN.md, Phase 3).

The server is the referee and keeps nothing but what is in flight, in memory. A trade is one Pokémon each way, agreed on both sides, and it is all or nothing:

    offer ... (either side may change or withdraw it) ... both confirm the same pair of offers
    -> prepare: each page checks it can take the other's Pokémon, without writing anything  ->  both ready
    -> commit: each page writes, then reports  ->  both done: the trade is complete.
    A page that cannot write after the other has is told to roll back (it restores the state it took just before).

The game takes the other's Pokémon into the party, as it does in its own trades, so an offer also carries the whole party form (236 bytes) and the player's trainer block (the name the trade
animation shows). The box form at the front of the party form is what is checked and compared; the rest the other page checks again before it writes anything.

What a page may send is a box Pokémon of 136 bytes, which is checked here (a whole, valid Pokémon, or an Egg, as the game's own trades allow; not caught mid-change) and, by the server's caller, against what the sender's
own game last reported, so a page cannot offer a Pokémon its game does not have. Where in the game it is (the party or a PC box) makes no difference here: for one from a box the page makes the party form itself,
as the game does when a Pokémon is taken out of a box (web/src/emulator/partyForm.ts), and the page that receives it does not trust the battle half it brings. Nothing here touches a socket: each step returns the messages to send and to whom.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from .pk4 import BOX_SIZE, CorruptPokemon, Pokemon, decode

#: An offer is a box Pokémon as hex, with its party form (236 bytes) and the trainer block (32 bytes).
OFFER_HEX_CHARS = BOX_SIZE * 2
PARTY_HEX_CHARS = 236 * 2
TRAINER_HEX_CHARS = 32 * 2
#: A trade that has gone this long without finishing is dropped (a page that vanished mid-way).
TRADE_SECONDS = 90.0
#: The game's "being decrypted" flags (tracker/pk4.py): a Pokémon in that state may be half-way through a change.
_DECRYPTED_FLAGS = 3


class TradeError(ValueError):
    """What is wrong with an offer, in words for the player."""


def read_offer(text: object) -> tuple[bytes, Pokemon]:
    """A Pokémon offered as hex: its 136 bytes and what it decodes to. Raises TradeError for anything that is not a whole, valid, tradable Pokémon."""
    if not isinstance(text, str) or len(text) != OFFER_HEX_CHARS:
        raise TradeError("That is not a Pokémon.")
    try:
        raw = bytes.fromhex(text)
    except ValueError:
        raise TradeError("That is not a Pokémon.") from None
    if raw[4] & _DECRYPTED_FLAGS:
        raise TradeError("That Pokémon was caught while the game was changing it. Try again in a moment.")
    try:
        mon = decode(raw)
    except CorruptPokemon:
        raise TradeError("That Pokémon's data is damaged.") from None
    if mon is None:
        raise TradeError("There is no Pokémon there.")
    return raw, mon


def read_extras(party: object, trainer: object, raw: bytes) -> tuple[str, str]:
    """The party form and trainer block of an offer, as lower-case hex. The party form must begin with the very Pokémon offered (`raw`, its box form, already checked)."""
    for value, length in ((party, PARTY_HEX_CHARS), (trainer, TRAINER_HEX_CHARS)):
        if not isinstance(value, str) or len(value) != length or any(character not in "0123456789abcdefABCDEF" for character in value):
            raise TradeError("That is not a whole Pokémon.")
    if not party.lower().startswith(raw.hex()):  # type: ignore[union-attr]
        raise TradeError("That is not the Pokémon offered.")
    return party.lower(), trainer.lower()  # type: ignore[union-attr]


@dataclass
class Offer:
    id: int
    raw: bytes
    key: str
    #: What the partner is shown, from the game's data (species, nickname, level, moves...), made by the server from the bytes, never taken from the page.
    summary: dict
    #: The whole party form and the player's trainer block, as hex (see read_extras).
    party: str = ""
    trainer: str = ""

    @property
    def hex(self) -> str:
        return self.raw.hex()


Out = tuple[str, dict]


def _say(what: str, **fields) -> dict:
    return {"t": "trade", "what": what, **fields}


@dataclass
class Board:
    """The trade between two players, by their tracking keys."""

    a: str
    b: str
    clock: Callable[[], float] = time.monotonic
    offers: dict[str, Offer] = field(default_factory=dict)
    confirmed: dict[str, tuple[int, int]] = field(default_factory=dict)
    phase: str = "choosing"  # "choosing", "preparing" or "committing"
    trade: int = 0
    ready: dict[str, bool] = field(default_factory=dict)
    finished: dict[str, tuple[bool, str]] = field(default_factory=dict)
    since: float = 0.0
    _next_offer: int = 0
    _next_trade: int = 0

    def __post_init__(self) -> None:
        self.since = self.clock()

    def other(self, who: str) -> str:
        return self.b if who == self.a else self.a

    def idle(self) -> bool:
        return self.phase == "choosing" and not self.offers

    def stale(self) -> bool:
        return not self.idle() and self.clock() - self.since > TRADE_SECONDS

    # Choosing ---------------------------------------------------------------------

    def offer(self, who: str, raw: bytes, key: str, summary: dict, party: str = "", trainer: str = "") -> list[Out]:
        if self.phase != "choosing":
            return [(who, _say("failed", why="A trade is already being made."))]
        self._next_offer += 1
        mine = Offer(self._next_offer, raw, key, summary, party, trainer)
        self.offers[who] = mine
        self.confirmed.clear()  # what was agreed is no longer what is on the table
        self.since = self.clock()
        return [(who, _say("mine", id=mine.id, summary=summary)), (self.other(who), _say("offered", id=mine.id, mon=mine.hex, party=mine.party, summary=summary))]

    def withdraw(self, who: str) -> list[Out]:
        if self.phase == "committing":
            return [(who, _say("failed", why="It is too late to stop this trade."))]
        had = self.offers.pop(who, None)
        was_busy = self.phase != "choosing"
        self._reset()
        if had is None and not was_busy:
            return []
        return [(who, _say("withdrawn", by="you")), (self.other(who), _say("withdrawn", by="them"))]

    def confirm(self, who: str, mine: int, theirs: int) -> list[Out]:
        if self.phase != "choosing":
            return []
        ours, other = self.offers.get(who), self.offers.get(self.other(who))
        if ours is None or other is None or (ours.id, other.id) != (mine, theirs):
            return [(who, _say("failed", why="The offers changed. Look again."))]
        self.confirmed[who] = (mine, theirs)
        out = [(who, _say("confirmed", by="you")), (self.other(who), _say("confirmed", by="them"))]
        if all(player in self.confirmed for player in (self.a, self.b)):
            self._next_trade += 1
            self.trade, self.phase, self.ready, self.finished = self._next_trade, "preparing", {}, {}
            self.since = self.clock()
            out += [(player, _say("prepare", trade=self.trade, give=self.offers[player].id, get=self.offers[self.other(player)].party, trainer=self.offers[self.other(player)].trainer))
                    for player in (self.a, self.b)]
        return out

    # Preparing and committing -------------------------------------------------------

    def report_ready(self, who: str, trade: int, ok: bool, why: str) -> list[Out]:
        if self.phase != "preparing" or trade != self.trade or who in self.ready:
            return []
        if not ok:
            detail = f": {why}" if why else "."
            out = [(who, _say("failed", why="Your game could not take the trade" + detail)), (self.other(who), _say("failed", why="Your partner's game could not take the trade."))]
            self._reset(keep_offers=True)
            return out
        self.ready[who] = True
        if len(self.ready) < 2:
            return []
        self.phase = "committing"
        self.since = self.clock()
        return [(player, _say("commit", trade=self.trade)) for player in (self.a, self.b)]

    def report_done(self, who: str, trade: int, ok: bool, why: str) -> tuple[list[Out], dict | None]:
        """The outcome of a commit. Returns the messages and, when both have written, what happened (for the tracker to record), else None."""
        if self.phase != "committing" or trade != self.trade or who in self.finished:
            return [], None
        self.finished[who] = (ok, why)
        if len(self.finished) < 2:
            return [], None
        gave = {player: self.offers[player] for player in (self.a, self.b)}
        failed = [player for player in (self.a, self.b) if not self.finished[player][0]]
        if not failed:
            result = {"trade": self.trade, "gave": {player: gave[player].summary for player in gave}, "keys": {player: gave[player].key for player in gave}}
            out = [(player, _say("complete", trade=self.trade, gave=gave[player].summary, got=gave[self.other(player)].summary)) for player in (self.a, self.b)]
            self._reset()
            return out, result
        # One side could not write: the other, which did, puts its game back.
        out: list[Out] = []
        for player in (self.a, self.b):
            if self.finished[player][0]:
                out.append((player, _say("rollback", trade=self.trade)))
            out.append((player, _say("failed", why="The trade did not go through, and nothing was changed.")))
        self._reset()
        return out, None

    # Ending -----------------------------------------------------------------------

    def leave(self, who: str) -> list[Out]:
        """A player's last page went away: whatever was in flight is over."""
        busy = not self.idle()
        committing = self.phase == "committing"
        self._reset()
        if not busy:
            return []
        out = [(self.other(who), _say("failed", why="Your partner left the game, so the trade was cancelled."))]
        # If a commit was under way the partner may have written already: they roll back.
        if committing:
            out.insert(0, (self.other(who), _say("rollback", trade=self.trade)))
        return out

    def _reset(self, keep_offers: bool = False) -> None:
        if not keep_offers:
            self.offers.clear()
        self.confirmed.clear()
        self.phase = "choosing"
        self.ready = {}
        self.finished = {}
        self.since = self.clock()


class Boards:
    """The open trades, one per run."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._boards: dict[str, Board] = {}
        self._clock = clock

    def get(self, run: str, a: str, b: str) -> Board:
        board = self._boards.get(run)
        if board is None or {board.a, board.b} != {a, b} or board.stale():
            board = self._boards[run] = Board(a, b, self._clock)
        return board

    def stale(self, run: str) -> bool:
        """Whether the run's trade has gone quiet for too long (the next `get` would replace it)."""
        board = self._boards.get(run)
        return board is not None and board.stale()

    def forget_if_idle(self, run: str) -> None:
        board = self._boards.get(run)
        if board is not None and board.idle():
            del self._boards[run]


#: A page that goes away while both are writing is waited for this long before the partner is rolled back.
LEAVE_GRACE_SECONDS = 20.0

#: What the partner is shown of an offered Pokémon (from the game's data, made here from the bytes).
SUMMARY_FIELDS = ("key", "species_id", "species", "nickname", "is_egg", "level", "is_shiny", "gender", "form", "types", "held_item", "ability", "nature", "moves", "original_trainer")


class TradeDesk:
    """What the live line does with a trade message: checks the player may, runs the board, tells people. `tell(key, text)` sends to a player's pages; `trades_on(run)` says whether
    the run's rules allow trading between players; `trackers` are the two players' trackers (they know what each game last reported, and are told when a trade is done)."""

    def __init__(self, tell: Callable[[str, str], Awaitable[None]], trades_on: Callable[[str], bool], online: Callable[[str], bool] = lambda key: False,
                 clock: Callable[[], float] = time.monotonic, grace: float = LEAVE_GRACE_SECONDS) -> None:
        self._tell = tell
        self._trades_on = trades_on
        self._online = online
        self._grace = grace
        self.boards = Boards(clock)

    async def _send(self, out: list[Out]) -> None:
        import json
        for key, message in out:
            await self._tell(key, json.dumps(message, separators=(",", ":")))

    async def handle(self, run: str, me: str, partner: str, trackers: dict, message: dict) -> None:
        """`trackers` are the two players', keyed by tracking key (`run/user`)."""
        stale = self.boards.stale(run)
        if stale:
            # A trade that went quiet is not silently dropped: both are told, so neither is left on "Trading...".
            await self._send([(player, _say("failed", why="The trade took too long and was cancelled. If a Pokémon looks wrong in your boxes, do not save the game.")) for player in (me, partner)])
        board = self.boards.get(run, me, partner)
        kind = message["what"]
        if kind == "offer":
            if not await asyncio.to_thread(self._trades_on, run):
                await self._send([(me, _say("failed", why="Trading between players is turned off in this run's rules."))])
                return
            try:
                raw, mon = read_offer(message["mon"])
                party, trainer = read_extras(message.get("party"), message.get("trainer"), raw)
            except TradeError as error:
                await self._send([(me, _say("failed", why=str(error)))])
                return
            if not trackers[me].knows(mon.key):
                await self._send([(me, _say("failed", why="Your game has not reported that Pokémon. Wait a moment, or save in the game, and try again."))])
                return
            summary = trackers[me].describe(mon, SUMMARY_FIELDS)
            await self._send(board.offer(me, raw, mon.key, summary, party, trainer))
        elif kind == "withdraw":
            await self._send(board.withdraw(me))
        elif kind == "confirm":
            await self._send(board.confirm(me, message["mine"], message["theirs"]))
        elif kind == "ready":
            await self._send(board.report_ready(me, message["trade"], message["ok"], message["why"]))
        elif kind == "done":
            out, result = board.report_done(me, message["trade"], message["ok"], message["why"])
            await self._send(out)
            if result:
                for key in (me, partner):
                    trackers[key].mark_traded(result["keys"][key])
        self.boards.forget_if_idle(run)

    async def left(self, run: str, me: str, partner: str) -> None:
        """A player's last page closed. If the two are writing right now the player may be back in a moment (a dropped line mends itself in a second or two), and rolling the partner
        back at once could leave one Pokémon in both games: so the end waits a little for them to come back."""
        board = self.boards.get(run, me, partner)
        if board.phase == "committing" and self._grace > 0:
            await asyncio.sleep(self._grace)
            if self._online(me):
                return
        await self._send(board.leave(me))
        self.boards.forget_if_idle(run)
