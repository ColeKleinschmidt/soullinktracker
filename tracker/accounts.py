"""Players, their sign-in sessions and the runs they play together."""

from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable

from .discord import Identity
from .storage import AlreadyInRun, Store

SESSION_SECONDS = 30 * 24 * 60 * 60
MAX_PLAYERS = 2
MAX_RUN_NAME = 40
# No 0/O or 1/I/L, which are easy to misread. 10 characters is about 49 bits.
INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
INVITE_LENGTH = 10
JOIN_ATTEMPTS = 10
JOIN_WINDOW_SECONDS = 10 * 60
# The dashboard asks for its state every second, so don't read the session and
# run from the database every time. Changes made here clear the cache at once.
# This assumes a single server process.
CACHE_SECONDS = 10


class AccountError(ValueError):
    """A request that cannot be done. The message is shown to the player."""

    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class Player:
    """The signed-in player, as worked out from their session."""

    user: dict
    run: dict | None

    @property
    def tracking_key(self) -> str | None:
        """Whose game data this player may read and write."""
        return f"{self.run['_id']}/{self.user['_id']}" if self.run else None

    @property
    def partner_key(self) -> str | None:
        """Whose game data this player may also read, but never write."""
        if self.run:
            for member in self.run["members"]:
                if member != self.user["_id"]:
                    return f"{self.run['_id']}/{member}"
        return None


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_invite() -> str:
    return "".join(secrets.choice(INVITE_ALPHABET) for _ in range(INVITE_LENGTH))


def clean_invite(code: str) -> str:
    return re.sub(r"[\s-]", "", code).upper()


class Accounts:
    def __init__(self, store: Store, clock: Callable[[], float] = time.time) -> None:
        self._store = store
        self._clock = clock
        self._lock = threading.Lock()
        self._cache: dict[str, tuple[float, Player]] = {}
        self._generation = 0
        self._join_attempts: dict[str, list[float]] = {}

    @property
    def store(self) -> Store:
        return self._store

    def _time(self) -> datetime:
        return datetime.fromtimestamp(self._clock(), timezone.utc)

    def _forget_cached(self) -> None:
        with self._lock:
            self._generation += 1
            self._cache.clear()

    # Sessions -----------------------------------------------------------

    def sign_in(self, identity: Identity) -> str:
        """Record the player and return a new session token."""
        user_id = f"discord:{identity.discord_id}"
        self._store.save_user(
            {"_id": user_id, "name": identity.name, "avatar": identity.avatar})
        token = secrets.token_urlsafe(32)
        # Only a hash is stored, so reading the database does not reveal tokens.
        self._store.create_session(
            _digest(token), user_id, self._time() + timedelta(seconds=SESSION_SECONDS))
        self._forget_cached()
        return token

    def sign_out(self, token: str) -> None:
        self._store.delete_session(_digest(token))
        self._forget_cached()

    def player(self, token: str | None) -> Player | None:
        if not token:
            return None
        key = _digest(token)
        now = self._clock()
        with self._lock:
            cached = self._cache.get(key)
            generation = self._generation
        if cached and now - cached[0] < CACHE_SECONDS:
            return cached[1]
        user_id = self._store.session_user(key, self._time())
        user = self._store.user(user_id) if user_id else None
        if not user:
            return None
        player = Player(user, self._store.run_for(user_id))
        with self._lock:
            # Don't keep a result that a change made stale while we were reading.
            if generation == self._generation:
                self._cache[key] = (now, player)
        return player

    # Runs ---------------------------------------------------------------

    def create_run(self, player: Player, name: str) -> None:
        name = " ".join(name.split())
        if not 1 <= len(name) <= MAX_RUN_NAME:
            raise AccountError(f"Give the run a name of up to {MAX_RUN_NAME} characters.")
        run = {
            "_id": secrets.token_hex(12),
            "name": name,
            "game": "platinum",
            "members": [player.user["_id"]],
            "invite": new_invite(),
            "created_at": self._time(),
        }
        try:
            self._store.create_run(run)
        except AlreadyInRun:
            raise AccountError("Leave your current run first.", 409) from None
        finally:
            self._forget_cached()

    def join_run(self, player: Player, code: str) -> None:
        user_id = player.user["_id"]
        self._count_join_attempt(user_id)
        code = clean_invite(code)
        try:
            joined = (len(code) == INVITE_LENGTH
                      and self._store.join_run(code, user_id, MAX_PLAYERS))
        except AlreadyInRun:
            raise AccountError("Leave your current run first.", 409) from None
        finally:
            self._forget_cached()
        if not joined:
            raise AccountError("That code doesn't work. Check it, or the run may be full.", 404)

    def leave_run(self, player: Player) -> None:
        # A new code stops whoever left from using the old one to return.
        self._store.leave_run(player.user["_id"], new_invite())
        self._forget_cached()

    def rename_run(self, player: Player, name: str) -> None:
        """Gives the player's run a new name, for everyone in it."""
        name = " ".join(name.split())
        if not 1 <= len(name) <= MAX_RUN_NAME:
            raise AccountError(f"Give the run a name of up to {MAX_RUN_NAME} characters.")
        if not player.run:
            raise AccountError("You're not in a run.", 404)
        self._store.rename_run(player.run["_id"], name)
        self._forget_cached()

    def delete_run(self, player: Player) -> None:
        """Deletes the player's whole run for everyone in it."""
        if not player.run:
            raise AccountError("You're not in a run.", 404)
        self._store.delete_run(player.run["_id"])
        self._forget_cached()

    def _count_join_attempt(self, user_id: str) -> None:
        """Slow down anyone guessing invite codes."""
        now = self._clock()
        with self._lock:
            recent = [t for t in self._join_attempts.get(user_id, [])
                      if now - t < JOIN_WINDOW_SECONDS]
            if len(recent) >= JOIN_ATTEMPTS:
                raise AccountError("Too many attempts. Wait a few minutes.", 429)
            self._join_attempts[user_id] = [*recent, now]

    def describe(self, player: Player) -> dict:
        """What the player's own page may know. No Discord IDs of other players."""
        run = None
        if player.run:
            players = []
            for member in player.run["members"]:
                user = self._store.user(member) or {"_id": member, "name": "Player"}
                players.append({**_public(user), "you": member == player.user["_id"]})
            full = len(players) >= MAX_PLAYERS
            run = {
                "name": player.run["name"],
                "players": players,
                "invite": None if full else player.run["invite"],
            }
        return {"user": _public(player.user), "run": run, "player": player.tracking_key}


def _public(user: dict) -> dict:
    avatar_url = None
    if user.get("avatar"):
        discord_id = user["_id"].partition(":")[2]
        avatar_url = f"https://cdn.discordapp.com/avatars/{discord_id}/{user['avatar']}.png?size=64"
    return {"name": user["name"], "avatar_url": avatar_url}
