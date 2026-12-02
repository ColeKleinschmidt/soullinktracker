#!/usr/bin/env python3
"""Serves the mock run to the design preview, straight from MongoDB.

    .venv/Scripts/python tools/preview_server.py

There is no sign-in, so it only listens to this computer, only uses the mock
database, and is not part of the website. Seed it with tools/seed_mock_run.py.
"""

from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]

import uvicorn  # noqa: E402
from fastapi import Body, FastAPI, HTTPException, Request  # noqa: E402
from fastapi.responses import JSONResponse, Response  # noqa: E402
from seed_mock_run import APP_COLLECTION, ME, MOCK_DATABASE  # noqa: E402
from starlette.middleware.trustedhost import TrustedHostMiddleware  # noqa: E402

from tracker.accounts import AccountError, Accounts, Player  # noqa: E402
from tracker.config import setting  # noqa: E402
from tracker.links import Links, is_down, same_place_pairs, who_fell_first  # noqa: E402
from tracker.roster import ABSENT_SINCE  # noqa: E402
from tracker.service import Trackers  # noqa: E402
from tracker.storage import MongoStore, StorageError  # noqa: E402

PORT = 8790
# A run's soul link rules, until its players change them.
DEFAULT_RULES = {
    "autoLink": True, "autoFall": True, "typeClause": True, "shinyExemption": False, "dupesWarning": True,
    "nicknameWarning": True, "levelCap": 0,
    "firstEncounter": True, "staticsCount": True, "giftsCount": False, "tradesAllowed": False,
    "setMode": False, "noBattleItems": False, "wipeEndsRun": True,
}


def create_app(store: MongoStore) -> FastAPI:
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    database = store.client[MOCK_DATABASE]
    extras = database[APP_COLLECTION]

    @app.exception_handler(StorageError)
    async def storage_failed(_request: Request, error: StorageError):
        return JSONResponse({"detail": str(error)}, status_code=503)

    @app.exception_handler(AccountError)
    async def refused(_request: Request, error: AccountError):
        return JSONResponse({"detail": str(error)}, status_code=error.status)

    def my_runs() -> list[dict]:
        return list(database["runs"].find({"members": ME}).sort("created_at", -1))

    def viewer(run: str = "") -> Player:
        """The mock player, looking at the chosen run or else the newest."""
        user, runs = store.user(ME), my_runs()
        if not user or not runs:
            raise HTTPException(404, "No mock run yet. Run tools/seed_mock_run.py.")
        return Player(user, next((one for one in runs if one["_id"] == run), runs[0]))

    def links() -> Links:
        # Made fresh each time, so edits made in the database show up.
        return Links(store, Trackers(store))

    def own_page(request: Request) -> None:
        if request.headers.get("x-soul-link") != "1":
            raise HTTPException(403, "Missing request header.")

    def link_same_areas(player: Player) -> None:
        """Links what both players met in one area, as the real tracker would
        when new data arrives."""
        run_id = player.run["_id"]
        app_data = extras.find_one({"_id": run_id}) or {}
        rules = {**DEFAULT_RULES, **app_data.get("rules", {})}
        # Nothing links until the players have agreed on the rules.
        if app_data.get("rulesSet") is False or not rules["autoLink"] or not player.partner_key:
            return
        mine, theirs = ((store.latest(owner) or {"pokemon": {}})["pokemon"]
                        for owner in (player.tracking_key, player.partner_key))
        service = links()
        taken = {(side, link[side]) for link in service.list(player) for side in ("mine", "theirs")}

        def allowed(a: dict, b: dict) -> bool:
            exempt = rules["shinyExemption"] and (a["is_shiny"] or b["is_shiny"])
            return not rules["typeClause"] or exempt or a["types"][0] != b["types"][0]

        declined = {tuple(pair.split("|")) for pair in app_data.get("declined", [])}
        for ours, partners in same_place_pairs(mine, theirs, taken, allowed, declined):
            try:
                service.create(player, ours, partners)
            except AccountError:
                pass  # another request linked one of them first

    def sides(player: Player) -> tuple[dict, dict]:
        mine, theirs = ((store.latest(owner) or {"pokemon": {}})["pokemon"]
                        for owner in (player.tracking_key, player.partner_key))
        return mine, theirs

    def save_fall(run_id: str, link_id: str, pair: dict[str, dict]) -> None:
        # The pair is remembered as it was, so it survives a release or reset.
        # The filter keeps an earlier record if two requests arrive together.
        extras.update_one({"_id": run_id, f"fallen.{link_id}": {"$exists": False}}, {"$set": {
            f"fallen.{link_id}": {
                "at": datetime.now(timezone.utc),
                "first": who_fell_first(pair["mine"], pair["theirs"]),
                **{who: {k: v for k, v in entry.items() if k != ABSENT_SINCE}
                   for who, entry in pair.items()},
            }}})

    def record_falls(player: Player) -> None:
        """Marks pairs as fallen once either half faints, as the real tracker
        would when new data arrives, unless the run's rules turn that off."""
        run_id = player.run["_id"]
        app_data = extras.find_one({"_id": run_id}) or {}
        if app_data.get("rulesSet") is False or not player.partner_key:
            return
        automatic = {**DEFAULT_RULES, **app_data.get("rules", {})}["autoFall"]
        mine, theirs = sides(player)
        for link in links().list(player):
            link_id = link["id"]
            if link_id in app_data.get("fallen", {}):
                continue
            pair = {"mine": mine.get(link["mine"], {}), "theirs": theirs.get(link["theirs"], {})}
            down = any(is_down(entry) for entry in pair.values())
            if link_id in app_data.get("dismissed", []):
                # A player said this faint didn't count. Once both are back on
                # their feet, the next one counts again.
                if not down:
                    extras.update_one({"_id": run_id}, {"$pull": {"dismissed": link_id}})
            elif down and automatic:
                save_fall(run_id, link_id, pair)

    @app.get("/preview-api/map")
    def read_map(game: str):
        """The shared map pack for a game: built once, used by everyone."""
        found = database["map_packs"].find_one({"game": game}, sort=[("published", -1)])
        if not found:
            raise HTTPException(404, "No map has been built for this game yet.")
        return found["pack"]

    @app.get("/preview-api/map-picture")
    def read_map_picture(game: str, fingerprint: str, name: str):
        """One picture of the overworld: the whole thing small, or one square in detail."""
        found = database["map_pictures"].find_one({"_id": f"{game}:{fingerprint}:{name}"})
        if not found:
            raise HTTPException(404, "No such picture.")
        # A pack never changes, so browsers can keep its pictures for good.
        return Response(bytes(found["png"]), media_type="application/octet-stream" if name.endswith(".mask") else "image/png",
                        headers={"Cache-Control": "public, max-age=31536000, immutable"})

    @app.get("/preview-api/run")
    def read_run(run: str = ""):
        player = viewer(run)
        link_same_areas(player)
        record_falls(player)
        run_id = player.run["_id"]
        described = Accounts(store).describe(player)
        app_data = extras.find_one({"_id": run_id}) or {}
        accounts = {one["you"]: one for one in described["run"]["players"]}

        def side(owner: str | None, account: dict) -> dict:
            save = store.latest(owner) if owner else None
            save = save or {"pokemon": {}}
            user_id = owner.split("/")[-1] if owner else None
            return {
                "name": account["name"],
                "avatar_url": account["avatar_url"],
                "status": app_data.get("status", {}).get(user_id, "waiting"),
                "trainer": save.get("trainer"),
                "pokemon": [{k: v for k, v in entry.items() if k != ABSENT_SINCE}
                            for entry in save["pokemon"].values()],
            }

        def summary(one: dict) -> dict:
            partner = next((m for m in one["members"] if m != ME), None)
            return {"id": one["_id"], "name": one["name"], "game": one["game"],
                    "partner": (store.user(partner) or {}).get("name", "No partner yet")}

        created = {link["_id"]: link["created_at"] for link in store.links(run_id)}
        fallen = app_data.get("fallen", {})

        def fall(link_id: str) -> dict | None:
            record = fallen.get(link_id)
            return record and {**record, "at": record["at"].isoformat()}

        return {
            "database": MOCK_DATABASE,
            "runs": [summary(one) for one in my_runs()],
            "run": {"id": run_id, "name": described["run"]["name"], "game": player.run["game"]},
            "rules": {**DEFAULT_RULES, **app_data.get("rules", {})},
            "rulesSet": app_data.get("rulesSet", True),
            # Areas each player has marked as a lost encounter, by the game's area number.
            "missed": {who: app_data.get("missed", {}).get(owner.split("/")[-1], []) if owner else []
                       for who, owner in (("mine", player.tracking_key), ("theirs", player.partner_key))},
            "me": side(player.tracking_key, accounts[True]),
            "partner": side(player.partner_key, accounts.get(False, {"name": "Partner", "avatar_url": None})),
            "links": [{
                **link,
                "created_at": created[link["id"]].isoformat(),
                "fallen": fall(link["id"]),
            } for link in links().list(player)],
        }

    def known_link(player: Player, link_id: str) -> dict:
        found = next((one for one in links().list(player) if one["id"] == link_id), None)
        if not found:
            raise HTTPException(404, "That link no longer exists.")
        return found

    def update(player: Player, change: dict) -> dict:
        extras.update_one({"_id": player.run["_id"]}, change, upsert=True)
        return {}

    @app.post("/preview-api/link")
    def link(request: Request, run: str = "", mine: str = Body(), theirs: str = Body()):
        own_page(request)
        player = viewer(run)
        links().create(player, mine, theirs)
        return update(player, {"$pull": {"declined": f"{mine}|{theirs}"}})

    @app.post("/preview-api/unlink")
    def unlink(request: Request, run: str = "", id: str = Body(embed=True)):
        own_page(request)
        player = viewer(run)
        pair = known_link(player, id)
        links().remove(player, id)
        # Remembered, so this pair isn't linked again on its own.
        return update(player, {"$unset": {f"fallen.{id}": ""},
                               "$addToSet": {"declined": f"{pair['mine']}|{pair['theirs']}"}})

    @app.post("/preview-api/fall")
    def fall_by_hand(request: Request, run: str = "", id: str = Body(embed=True)):
        own_page(request)
        player = viewer(run)
        pair = known_link(player, id)
        mine, theirs = sides(player)
        update(player, {"$pull": {"dismissed": id}})
        save_fall(player.run["_id"], id, {"mine": mine.get(pair["mine"], {}), "theirs": theirs.get(pair["theirs"], {})})
        return {}

    @app.post("/preview-api/revive")
    def revive(request: Request, run: str = "", id: str = Body(embed=True)):
        own_page(request)
        player = viewer(run)
        known_link(player, id)
        return update(player, {"$unset": {f"fallen.{id}": ""}, "$addToSet": {"dismissed": id}})

    @app.post("/preview-api/blame")
    def blame(request: Request, run: str = "", id: str = Body(), first: str = Body()):
        own_page(request)
        player = viewer(run)
        known_link(player, id)
        if first not in ("mine", "theirs"):
            raise HTTPException(400, "Choose whose Pokémon fainted first.")
        return update(player, {"$set": {f"fallen.{id}.first": first}})

    @app.post("/preview-api/missed")
    def missed(request: Request, run: str = "", area: int = Body(), missed: bool = Body()):
        own_page(request)
        player = viewer(run)
        # An area, or a gift or static taken there (1,000,000 + area x 1000 + species).
        if not (0 < area < 1000 or 1_000_000 < area < 1_000_000 + 1000 * 1000):
            raise HTTPException(400, "Unknown area.")
        # Each player marks only their own.
        return update(player, {"$addToSet" if missed else "$pull": {f"missed.{ME}": area}})

    @app.post("/preview-api/rules")
    def rules(request: Request, run: str = "", rules: dict = Body(), confirm: bool = Body(False)):
        own_page(request)
        player = viewer(run)
        for name, value in rules.items():
            if name not in DEFAULT_RULES or type(value) is not type(DEFAULT_RULES[name]):
                raise HTTPException(400, "Unknown rule.")
        if not 0 <= rules.get("levelCap", 0) <= 100:
            raise HTTPException(400, "The level cap must be from 0 to 100.")
        change = {f"rules.{name}": value for name, value in rules.items()}
        if confirm:
            change["rulesSet"] = True
        return update(player, {"$set": change}) if change else {}

    return app


def main() -> None:
    uri = setting("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI in .env.")
    try:
        store = MongoStore(uri, MOCK_DATABASE, one_run_per_player=False)
    except StorageError as error:
        raise SystemExit(str(error))
    print(f"Preview data from '{MOCK_DATABASE}' on http://127.0.0.1:{PORT}", flush=True)
    uvicorn.run(create_app(store), host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
