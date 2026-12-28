"""Battling between the two players of a run (docs/MULTIPLAYER_PLAN.md, Phase 4).

The battle itself is the game's own, run in both players' pages (web/src/emulator/battleScene.ts). The server is the referee of what goes between them and keeps nothing but what is in flight, in
memory:

    challenge (the challenger's party and trainer, checked)  ->  the partner is asked
    accept (their party and trainer, checked)  ->  one `start` to both, the same for both: who is the host (the challenger: battler 0 on both pages), the random seed (chosen here, so that
        neither player picks it) and both parties and trainers, so that both pages build the battle from the same bytes
    during the battle each page says every word its player answers a menu with (`answer`: the menu's number for that player, and the word), which goes on to the other page, and a
        fingerprint of the battle at every menu (`check`: which player, the menu's number, a hash): the two pages say it for every menu of both players and the server compares the two
        hashes of one menu when both have come. They differ when the two games are no longer the same battle (a game that is not the same program, or data that differs): then it is over
        for both (`abort`), and a page puts its game back to the moment before the battle began.
    `over` when a page has seen its game's result. A battle where both have is closed.

Menus are numbered for each player (a check is `(battler, number)`), never for the battle: the game asks its two sides in an order that depends on whose screen it is.
A word is only bounded here (0 to 255, and a number of them); whether it is a possible answer to that menu is the receiving page's to say, as it holds the game's rules.
The server does not look at the battle half of a Pokémon beyond a believable level and hit points: a page that makes one up changes a battle that both pages play alike.

Nothing here touches a socket: `tell(key, text)` sends to a player's pages. Nothing is written to a player's save or tracker: a battle does not count in the run.
"""

from __future__ import annotations

import asyncio
import json
import secrets
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from .pk4 import BOX_SIZE, PARTY_SIZE, CorruptPokemon, decode
from .trades import TradeError, read_offer

#: A party on the line: a count byte and then up to six Pokémon of 236 bytes, as hex (the form `look` carries), and a trainer block of 32 bytes.
PARTY_MAX = 6
TRAINER_HEX_CHARS = 32 * 2
#: A challenge that is not answered goes after this many seconds; a battle in which neither page has said anything for this long is called off (a player who left the page).
CHALLENGE_SECONDS = 60.0
IDLE_SECONDS = 150.0
#: A player gives at most this many answers (and each side's menus are at most this many): a battle is some dozens of menus.
MAX_ASKS = 600
#: Hashes waiting for the other page's (one page can be a little ahead of the other: the battle is lock-step, so this is never near).
MAX_PENDING_CHECKS = 1200

Out = tuple[str, dict]


class BattleError(ValueError):
    """What is wrong with a party, in words for the player."""


def _say(what: str, **fields) -> dict:
    return {"t": "battle", "what": what, **fields}


def read_party(text: object, tracker, trainer: object) -> tuple[str, str]:
    """A party as the page sends it (a count byte, then that many party Pokémon of 236 bytes, as hex) and a trainer block, both as lower-case hex.
    Each Pokémon must be a whole, valid one that this player's game has reported (`tracker.knows`), not an Egg, with believable level and hit points. Raises BattleError."""
    if not isinstance(text, str) or len(text) < 2 + 2 * PARTY_SIZE or len(text) % 2 or any(character not in "0123456789abcdefABCDEF" for character in text):
        raise BattleError("That is not a party.")
    raw = bytes.fromhex(text)
    count = raw[0]
    if not 1 <= count <= PARTY_MAX or len(raw) != 1 + count * PARTY_SIZE:
        raise BattleError("That is not a party.")
    if not isinstance(trainer, str) or len(trainer) != TRAINER_HEX_CHARS or any(character not in "0123456789abcdefABCDEF" for character in trainer):
        raise BattleError("That is not a trainer.")
    for slot in range(count):
        mon = raw[1 + slot * PARTY_SIZE : 1 + (slot + 1) * PARTY_SIZE]
        try:
            _box, decoded = read_offer(mon[:BOX_SIZE].hex())
            whole = decode(mon)
        except (TradeError, CorruptPokemon):
            raise BattleError("A Pokémon of that party is not whole.") from None
        if whole is None or whole.party is None:
            raise BattleError("A Pokémon of that party is not whole.")
        if decoded.is_egg:
            raise BattleError("An Egg cannot battle.")
        if not tracker.knows(decoded.key):
            raise BattleError("Your game has not reported every Pokémon of that party. Wait a moment, or save in the game, and try again.")
    return text.lower(), trainer.lower()


@dataclass
class Battle:
    """One battle between two players of a run, from the challenge until it is over, by their tracking keys."""

    id: int
    host: str  # the challenger: battler 0 on both pages
    guest: str
    clock: Callable[[], float] = time.monotonic
    phase: str = "challenged"  # "challenged" or "playing"
    seed: int = 0
    party: dict[str, str] = field(default_factory=dict)
    trainer: dict[str, str] = field(default_factory=dict)
    answers: dict[str, int] = field(default_factory=dict)
    #: (battler, menu number) -> (who said it, the hash), until the other page's has come.
    checks: dict[tuple[int, int], tuple[str, int]] = field(default_factory=dict)
    ended: set[str] = field(default_factory=set)
    since: float = 0.0

    def __post_init__(self) -> None:
        self.since = self.clock()

    def other(self, who: str) -> str:
        return self.guest if who == self.host else self.host

    def stale(self) -> bool:
        return self.clock() - self.since > (CHALLENGE_SECONDS if self.phase == "challenged" else IDLE_SECONDS)

    def touch(self) -> None:
        self.since = self.clock()

    # Setting up ------------------------------------------------------------------

    def accept(self, who: str, party: str, trainer: str, seed: int) -> list[Out]:
        """The guest took the challenge: the battle starts, the same for both."""
        self.party[who], self.trainer[who] = party, trainer
        self.seed, self.phase = seed, "playing"
        self.touch()
        parties = [self.party[self.host], self.party[self.guest]]
        trainers = [self.trainer[self.host], self.trainer[self.guest]]
        out = [(player, _say("start", battle=self.id, role="host" if player == self.host else "guest", seed=seed, parties=parties, trainers=trainers)) for player in (self.host, self.guest)]
        # The parties are in the messages and not needed again.
        self.party.clear()
        self.trainer.clear()
        return out

    # Playing ------------------------------------------------------------------------

    def answer(self, who: str, ask: int, word: int) -> list[Out]:
        if self.phase != "playing" or who in self.ended:
            return []
        self.answers[who] = self.answers.get(who, 0) + 1
        if self.answers[who] > MAX_ASKS:
            return self.abort("A game said more than a battle has menus.")
        self.touch()
        return [(self.other(who), _say("answer", battle=self.id, ask=ask, word=word))]

    def check(self, who: str, battler: int, ask: int, digest: int) -> list[Out]:
        """A page's fingerprint of the battle at a menu. Compared with the other page's when both have come."""
        if self.phase != "playing":
            return []
        self.touch()
        key = (battler, ask)
        waiting = self.checks.get(key)
        if waiting is None:
            if len(self.checks) >= MAX_PENDING_CHECKS:
                return self.abort("The two games are no longer in step.")
            self.checks[key] = (who, digest)
            return []
        said_by, theirs = waiting
        if said_by == who:
            return []  # the same page again: the first is kept
        del self.checks[key]
        if theirs != digest:
            return self.abort("The two games did not stay the same battle.")
        return []

    def over(self, who: str) -> list[Out]:
        """A page has its game's result. The battle is closed once both have."""
        if self.phase == "playing":
            self.ended.add(who)
            self.touch()
        return []

    @property
    def finished(self) -> bool:
        return self.phase == "playing" and len(self.ended) == 2

    # Ending ------------------------------------------------------------------------

    def abort(self, why: str) -> list[Out]:
        """Called off, for both: each page that has not seen its game's result puts the game back to the moment before the battle began."""
        if self.phase != "playing":
            return []
        out = [(player, _say("abort", battle=self.id, why=why)) for player in (self.host, self.guest) if player not in self.ended]
        self.phase = "over"
        return out


class BattleDesk:
    """What the live line does with a battle message: checks the player may, runs the battle, tells people. `tell(key, text)` sends to a player's pages; `battles_on(run)` says whether the
    run's rules allow battles between players; `online(key)` whether a player has a page open; `trackers` are the two players' trackers (they know what each game last reported)."""

    def __init__(self, tell: Callable[[str, str], Awaitable[None]], battles_on: Callable[[str], bool], online: Callable[[str], bool] = lambda key: False,
                 clock: Callable[[], float] = time.monotonic, seeds: Callable[[], int] = lambda: secrets.randbits(32)) -> None:
        self._tell = tell
        self._battles_on = battles_on
        self._online = online
        self._clock = clock
        self._seeds = seeds
        self._battles: dict[str, Battle] = {}
        self._next_id: dict[str, int] = {}

    async def _send(self, out: list[Out]) -> None:
        for key, message in out:
            await self._tell(key, json.dumps(message, separators=(",", ":")))

    def get(self, run: str) -> Battle | None:
        return self._battles.get(run)

    def _close(self, run: str) -> None:
        self._battles.pop(run, None)

    async def expire(self, run: str) -> None:
        """Calls off the run's battle if it has gone quiet for too long: both are told, so that neither waits for ever."""
        battle = self._battles.get(run)
        if battle is None or not battle.stale():
            return
        if battle.phase == "challenged":
            await self._send([(battle.host, _say("cancelled", why="Your partner did not answer.")), (battle.guest, _say("cancelled", why="The challenge ran out."))])
        else:
            await self._send(battle.abort("The battle took too long, so it was called off."))
        self._close(run)

    async def handle(self, run: str, me: str, partner: str, trackers: dict, message: dict) -> None:
        """`trackers` are the two players', keyed by tracking key (`run/user`)."""
        await self.expire(run)
        battle = self._battles.get(run)
        kind = message["what"]
        if kind == "challenge":
            await self._challenge(run, me, partner, trackers, message)
            return
        if battle is None or me not in (battle.host, battle.guest):
            return
        if kind == "accept":
            await self._accept(run, battle, me, trackers, message)
        elif kind == "decline":
            if battle.phase == "challenged" and me == battle.guest:
                await self._send([(battle.host, _say("declined"))])
                self._close(run)
        elif kind == "cancel":
            if battle.phase == "challenged" and me == battle.host:
                await self._send([(battle.guest, _say("cancelled", why="Your partner took the challenge back."))])
                self._close(run)
            elif battle.phase == "playing":
                await self._end(run, battle, "A player called the battle off.")
        # The rest only count for the battle they name.
        elif message.get("battle") != battle.id:
            return
        elif kind == "answer":
            await self._send(battle.answer(me, message["ask"], message["word"]))
            await self._after(run, battle)
        elif kind == "check":
            await self._send(battle.check(me, message["battler"], message["ask"], message["hash"]))
            await self._after(run, battle)
        elif kind == "over":
            battle.over(me)
            await self._after(run, battle)
        elif kind == "abort":
            await self._end(run, battle, message.get("why") or "A game could not go on with the battle.")

    async def _after(self, run: str, battle: Battle) -> None:
        if battle.phase == "over" or battle.finished:
            self._close(run)

    async def _end(self, run: str, battle: Battle, why: str) -> None:
        await self._send(battle.abort(why))
        self._close(run)

    async def _challenge(self, run: str, me: str, partner: str, trackers: dict, message: dict) -> None:
        if not await asyncio.to_thread(self._battles_on, run):
            await self._send([(me, _say("failed", why="Battling between players is turned off in this run's rules."))])
            return
        if not self._online(partner):
            await self._send([(me, _say("failed", why="Your partner is not playing right now."))])
            return
        if run in self._battles:
            await self._send([(me, _say("failed", why="A battle is already being set up or played."))])
            return
        try:
            party, trainer = read_party(message["party"], trackers[me], message["trainer"])
        except BattleError as error:
            await self._send([(me, _say("failed", why=str(error)))])
            return
        number = self._next_id.get(run, 0) + 1
        self._next_id[run] = number
        battle = Battle(number, me, partner, self._clock)
        battle.party[me], battle.trainer[me] = party, trainer
        self._battles[run] = battle
        await self._send([(me, _say("challenging", battle=number)), (partner, _say("challenged", battle=number))])

    async def _accept(self, run: str, battle: Battle, me: str, trackers: dict, message: dict) -> None:
        if battle.phase != "challenged" or me != battle.guest or message.get("battle") not in (None, battle.id):
            return
        try:
            party, trainer = read_party(message["party"], trackers[me], message["trainer"])
        except BattleError as error:
            await self._send([(me, _say("failed", why=str(error)))])
            return
        await self._send(battle.accept(me, party, trainer, self._seeds()))

    async def left(self, run: str, me: str, partner: str) -> None:
        """A player's last page closed: what was being set up or played is over, and the partner is told."""
        battle = self._battles.get(run)
        if battle is None or me not in (battle.host, battle.guest):
            return
        if battle.phase == "challenged":
            what = "declined" if me == battle.guest else "cancelled"
            await self._send([(battle.other(me), _say(what, why="Your partner left the game."))])
        elif me not in battle.ended:
            # A page that has its game's result needs nothing more from the other; one that has not is left without the words it waits for.
            await self._send([(battle.other(me), _say("abort", battle=battle.id, why="Your partner left the game, so the battle was called off."))] if battle.other(me) not in battle.ended else [])
        self._close(run)
