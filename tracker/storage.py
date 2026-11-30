"""Where tracked saves are kept.

Each save file is one document, so every update is atomic. A document's id
starts with its owner, which will be the signed-in user once accounts exist.
"""

from __future__ import annotations

import copy
from datetime import datetime, timezone
from typing import Protocol


class StorageError(RuntimeError):
    """The database could not be used. The message never includes secrets."""


class Store(Protocol):
    def load(self, save_id: str) -> dict | None: ...
    def latest(self, owner: str) -> dict | None: ...
    def save(self, document: dict) -> None: ...


class MemoryStore:
    """Forgets everything on exit. For tests and previews."""

    def __init__(self) -> None:
        self.documents: dict[str, dict] = {}

    def load(self, save_id: str) -> dict | None:
        return copy.deepcopy(self.documents.get(save_id))

    def latest(self, owner: str) -> dict | None:
        owned = [d for d in self.documents.values() if d["owner"] == owner]
        return copy.deepcopy(max(owned, key=lambda d: d["updated_at"], default=None))

    def save(self, document: dict) -> None:
        stored = copy.deepcopy(document)
        stored["updated_at"] = datetime.now(timezone.utc)
        self.documents[stored["_id"]] = stored


class MongoStore:
    def __init__(self, uri: str, database: str, timeout_ms: int = 8000) -> None:
        from pymongo import MongoClient

        try:
            self.client = MongoClient(uri, serverSelectionTimeoutMS=timeout_ms, tz_aware=True)
            self.client.admin.command("ping")
            self._saves = self.client[database]["saves"]
        except Exception as error:
            # The driver's message can contain the host or login, so drop it.
            raise StorageError(f"Could not connect to MongoDB ({type(error).__name__}).") from None

    def _run(self, action, *args, **kwargs):
        try:
            return action(*args, **kwargs)
        except Exception as error:
            raise StorageError(f"MongoDB request failed ({type(error).__name__}).") from None

    def load(self, save_id: str) -> dict | None:
        return self._run(self._saves.find_one, {"_id": save_id})

    def latest(self, owner: str) -> dict | None:
        return self._run(self._saves.find_one, {"owner": owner}, sort=[("updated_at", -1)])

    def save(self, document: dict) -> None:
        stored = {**document, "updated_at": datetime.now(timezone.utc)}
        self._run(self._saves.replace_one, {"_id": stored["_id"]}, stored, upsert=True)

    def close(self) -> None:
        self.client.close()
