"""Where players, runs and tracked saves are kept.

Each save file is one document, so every update is atomic. A save's id starts
with its owner: one player's place in one run.
"""

from __future__ import annotations

import copy
import threading
from datetime import datetime, timezone
from typing import Protocol


class StorageError(RuntimeError):
    """The database could not be used. The message never includes secrets."""


class AlreadyInRun(Exception):
    """A player can only be in one run at a time."""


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
    def delete_session(self, token_hash: str) -> None: ...

    def run_for(self, user_id: str) -> dict | None: ...
    def create_run(self, run: dict) -> None: ...
    def join_run(self, invite: str, user_id: str, max_players: int) -> bool: ...
    def leave_run(self, user_id: str, new_invite: str) -> None: ...
    def delete_run(self, run_id: str) -> None: ...
    def rename_run(self, run_id: str, name: str) -> None: ...

    def links(self, run_id: str) -> list[dict]: ...
    def add_link(self, link: dict) -> None: ...
    def remove_link(self, run_id: str, link_id: str) -> None: ...


class MemoryStore:
    """Forgets everything on exit. For tests and previews."""

    def __init__(self) -> None:
        self.documents: dict[str, dict] = {}
        self.users: dict[str, dict] = {}
        self.sessions: dict[str, tuple[str, datetime]] = {}
        self.runs: dict[str, dict] = {}
        self.link_documents: dict[str, dict] = {}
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

    def delete_session(self, token_hash: str) -> None:
        self.sessions.pop(token_hash, None)

    def _find_run(self, user_id: str) -> dict | None:
        return next((r for r in self.runs.values() if user_id in r["members"]), None)

    def run_for(self, user_id: str) -> dict | None:
        with self._runs_lock:
            return copy.deepcopy(self._find_run(user_id))

    def create_run(self, run: dict) -> None:
        with self._runs_lock:
            if any(self._find_run(member) for member in run["members"]):
                raise AlreadyInRun
            self.runs[run["_id"]] = copy.deepcopy(run)

    def join_run(self, invite: str, user_id: str, max_players: int) -> bool:
        with self._runs_lock:
            if self._find_run(user_id):
                raise AlreadyInRun
            for run in self.runs.values():
                if run["invite"] == invite and len(run["members"]) < max_players:
                    run["members"].append(user_id)
                    return True
            return False

    def leave_run(self, user_id: str, new_invite: str) -> None:
        with self._runs_lock:
            run = self._find_run(user_id)
            if run:
                run["members"].remove(user_id)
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


class MongoStore:
    def __init__(self, uri: str, database: str, timeout_ms: int = 8000,
                 one_run_per_player: bool = True) -> None:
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
            # Rules, fallen pairs and missed areas, which no game holds (see runview.py).
            self.extras = db["run_extras"]
            # The database itself enforces one run per player. Only the design
            # preview's mock data turns this off.
            if one_run_per_player:
                self._runs.create_index("members", unique=True)
            self._runs.create_index("invite", unique=True)
            self._sessions.create_index("expires_at", expireAfterSeconds=0)
            # Unique over every entry in the list: one link per Pokémon.
            self._links.create_index("refs", unique=True)
            self._links.create_index("run_id")
        except Exception as error:
            # The driver's message can contain the host or login, so drop it.
            raise StorageError(f"Could not connect to MongoDB ({type(error).__name__}).") from None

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

    def delete_session(self, token_hash: str) -> None:
        self._run(self._sessions.delete_one, {"_id": token_hash})

    def run_for(self, user_id: str) -> dict | None:
        return self._run(self._runs.find_one, {"members": user_id})

    def run_by_id(self, run_id: str) -> dict | None:
        return self._run(self._runs.find_one, {"_id": run_id})

    def create_run(self, run: dict) -> None:
        self._run(self._runs.insert_one, dict(run))

    def join_run(self, invite: str, user_id: str, max_players: int) -> bool:
        if self.run_for(user_id):
            raise AlreadyInRun
        # One atomic update, so two people cannot both take the last place.
        result = self._run(
            self._runs.update_one,
            {"invite": invite, f"members.{max_players - 1}": {"$exists": False}},
            {"$push": {"members": user_id}},
        )
        return result.modified_count == 1

    def leave_run(self, user_id: str, new_invite: str) -> None:
        # Delete the run if this is its only player, otherwise remove them.
        deleted = self._run(self._runs.find_one_and_delete, {"members": [user_id]})
        if deleted:
            self._run(self._links.delete_many, {"run_id": deleted["_id"]})
        else:
            self._run(self._runs.update_one, {"members": user_id},
                      {"$pull": {"members": user_id}, "$set": {"invite": new_invite}})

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

    def close(self) -> None:
        self.client.close()
