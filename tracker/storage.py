"""Where players, runs and tracked saves are kept.

Each save file is one document, so every update is atomic. A save's id starts
with its owner: one player's place in one run.
"""

from __future__ import annotations

import copy
import re
import threading
from datetime import datetime, timezone
from typing import Protocol


class StorageError(RuntimeError):
    """The database could not be used. The message never includes secrets."""


class AlreadyInRun(Exception):
    """A value that has to be unique was used twice (an invite, or a Pokémon already in a link)."""


class AlreadyLinked(Exception):
    """A Pokémon can only be in one link."""


class Store(Protocol):
    def load(self, save_id: str) -> dict | None: ...
    def latest(self, owner: str) -> dict | None: ...
    def save(self, document: dict) -> None: ...

    def save_user(self, user: dict) -> None: ...
    def user(self, user_id: str) -> dict | None: ...

    def create_session(self, token_hash: str, user_id: str, expires_at: datetime) -> None: ...
    def session_user(self, token_hash: str, now: datetime) -> str | None: ...
    def session(self, token_hash: str, now: datetime) -> dict | None: ...
    def extend_session(self, token_hash: str, expires_at: datetime) -> None: ...
    def delete_session(self, token_hash: str) -> None: ...

    def runs_for(self, user_id: str) -> list[dict]: ...
    def run_by_id(self, run_id: str) -> dict | None: ...
    def run_by_invite(self, invite: str) -> dict | None: ...
    def create_run(self, run: dict) -> None: ...
    def join_run(self, invite: str, user_id: str, max_players: int) -> bool: ...
    def leave_run(self, user_id: str, run_id: str, new_invite: str | None) -> None: ...
    def delete_run(self, run_id: str) -> None: ...
    def rename_run(self, run_id: str, name: str) -> None: ...

    def links(self, run_id: str) -> list[dict]: ...
    def add_link(self, link: dict) -> None: ...
    def remove_link(self, run_id: str, link_id: str) -> None: ...

    # Helpers: programs on a player's computer that read the game from outside the emulator (see accounts.py).
    def create_pairing(self, code_hash: str, user_id: str, run_id: str, expires_at: datetime) -> None: ...
    def take_pairing(self, code_hash: str, now: datetime) -> dict | None: ...
    def create_device(self, device: dict) -> None: ...
    def device(self, token_hash: str) -> dict | None: ...
    def devices_for(self, user_id: str) -> list[dict]: ...
    def delete_device(self, user_id: str, device_id: str) -> None: ...
    def delete_devices(self, run_id: str, user_id: str | None = None) -> None: ...

    # The game's own save, kept for a player so a second computer can continue it (see server.py). One per player and game file; `data` is the save, gzipped.
    def put_game_save(self, save: dict) -> None: ...
    def game_saves_for(self, user_id: str) -> list[dict]: ...
    def game_save(self, user_id: str, rom: str) -> dict | None: ...
    def delete_game_save(self, user_id: str, rom: str) -> None: ...

    # Removing a player altogether (accounts.delete_account). `owner` is a player's place in one run: "<run>/<user>".
    def delete_saves_of(self, owner: str) -> None: ...
    def delete_links_of(self, run_id: str, owner: str) -> None: ...
    def forget_extras_of(self, run_id: str, user_id: str) -> None: ...
    def delete_user_records(self, user_id: str) -> None: ...


class MemoryStore:
    """Forgets everything on exit. For tests and previews."""

    def __init__(self) -> None:
        self.documents: dict[str, dict] = {}
        self.users: dict[str, dict] = {}
        self.sessions: dict[str, tuple[str, datetime]] = {}
        self.runs: dict[str, dict] = {}
        self.link_documents: dict[str, dict] = {}
        self.pairings: dict[str, dict] = {}
        self.device_documents: dict[str, dict] = {}
        self.game_save_documents: dict[str, dict] = {}
        self._links_lock = threading.Lock()
        self._runs_lock = threading.Lock()

    def load(self, save_id: str) -> dict | None:
        return copy.deepcopy(self.documents.get(save_id))

    def latest(self, owner: str) -> dict | None:
        owned = [d for d in self.documents.values() if d["owner"] == owner]
        return copy.deepcopy(max(owned, key=lambda d: d["updated_at"], default=None))

    def save(self, document: dict) -> None:
        stored = copy.deepcopy(document)
        stored["updated_at"] = datetime.now(timezone.utc)
        self.documents[stored["_id"]] = stored

    def save_user(self, user: dict) -> None:
        self.users[user["_id"]] = copy.deepcopy(user)

    def user(self, user_id: str) -> dict | None:
        return copy.deepcopy(self.users.get(user_id))

    def create_session(self, token_hash: str, user_id: str, expires_at: datetime) -> None:
        self.sessions[token_hash] = (user_id, expires_at)

    def session_user(self, token_hash: str, now: datetime) -> str | None:
        user_id, expires_at = self.sessions.get(token_hash, (None, now))
        return user_id if expires_at > now else None

    def session(self, token_hash: str, now: datetime) -> dict | None:
        user_id, expires_at = self.sessions.get(token_hash, (None, now))
        return {"user_id": user_id, "expires_at": expires_at} if user_id and expires_at > now else None

    def extend_session(self, token_hash: str, expires_at: datetime) -> None:
        if token_hash in self.sessions:
            self.sessions[token_hash] = (self.sessions[token_hash][0], expires_at)

    def delete_session(self, token_hash: str) -> None:
        self.sessions.pop(token_hash, None)

    def runs_for(self, user_id: str) -> list[dict]:
        """The runs a player is in, the newest first."""
        with self._runs_lock:
            mine = [r for r in self.runs.values() if user_id in r["members"]]
            return copy.deepcopy(sorted(mine, key=lambda r: r["created_at"], reverse=True))

    def run_by_id(self, run_id: str) -> dict | None:
        with self._runs_lock:
            return copy.deepcopy(self.runs.get(run_id))

    def run_by_invite(self, invite: str) -> dict | None:
        with self._runs_lock:
            return copy.deepcopy(next((r for r in self.runs.values() if r["invite"] == invite), None))

    def create_run(self, run: dict) -> None:
        with self._runs_lock:
            if any(other["invite"] == run["invite"] for other in self.runs.values()):
                raise AlreadyInRun
            self.runs[run["_id"]] = copy.deepcopy(run)

    def join_run(self, invite: str, user_id: str, max_players: int) -> bool:
        with self._runs_lock:
            for run in self.runs.values():
                if run["invite"] == invite and user_id not in run["members"] and len(run["members"]) < max_players:
                    run["members"].append(user_id)
                    return True
            return False

    def leave_run(self, user_id: str, run_id: str, new_invite: str | None) -> None:
        with self._runs_lock:
            run = self.runs.get(run_id)
            if run and user_id in run["members"]:
                run["members"].remove(user_id)
                if new_invite:
                    run["invite"] = new_invite
                if not run["members"]:
                    del self.runs[run["_id"]]
                    with self._links_lock:
                        self.link_documents = {
                            key: link for key, link in self.link_documents.items()
                            if link["run_id"] != run["_id"]}

    def rename_run(self, run_id: str, name: str) -> None:
        with self._runs_lock:
            if run_id in self.runs:
                self.runs[run_id]["name"] = name

    def delete_run(self, run_id: str) -> None:
        """Removes the run with its links and everyone's saves made in it."""
        with self._runs_lock:
            self.runs.pop(run_id, None)
        with self._links_lock:
            self.link_documents = {key: link for key, link in self.link_documents.items() if link["run_id"] != run_id}
        self.documents = {key: doc for key, doc in self.documents.items() if not doc["owner"].startswith(f"{run_id}/")}

    def links(self, run_id: str) -> list[dict]:
        with self._links_lock:
            return copy.deepcopy([link for link in self.link_documents.values()
                                  if link["run_id"] == run_id])

    def add_link(self, link: dict) -> None:
        with self._links_lock:
            taken = {ref for other in self.link_documents.values() for ref in other["refs"]}
            if taken & set(link["refs"]):
                raise AlreadyLinked
            self.link_documents[link["_id"]] = copy.deepcopy(link)

    def remove_link(self, run_id: str, link_id: str) -> None:
        with self._links_lock:
            if self.link_documents.get(link_id, {}).get("run_id") == run_id:
                del self.link_documents[link_id]


    def create_pairing(self, code_hash: str, user_id: str, run_id: str, expires_at: datetime) -> None:
        # One code waiting at a time for a player: a new one replaces the old.
        self.pairings = {key: one for key, one in self.pairings.items() if one["user_id"] != user_id}
        self.pairings[code_hash] = {"_id": code_hash, "user_id": user_id, "run_id": run_id, "expires_at": expires_at}

    def take_pairing(self, code_hash: str, now: datetime) -> dict | None:
        """The pairing for this code, which can only be used once."""
        pairing = self.pairings.pop(code_hash, None)
        return copy.deepcopy(pairing) if pairing and pairing["expires_at"] > now else None

    def create_device(self, device: dict) -> None:
        self.device_documents[device["_id"]] = copy.deepcopy(device)

    def device(self, token_hash: str) -> dict | None:
        return copy.deepcopy(self.device_documents.get(token_hash))

    def devices_for(self, user_id: str) -> list[dict]:
        mine = [one for one in self.device_documents.values() if one["user_id"] == user_id]
        return copy.deepcopy(sorted(mine, key=lambda one: one["created_at"]))

    def delete_device(self, user_id: str, device_id: str) -> None:
        self.device_documents = {key: one for key, one in self.device_documents.items()
                                 if not (one["user_id"] == user_id and one["device_id"] == device_id)}

    def delete_devices(self, run_id: str, user_id: str | None = None) -> None:
        self.device_documents = {key: one for key, one in self.device_documents.items()
                                 if not (one["run_id"] == run_id and (user_id is None or one["user_id"] == user_id))}

    def put_game_save(self, save: dict) -> None:
        self.game_save_documents[save["_id"]] = copy.deepcopy(save)

    def game_saves_for(self, user_id: str) -> list[dict]:
        mine = [{key: value for key, value in one.items() if key != "data"}
                for one in self.game_save_documents.values() if one["user_id"] == user_id]
        return copy.deepcopy(sorted(mine, key=lambda one: one["updated_at"]))

    def game_save(self, user_id: str, rom: str) -> dict | None:
        return copy.deepcopy(self.game_save_documents.get(f"{user_id}:{rom}"))

    def delete_game_save(self, user_id: str, rom: str) -> None:
        self.game_save_documents.pop(f"{user_id}:{rom}", None)

    def delete_saves_of(self, owner: str) -> None:
        self.documents = {key: doc for key, doc in self.documents.items() if doc["owner"] != owner}

    def delete_links_of(self, run_id: str, owner: str) -> None:
        # A link names each Pokémon "<owner>|<identity>" (links.py).
        with self._links_lock:
            self.link_documents = {key: link for key, link in self.link_documents.items()
                                   if not (link["run_id"] == run_id and any(ref.startswith(f"{owner}|") for ref in link["refs"]))}

    def forget_extras_of(self, run_id: str, user_id: str) -> None:
        """Nothing is kept beside the run in memory."""

    def delete_user_records(self, user_id: str) -> None:
        self.users.pop(user_id, None)
        self.sessions = {token: one for token, one in self.sessions.items() if one[0] != user_id}
        self.pairings = {key: one for key, one in self.pairings.items() if one["user_id"] != user_id}
        self.device_documents = {key: one for key, one in self.device_documents.items() if one["user_id"] != user_id}
        self.game_save_documents = {key: one for key, one in self.game_save_documents.items() if one["user_id"] != user_id}


class MongoStore:
    def __init__(self, uri: str, database: str, timeout_ms: int = 8000) -> None:
        from pymongo import MongoClient

        try:
            self.client = MongoClient(uri, serverSelectionTimeoutMS=timeout_ms, tz_aware=True)
            self.client.admin.command("ping")
            db = self.client[database]
            self._saves = db["saves"]
            self._users = db["users"]
            self._sessions = db["sessions"]
            self._runs = db["runs"]
            self._links = db["links"]
            self._pairings = db["pairings"]
            self._devices = db["devices"]
            # A player's game saves (not `saves`, which holds the tracker's snapshots). Found by the start of `_id` ("user:rom"), so no index of its own is needed.
            self._game_saves = db["game_saves"]
            # Rules, fallen pairs and missed areas, which no game holds (see runview.py).
            self.extras = db["run_extras"]
            self._free_members_index()
            self._runs.create_index("invite", unique=True)
            self._sessions.create_index("expires_at", expireAfterSeconds=0)
            # Unique over every entry in the list: one link per Pokémon.
            self._links.create_index("refs", unique=True)
            self._links.create_index("run_id")
            self._helper_indexes()
        except Exception as error:
            # The driver's message can contain the host or login, so drop it.
            raise StorageError(f"Could not connect to MongoDB ({type(error).__name__}).") from None

    def _helper_indexes(self) -> None:
        """Indexes for pairing codes and helpers. Neither is needed for the site to work (a code's time is checked when it is used, and a player has a handful of
        helpers), so a login that may not make them must not stop the site from starting."""
        try:
            # A pairing code only lives ten minutes; the database removes it after that.
            self._pairings.create_index("expires_at", expireAfterSeconds=0)
            self._devices.create_index("user_id")
        except Exception:
            print("WARNING: could not create the indexes for helper pairing (the site works without them).", flush=True)

    def _free_members_index(self) -> None:
        """A player may be in several runs now. The database used to refuse that with a unique index on `members`; this removes it
        if it is still there (it needs the right to drop indexes on `runs`: if the login lacks it, tools/drop_run_index.py does it)
        and puts an ordinary one in its place for finding a player's runs."""
        try:
            if self._runs.index_information().get("members_1", {}).get("unique"):
                self._runs.drop_index("members_1")
        except Exception:
            pass
        try:
            self._runs.create_index("members")
        except Exception:
            print("WARNING: the runs collection still has its old one-run-per-player index. "
                  "Run tools/drop_run_index.py once with a login that may drop indexes.", flush=True)

    def _run(self, action, *args, **kwargs):
        from pymongo.errors import DuplicateKeyError

        try:
            return action(*args, **kwargs)
        except DuplicateKeyError:
            raise AlreadyInRun from None
        except Exception as error:
            raise StorageError(f"MongoDB request failed ({type(error).__name__}).") from None

    def load(self, save_id: str) -> dict | None:
        return self._run(self._saves.find_one, {"_id": save_id})

    def latest(self, owner: str) -> dict | None:
        return self._run(self._saves.find_one, {"owner": owner}, sort=[("updated_at", -1)])

    def save(self, document: dict) -> None:
        stored = {**document, "updated_at": datetime.now(timezone.utc)}
        self._run(self._saves.replace_one, {"_id": stored["_id"]}, stored, upsert=True)

    def save_user(self, user: dict) -> None:
        self._run(self._users.replace_one, {"_id": user["_id"]}, user, upsert=True)

    def user(self, user_id: str) -> dict | None:
        return self._run(self._users.find_one, {"_id": user_id})

    def create_session(self, token_hash: str, user_id: str, expires_at: datetime) -> None:
        self._run(self._sessions.insert_one,
                  {"_id": token_hash, "user_id": user_id, "expires_at": expires_at})

    def session_user(self, token_hash: str, now: datetime) -> str | None:
        # The database removes expired sessions late, so check the time here too.
        session = self._run(self._sessions.find_one,
                            {"_id": token_hash, "expires_at": {"$gt": now}})
        return session["user_id"] if session else None

    def session(self, token_hash: str, now: datetime) -> dict | None:
        return self._run(self._sessions.find_one, {"_id": token_hash, "expires_at": {"$gt": now}})

    def extend_session(self, token_hash: str, expires_at: datetime) -> None:
        self._run(self._sessions.update_one, {"_id": token_hash}, {"$set": {"expires_at": expires_at}})

    def delete_session(self, token_hash: str) -> None:
        self._run(self._sessions.delete_one, {"_id": token_hash})

    def runs_for(self, user_id: str) -> list[dict]:
        """The runs a player is in, the newest first."""
        return self._run(lambda: list(self._runs.find({"members": user_id}).sort("created_at", -1)))

    def run_by_id(self, run_id: str) -> dict | None:
        return self._run(self._runs.find_one, {"_id": run_id})

    def run_by_invite(self, invite: str) -> dict | None:
        return self._run(self._runs.find_one, {"invite": invite})

    def create_run(self, run: dict) -> None:
        self._run(self._runs.insert_one, dict(run))

    def join_run(self, invite: str, user_id: str, max_players: int) -> bool:
        # One atomic update, so two people cannot both take the last place, and nobody joins a run they are in already.
        result = self._run(
            self._runs.update_one,
            {"invite": invite, "members": {"$ne": user_id}, f"members.{max_players - 1}": {"$exists": False}},
            {"$push": {"members": user_id}},
        )
        return result.modified_count == 1

    def leave_run(self, user_id: str, run_id: str, new_invite: str | None) -> None:
        # Delete the run if this is its only player, otherwise remove them.
        deleted = self._run(self._runs.find_one_and_delete, {"_id": run_id, "members": [user_id]})
        if deleted:
            self.delete_run(run_id)
        else:
            change: dict = {"$pull": {"members": user_id}}
            if new_invite:
                change["$set"] = {"invite": new_invite}
            self._run(self._runs.update_one, {"_id": run_id, "members": user_id}, change)

    def rename_run(self, run_id: str, name: str) -> None:
        self._run(self._runs.update_one, {"_id": run_id}, {"$set": {"name": name}})

    def delete_run(self, run_id: str) -> None:
        import re

        self._run(self._runs.delete_one, {"_id": run_id})
        self._run(self._links.delete_many, {"run_id": run_id})
        self._run(self._saves.delete_many, {"owner": {"$regex": f"^{re.escape(run_id)}/"}})
        self._run(self.extras.delete_one, {"_id": run_id})

    def links(self, run_id: str) -> list[dict]:
        return self._run(lambda: list(self._links.find({"run_id": run_id})
                                      .sort("created_at", 1)))

    def add_link(self, link: dict) -> None:
        try:
            self._run(self._links.insert_one, dict(link))
        except AlreadyInRun:  # what _run makes of any duplicate key
            raise AlreadyLinked from None

    def remove_link(self, run_id: str, link_id: str) -> None:
        self._run(self._links.delete_one, {"_id": link_id, "run_id": run_id})

    def create_pairing(self, code_hash: str, user_id: str, run_id: str, expires_at: datetime) -> None:
        self._run(self._pairings.delete_many, {"user_id": user_id})
        self._run(self._pairings.insert_one, {"_id": code_hash, "user_id": user_id, "run_id": run_id, "expires_at": expires_at})

    def take_pairing(self, code_hash: str, now: datetime) -> dict | None:
        # One atomic step, so a code cannot be used twice. The database removes expired ones late, so the time is checked here too.
        return self._run(self._pairings.find_one_and_delete, {"_id": code_hash, "expires_at": {"$gt": now}})

    def create_device(self, device: dict) -> None:
        self._run(self._devices.insert_one, dict(device))

    def device(self, token_hash: str) -> dict | None:
        return self._run(self._devices.find_one, {"_id": token_hash})

    def devices_for(self, user_id: str) -> list[dict]:
        return self._run(lambda: list(self._devices.find({"user_id": user_id}).sort("created_at", 1)))

    def delete_device(self, user_id: str, device_id: str) -> None:
        self._run(self._devices.delete_one, {"user_id": user_id, "device_id": device_id})

    def delete_devices(self, run_id: str, user_id: str | None = None) -> None:
        self._run(self._devices.delete_many, {"run_id": run_id, **({"user_id": user_id} if user_id else {})})

    def put_game_save(self, save: dict) -> None:
        self._run(self._game_saves.replace_one, {"_id": save["_id"]}, dict(save), upsert=True)

    def game_saves_for(self, user_id: str) -> list[dict]:
        # An anchored pattern on `_id` is answered from that index.
        return self._run(lambda: list(self._game_saves.find({"_id": {"$regex": "^" + re.escape(f"{user_id}:")}}, {"data": 0}).sort("updated_at", 1)))

    def game_save(self, user_id: str, rom: str) -> dict | None:
        return self._run(self._game_saves.find_one, {"_id": f"{user_id}:{rom}"})

    def delete_game_save(self, user_id: str, rom: str) -> None:
        self._run(self._game_saves.delete_one, {"_id": f"{user_id}:{rom}"})

    def delete_saves_of(self, owner: str) -> None:
        self._run(self._saves.delete_many, {"owner": owner})

    def delete_links_of(self, run_id: str, owner: str) -> None:
        # A link names each Pokémon "<owner>|<identity>" (links.py); what the run kept about those links goes with them.
        match = {"run_id": run_id, "refs": {"$regex": "^" + re.escape(f"{owner}|")}}
        gone = [one["_id"] for one in self._run(lambda: list(self._links.find(match, {"_id": 1})))]
        if not gone:
            return
        self._run(self._links.delete_many, match)
        self._run(self.extras.update_one, {"_id": run_id}, {"$unset": {f"fallen.{one}": "" for one in gone}, "$pull": {"dismissed": {"$in": gone}}})

    def forget_extras_of(self, run_id: str, user_id: str) -> None:
        self._run(self.extras.update_one, {"_id": run_id}, {"$unset": {f"missed.{user_id}": "", f"status.{user_id}": ""}})

    def delete_user_records(self, user_id: str) -> None:
        self._run(self._users.delete_one, {"_id": user_id})
        self._run(self._sessions.delete_many, {"user_id": user_id})
        self._run(self._pairings.delete_many, {"user_id": user_id})
        self._run(self._devices.delete_many, {"user_id": user_id})
        self._run(self._game_saves.delete_many, {"_id": {"$regex": "^" + re.escape(f"{user_id}:")}})

    def close(self) -> None:
        self.client.close()
