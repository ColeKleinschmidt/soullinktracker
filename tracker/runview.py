"""What the run screens show, and what a player can change there.

Besides the Pokémon read from each game, a run keeps a few things no game holds:
the rules, Pokémon (a Soul Link's pairs) confirmed as fallen and areas marked as missed. They are
saved next to the run in the `run_extras` collection. The same code serves the
website and the local design preview.
"""

from __future__ import annotations

import hashlib
import re
import time
from datetime import datetime, timezone
from typing import Callable

from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response

from .accounts import MAX_RUNS, AccountError, Accounts, Player
from .catalogue import mode_of
from .links import Links, is_down, same_place_pairs, who_fell_first
from .roster import ABSENT_SINCE
from .service import Trackers
from .storage import MongoStore

# A run's soul link rules, until its players change them.
DEFAULT_RULES = {
    "autoLink": True, "autoFall": True, "ignoreEarlyDeaths": True, "typeClause": True, "shinyExemption": False, "dupesWarning": True,
    "nicknameWarning": True, "levelCap": 0, "levelCapAuto": True, "showKeyTrainers": True,
    "firstEncounter": True, "staticsCount": True, "giftsCount": False, "tradesAllowed": False, "partnerTrades": True, "partnerBattles": True,
    "setMode": False, "noBattleItems": False, "wipeEndsRun": True,
}

# Rules that existed briefly and are gone. Pages still holding them are not an error.
RETIRED_RULES = {"capTrainer", "showNextTrainer"}


class RunViews:
    def __init__(self, store: MongoStore, accounts: Accounts, trackers: Trackers, live_status: bool = True) -> None:
        # `live_status` asks the tracker whether each game is connected; the mock data just says.
        self.trackers = trackers
        self.live_status = live_status
        self.store = store
        self.accounts = accounts
        self.links = Links(store, trackers)
        self._given_cache: dict[str, tuple[float, set[tuple[int, int]]]] = {}
        self.extras = store.extras
        # A run's Pokémon are described with its game's own data (types, base HP, moves: a hack changes them), which the trackers read from the game's newest pack.
        trackers.dex_source = self.dex_of

    def dex_of(self, game: str) -> dict | None:
        """The dex of a game's newest map pack, read out of its ROM (tools/build_dex.py), or None when it has none."""
        found = self.extras.database["map_packs"].find_one({"game": game}, {"pack.dex": 1}, sort=[("published", -1)])
        return ((found or {}).get("pack") or {}).get("dex") or None

    def rule(self, run_id: str, name: str):
        """One of a run's rules as it is now (the default until the players set it)."""
        app_data = self.extras.find_one({"_id": run_id}) or {}
        return {**DEFAULT_RULES, **app_data.get("rules", {})}.get(name, DEFAULT_RULES[name])

    # Reading ------------------------------------------------------------

    def read(self, player: Player, write: bool = True) -> dict:
        """The run as the player sees it. `write` is false for the public example, which never changes."""
        run_id = player.run["_id"]
        if write:
            self._link_same_areas(player)
            self._record_falls(player)
        described = self.accounts.describe(player)
        app_data = self.extras.find_one({"_id": run_id}) or {}
        accounts = {one["you"]: one for one in described["run"]["players"]}
        me = player.user["_id"]

        def side(owner: str | None, account: dict) -> dict:
            save = (self.store.latest(owner) if owner else None) or {"pokemon": {}}
            user_id = owner.split("/")[-1] if owner else None
            status, message = app_data.get("status", {}).get(user_id, "waiting"), ""
            if write and self.live_status and owner:
                status, message = self.trackers.get(owner).status()
            return {
                "name": account["name"],
                "avatar_url": account["avatar_url"],
                "status": status,
                "message": message,
                "trainer": save.get("trainer"),
                # Numbers of the trainers beaten, from the game's own flags.
                "defeated": save.get("defeated"),
                # What the player named their rival in the game, if the reader sends it.
                "rival": save.get("rival"),
                # 0 for a boy, 1 for a girl: which head icon marks them on the map.
                "gender": save.get("gender"),
                # The flags of the items picked up off the ground (see platinum.ITEM_FLAGS), to tick them off on the map.
                "item_flags": save.get("item_flags"),
                # The handed-over items the game has recorded as given, by "area:item" (see platinum.GIFT_FLAGS).
                "gifts": save.get("gifts"),
                # The numbers of the items this save has ever had in its bag or held by a Pokémon (see TrackerService._apply), so the map can tick what is handed over.
                "items_seen": save.get("items_seen"),
                # Where the player is in the game, {map, x, z, facing}, while the game is being read (kept in memory, never stored).
                "location": self.trackers.get(owner).location() if write and self.live_status and owner else None,
                # How the game is being read ("helper", "page" or None), for the Run page's line about each player.
                "via": self.trackers.get(owner).via() if write and self.live_status and owner else None,
                # For each trainer beaten while the tracker was watching: the party that won.
                "beaten_with": save.get("beaten_with"),
                "pokemon": [{k: v for k, v in entry.items() if k != ABSENT_SINCE}
                            for entry in save["pokemon"].values()],
            }

        created = {link["_id"]: link["created_at"] for link in self.store.links(run_id)}
        fallen = app_data.get("fallen", {})

        def fall(link_id: str) -> dict | None:
            record = fallen.get(link_id)
            return record and {**record, "at": record["at"].isoformat()}

        return {
            "runs": self.summaries(player),
            "maxRuns": MAX_RUNS,
            "run": {"id": run_id, "name": described["run"]["name"], "game": player.run["game"], "mode": mode_of(player.run)},
            "rules": {**DEFAULT_RULES, **{name: value for name, value in app_data.get("rules", {}).items() if name in DEFAULT_RULES}},
            "rulesSet": app_data.get("rulesSet", False),
            # Areas each player has marked as a lost encounter, by the game's area number.
            "missed": {who: app_data.get("missed", {}).get(owner.split("/")[-1], []) if owner else []
                       for who, owner in (("mine", player.tracking_key), ("theirs", player.partner_key))},
            "me": side(player.tracking_key, accounts[True]),
            "partner": side(player.partner_key, accounts.get(False, {"name": "Partner", "avatar_url": None})),
            "links": [{
                **link,
                "created_at": created[link["id"]].isoformat(),
                "fallen": fall(link["id"]),
            } for link in self.links.list(player)],
            # A Nuzlocke has no pairs: each Pokémon that fell is remembered on its own, as it was.
            "fallen": self._graves(fallen) if mode_of(player.run) == "nuzlocke" else [],
        }

    @staticmethod
    def _graves(fallen: dict) -> list[dict]:
        """A solo run's fallen Pokémon, the oldest first."""
        return sorted(({"id": key, "at": record["at"].isoformat(), "mon": record["mine"]} for key, record in fallen.items()), key=lambda one: one["at"])

    def summaries(self, player: Player) -> list[dict]:
        """The runs the player can switch between (the newest first), each with its partner's name."""
        def partner_of(run: dict) -> str:
            if mode_of(run) == "nuzlocke":
                return ""
            partner = next((m for m in run["members"] if m != player.user["_id"]), None)
            return (self.store.user(partner) or {}).get("name", "No partner yet") if partner else "No partner yet"
        return [{"id": one["_id"], "name": one["name"], "game": one["game"], "mode": mode_of(one), "partner": partner_of(one)}
                for one in (player.runs or (player.run,))]

    def _sides(self, player: Player) -> tuple[dict, dict]:
        mine, theirs = ((self.store.latest(owner) or {"pokemon": {}})["pokemon"]
                        for owner in (player.tracking_key, player.partner_key))
        return mine, theirs

    def _given(self, game: str) -> set[tuple[int, int]]:
        """(area, species) of the gifts, statics and trades in the game's map, kept for a minute."""
        now = time.monotonic()
        kept = self._given_cache.get(game)
        if kept and now - kept[0] < 60:
            return kept[1]
        found = self.extras.database["map_packs"].find_one(
            {"game": game}, {"pack.areas.id": 1, "pack.areas.special": 1}, sort=[("published", -1)])
        given = {(area["id"], one["species"]) for area in (found or {}).get("pack", {}).get("areas", [])
                 for one in area.get("special", []) if one["kind"] in ("Gift", "Static", "Trade", "Egg")}
        self._given_cache[game] = (now, given)
        return given

    def _link_same_areas(self, player: Player) -> None:
        """Links what both players met in one area, as new data arrives."""
        run_id = player.run["_id"]
        app_data = self.extras.find_one({"_id": run_id}) or {}
        rules = {**DEFAULT_RULES, **{name: value for name, value in app_data.get("rules", {}).items() if name in DEFAULT_RULES}}
        # Nothing links until the players have agreed on the rules.
        if not app_data.get("rulesSet", False) or not rules["autoLink"] or not player.partner_key:
            return
        mine, theirs = self._sides(player)
        taken = {(side, link[side]) for link in self.links.list(player) for side in ("mine", "theirs")}
        # A Pokémon one player traded to the other is the same Pokémon in both lists (marked traded on the giver's side): it is already part of whatever link it had, so it is not
        # paired again as the receiver's own catch.
        given_by_me = {key for key, entry in mine.items() if entry["location"] == "traded"}
        given_by_them = {key for key, entry in theirs.items() if entry["location"] == "traded"}
        mine = {key: entry for key, entry in mine.items() if key not in given_by_them}
        theirs = {key: entry for key, entry in theirs.items() if key not in given_by_me}

        def allowed(a: dict, b: dict) -> bool:
            exempt = rules["shinyExemption"] and (a["is_shiny"] or b["is_shiny"])
            return not rules["typeClause"] or exempt or a["types"][0] != b["types"][0]

        declined = {tuple(pair.split("|")) for pair in app_data.get("declined", [])}
        for ours, partners in same_place_pairs(mine, theirs, taken, allowed, declined, self._given(player.run["game"])):
            try:
                self.links.create(player, ours, partners)
            except AccountError:
                pass  # another request linked one of them first

    def _save_fall(self, run_id: str, link_id: str, pair: dict[str, dict]) -> None:
        # The pair is remembered as it was, so it survives a release or reset.
        # The filter keeps an earlier record if two requests arrive together.
        self.extras.update_one({"_id": run_id, f"fallen.{link_id}": {"$exists": False}}, {"$set": {
            f"fallen.{link_id}": {
                "at": datetime.now(timezone.utc),
                "first": who_fell_first(pair["mine"], pair["theirs"]),
                **{who: {k: v for k, v in entry.items() if k != ABSENT_SINCE} for who, entry in pair.items()},
            }}})

    def _record_falls(self, player: Player) -> None:
        """Marks pairs as fallen once either half faints, unless the run's rules turn that off."""
        run_id = player.run["_id"]
        app_data = self.extras.find_one({"_id": run_id}) or {}
        if mode_of(player.run) == "nuzlocke":
            self._record_solo_falls(player, app_data)
            return
        if not app_data.get("rulesSet", False) or not player.partner_key:
            return
        rules = {**DEFAULT_RULES, **app_data.get("rules", {})}
        automatic = rules["autoFall"]
        mine, theirs = self._sides(player)
        # Before anyone has caught anything, the only Pokémon are the starters: a faint then doesn't count.
        if rules["ignoreEarlyDeaths"] and not any(
                sum(1 for entry in side.values() if not entry.get("is_egg")) > 1 for side in (mine, theirs)):
            return
        for link in self.links.list(player):
            link_id = link["id"]
            if link_id in app_data.get("fallen", {}):
                continue
            pair = {"mine": mine.get(link["mine"], {}), "theirs": theirs.get(link["theirs"], {})}
            down = any(is_down(entry) for entry in pair.values())
            if link_id in app_data.get("dismissed", []):
                # A player said this faint didn't count. Once both are back on
                # their feet, the next one counts again.
                if not down:
                    self.extras.update_one({"_id": run_id}, {"$pull": {"dismissed": link_id}})
            elif down and automatic:
                self._save_fall(run_id, link_id, pair)

    def _save_solo_fall(self, run_id: str, key: str, entry: dict) -> None:
        # As _save_fall, for one Pokémon on its own: the record is kept as it was, and an earlier one is kept if two requests arrive together.
        self.extras.update_one({"_id": run_id, f"fallen.{key}": {"$exists": False}}, {"$set": {
            f"fallen.{key}": {"at": datetime.now(timezone.utc), "first": None,
                              "mine": {k: v for k, v in entry.items() if k != ABSENT_SINCE}}}})

    def _record_solo_falls(self, player: Player, app_data: dict) -> None:
        """A Nuzlocke: a Pokémon is marked fallen once it faints in the party, unless the run's rules turn that off. One a player said did not count stays unmarked until it is on its feet
        again, as for a pair."""
        if not app_data.get("rulesSet", False):
            return
        rules = {**DEFAULT_RULES, **app_data.get("rules", {})}
        if not rules["autoFall"]:
            return
        run_id = player.run["_id"]
        mine = (self.store.latest(player.tracking_key) or {"pokemon": {}})["pokemon"]
        # Before anything has been caught, the only Pokémon is the starter: a faint then doesn't count.
        if rules["ignoreEarlyDeaths"] and sum(1 for entry in mine.values() if not entry.get("is_egg")) <= 1:
            return
        fallen, dismissed = app_data.get("fallen", {}), app_data.get("dismissed", [])
        for key, entry in mine.items():
            if key in fallen:
                continue
            down = is_down(entry)
            if key in dismissed:
                if not down:
                    self.extras.update_one({"_id": run_id}, {"$pull": {"dismissed": key}})
            elif down:
                self._save_solo_fall(run_id, key, entry)

    # Changing -----------------------------------------------------------

    def _update(self, player: Player, change: dict) -> dict:
        self.extras.update_one({"_id": player.run["_id"]}, change, upsert=True)
        return {}

    def _known_link(self, player: Player, link_id: str) -> dict:
        found = next((one for one in self.links.list(player) if one["id"] == link_id), None)
        if not found:
            raise HTTPException(404, "That link no longer exists.")
        return found

    def _solo(self, player: Player) -> bool:
        return mode_of(player.run) == "nuzlocke"

    def _own_mon(self, player: Player, key: str) -> dict:
        """One of the player's own Pokémon in a Nuzlocke, by its identity."""
        found = (self.store.latest(player.tracking_key) or {"pokemon": {}})["pokemon"].get(key) if POKEMON_KEY.match(key) else None
        if not found:
            raise HTTPException(404, "That Pokémon isn't in your save.")
        return found

    def link(self, player: Player, mine: str, theirs: str) -> dict:
        if self._solo(player):
            raise HTTPException(409, "A Nuzlocke has no partner to link with.")
        self.links.create(player, mine, theirs)
        return self._update(player, {"$pull": {"declined": f"{mine}|{theirs}"}})

    def unlink(self, player: Player, link_id: str) -> dict:
        if self._solo(player):
            raise HTTPException(409, "A Nuzlocke has no links.")
        pair = self._known_link(player, link_id)
        self.links.remove(player, link_id)
        # Remembered, so this pair isn't linked again on its own.
        return self._update(player, {"$unset": {f"fallen.{link_id}": ""},
                                     "$addToSet": {"declined": f"{pair['mine']}|{pair['theirs']}"}})

    def fall(self, player: Player, link_id: str) -> dict:
        if self._solo(player):
            # In a Nuzlocke the id is the Pokémon's own identity.
            self._update(player, {"$pull": {"dismissed": link_id}})
            self._save_solo_fall(player.run["_id"], link_id, self._own_mon(player, link_id))
            return {}
        pair = self._known_link(player, link_id)
        mine, theirs = self._sides(player)
        self._update(player, {"$pull": {"dismissed": link_id}})
        self._save_fall(player.run["_id"], link_id,
                        {"mine": mine.get(pair["mine"], {}), "theirs": theirs.get(pair["theirs"], {})})
        return {}

    def revive(self, player: Player, link_id: str) -> dict:
        if not self._solo(player):
            self._known_link(player, link_id)
        elif not POKEMON_KEY.match(link_id):
            raise HTTPException(404, "That Pokémon isn't in your save.")
        return self._update(player, {"$unset": {f"fallen.{link_id}": ""}, "$addToSet": {"dismissed": link_id}})

    def blame(self, player: Player, link_id: str, first: str) -> dict:
        if self._solo(player):
            raise HTTPException(409, "A Nuzlocke has no pair to blame.")
        self._known_link(player, link_id)
        if first not in ("mine", "theirs"):
            raise HTTPException(400, "Choose whose Pokémon fainted first.")
        return self._update(player, {"$set": {f"fallen.{link_id}.first": first}})

    def missed(self, player: Player, area: int, missed: bool) -> dict:
        # An area, or a gift or static taken there (1,000,000 + area x 1000 + species).
        if not (0 < area < 1000 or 1_000_000 < area < 1_000_000 + 1000 * 1000):
            raise HTTPException(400, "Unknown area.")
        # Each player marks only their own.
        return self._update(player, {"$addToSet" if missed else "$pull": {f"missed.{player.user['_id']}": area}})

    def rules(self, player: Player, rules: dict, confirm: bool) -> dict:
        # A rule that was tried and dropped may still be in what an open page sends back.
        rules = {name: value for name, value in rules.items() if name not in RETIRED_RULES}
        for name, value in rules.items():
            if name not in DEFAULT_RULES or type(value) is not type(DEFAULT_RULES[name]):
                raise HTTPException(400, "Unknown rule.")
        if not 0 <= rules.get("levelCap", 0) <= 100:
            raise HTTPException(400, "The level cap must be from 0 to 100.")
        change = {f"rules.{name}": value for name, value in rules.items()}
        if confirm:
            change["rulesSet"] = True
        return self._update(player, {"$set": change}) if change else {}


# A Pokémon's identity as the reader makes it (pk4.Pokemon.key): used as a name inside the run's record, so nothing else is let in.
POKEMON_KEY = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{8}$")
PICTURE_NAME = re.compile(r"^(\d{1,3}_\d{1,3}|overview)\.png$")
PACK_PART = re.compile(r"^[a-z0-9-]{1,40}$")
FINGERPRINT = re.compile(r"^[0-9a-f]{20}$")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_PICTURE_BYTES = 8 * 1024 * 1024


def add_run_routes(app: FastAPI, views: RunViews, prefix: str, player_of: Callable[[Request], Player],
                   guard: Callable[[Request], None], admin: Callable[[Request], None] | None = None) -> None:
    """The routes the run screens use. `player_of` says who is asking and `guard`
    refuses requests that didn't come from the app's own page."""
    database = views.extras.database

    @app.get(f"{prefix}/run")
    def read_run(request: Request):
        return views.read(player_of(request))

    def post(name: str, action):
        @app.post(f"{prefix}/run/{name}")
        def handler(request: Request, body: dict = Body()):
            guard(request)
            return action(player_of(request), body)
        return handler

    def text(body: dict, name: str) -> str:
        value = body.get(name)
        if not isinstance(value, str):
            raise HTTPException(400, f"Missing '{name}'.")
        return value

    post("link", lambda p, b: views.link(p, text(b, "mine"), text(b, "theirs")))
    post("unlink", lambda p, b: views.unlink(p, text(b, "id")))
    post("fall", lambda p, b: views.fall(p, text(b, "id")))
    post("revive", lambda p, b: views.revive(p, text(b, "id")))
    post("blame", lambda p, b: views.blame(p, text(b, "id"), text(b, "first")))

    def missed(p: Player, b: dict) -> dict:
        if type(b.get("area")) is not int or type(b.get("missed")) is not bool:
            raise HTTPException(400, "Missing details.")
        return views.missed(p, b["area"], b["missed"])

    def rules(p: Player, b: dict) -> dict:
        if type(b.get("rules")) is not dict:
            raise HTTPException(400, "Missing rules.")
        return views.rules(p, b["rules"], b.get("confirm") is True)

    post("missed", missed)
    post("rules", rules)

    # The map of a game is built once and shared by everyone.
    @app.get(f"{prefix}/map")
    def read_map(game: str, request: Request):
        found = database["map_packs"].find_one({"game": game}, sort=[("published", -1)])
        if not found:
            raise HTTPException(404, "No map has been built for this game yet.")
        # Pictures the map's editor has changed, with when, so browsers fetch the new ones.
        key = found["_id"]
        edits = {doc["name"]: int(doc["updated_at"].timestamp() * 1000)
                 for doc in database["map_overrides"].find({"pack": key}, {"name": 1, "updated_at": 1})}
        pack = {**found["pack"], "edits": edits} if edits else found["pack"]
        # Where the editor moved markers to, by area number (and, for a place's other entrances, the number, a colon and the
        # entrance's place in its list).
        moved = (database["map_markers"].find_one({"_id": key}) or {}).get("positions", {})
        if moved:
            def placed(area: dict) -> dict:
                one = {**area, "at": moved.get(str(area["id"]), area["at"])}
                if area.get("entrances"):
                    # An entrance is a door ([x, y, the room it opens into, where you arrive]): moving it changes where it stands, not where it leads.
                    one["entrances"] = [[*moved[f"{area['id']}:{n}"][:2], *door[2:]] if f"{area['id']}:{n}" in moved else door
                                        for n, door in enumerate(area["entrances"])]
                return one

            pack = {**pack, "areas": [placed(area) for area in pack["areas"]]}
            # The shops' markers move the same way ("shop-" and the shop's number).
            if pack.get("shops"):
                pack = {**pack, "shops": [{**shop, "at": moved.get(f"shop-{shop['id']}", shop["at"])} for shop in pack["shops"]]}
        # About three quarters of a megabyte, asked for by every page load. The tag is made from the body itself (not from the pack's id or its published time: update_trainers.py
        # changes a published pack in place), so a page that has the map gets "unchanged" and nothing else. The server still builds it; what is saved is the sending.
        body = JSONResponse(jsonable_encoder(pack)).body
        tag = f'W/"{hashlib.sha1(body).hexdigest()}"'
        if tag in [one.strip() for one in request.headers.get("if-none-match", "").split(",")]:
            return Response(status_code=304, headers={"ETag": tag})
        return Response(body, media_type="application/json", headers={"ETag": tag})

    @app.get(f"{prefix}/map-picture")
    def read_map_picture(game: str, fingerprint: str, name: str):
        # An edited picture takes the place of the one the pack was built with.
        found = (database["map_overrides"].find_one({"_id": f"{game}:{fingerprint}:{name}"})
                 or database["map_pictures"].find_one({"_id": f"{game}:{fingerprint}:{name}"}))
        if not found:
            raise HTTPException(404, "No such picture.")
        # A pack never changes, so browsers can keep its pictures for good.
        return Response(bytes(found["png"]), media_type="image/png",
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})

    if admin is None:
        return

    # The map editor. Only whoever `admin` lets through may change pictures; everyone else is refused.
    def pack_key(game: str, fingerprint: str) -> str:
        if not PACK_PART.match(game) or not FINGERPRINT.match(fingerprint):
            raise HTTPException(400, "That isn't a map pack.")
        key = f"{game}:{fingerprint}"
        if not database["map_packs"].find_one({"_id": key}, {"_id": 1}):
            raise HTTPException(404, "No such map pack.")
        return key

    @app.get(f"{prefix}/admin/packs")
    def list_packs(request: Request):
        admin(request)
        packs = database["map_packs"].find({}, {"game": 1, "published": 1, "pack.fingerprint": 1, "pack.width": 1,
                                                  "pack.height": 1}).sort("published", -1)
        return [{"game": one["game"], "fingerprint": one["pack"]["fingerprint"], "published": one["published"].isoformat(),
                 "edited": database["map_overrides"].count_documents({"pack": one["_id"]})} for one in packs]

    @app.put(f"{prefix}/admin/map-picture")
    async def put_picture(request: Request, game: str, fingerprint: str, name: str):
        admin(request)
        guard(request)
        key = pack_key(game, fingerprint)
        if not PICTURE_NAME.match(name):
            raise HTTPException(400, "That isn't a picture of the map.")
        data = await request.body()
        if not data.startswith(PNG_SIGNATURE) or len(data) > MAX_PICTURE_BYTES:
            raise HTTPException(400, "That isn't a PNG, or it is too big.")
        from bson import Binary

        now = datetime.now(timezone.utc)
        database["map_overrides"].replace_one(
            {"_id": f"{key}:{name}"},
            {"_id": f"{key}:{name}", "pack": key, "name": name, "png": Binary(data), "updated_at": now}, upsert=True)
        return {"version": int(now.timestamp() * 1000)}

    @app.delete(f"{prefix}/admin/map-picture")
    def revert_picture(request: Request, game: str, fingerprint: str, name: str):
        admin(request)
        guard(request)
        key = pack_key(game, fingerprint)
        if not PICTURE_NAME.match(name):
            raise HTTPException(400, "That isn't a picture of the map.")
        database["map_overrides"].delete_one({"_id": f"{key}:{name}"})
        return {}

    @app.delete(f"{prefix}/admin/map-edits")
    def revert_all(request: Request, game: str, fingerprint: str):
        admin(request)
        guard(request)
        key = pack_key(game, fingerprint)
        database["map_overrides"].delete_many({"pack": key})
        database["map_markers"].delete_one({"_id": key})
        return {}

    @app.put(f"{prefix}/admin/map-markers")
    def put_markers(request: Request, game: str, fingerprint: str, positions: dict = Body(...)):
        """Where each area's marker sits, by area number, as [x, y] in tiles. Replaces what was saved. A shop is "shop-" and its
        number; one of a place's other entrances is the place's number, a colon and its place in the list ("50:2")."""
        admin(request)
        guard(request)
        key = pack_key(game, fingerprint)
        pack = database["map_packs"].find_one({"_id": key}, {"pack.areas.id": 1, "pack.areas.entrances": 1, "pack.shops.id": 1})
        known = {str(area["id"]) for area in pack["pack"]["areas"]} | {f"shop-{shop['id']}" for shop in pack["pack"].get("shops", [])}
        known |= {f"{area['id']}:{n}" for area in pack["pack"]["areas"] for n in range(len(area.get("entrances", [])))}
        clean = {}
        for area, spot in positions.items():
            if area not in known or not (isinstance(spot, list) and len(spot) == 2 and all(type(v) is int and 0 <= v < 100000 for v in spot)):
                raise HTTPException(400, "That isn't a marker position.")
            clean[area] = spot
        database["map_markers"].replace_one({"_id": key}, {"_id": key, "pack": key, "positions": clean}, upsert=True)
        return {}
