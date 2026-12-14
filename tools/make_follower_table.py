"""Which species have a following-Pokémon picture in pokeemerald-expansion, and the folder each is in.

The site loads these pictures from that project's repository (it keeps none of them): `graphics/pokemon/<folder>/overworld.png`, six pictures of 32 by 32 in a row (facing down,
up and left, two each; facing right is the left one turned round). This writes `web/src/emulator/followerFolders.json`, a map from the national number to the folder. The repository's
listing is read from GitHub (`tools/make_follower_table.py [listing.json]`, the listing being the answer of the git trees API for the branch, if it was saved already).
"""

from __future__ import annotations

import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BRANCH = "master"
TREE = f"https://api.github.com/repos/rh-hideout/pokeemerald-expansion/git/trees/{BRANCH}?recursive=1"
# Names the game's data and the project's folders spell differently.
ALIASES = {"nidoran": None, "nidoranf": "nidoran_f", "nidoranm": "nidoran_m", "mrmime": "mr_mime", "mimejr": "mime_jr", "farfetchd": "farfetchd", "hooh": "ho_oh", "porygonz": "porygon_z"}


def main() -> None:
    if len(sys.argv) > 1:
        listing = json.loads(Path(sys.argv[1]).read_text(encoding="utf8"))
    else:
        request = urllib.request.Request(TREE, headers={"User-Agent": "soullink-tracker-data/1.0"})
        listing = json.loads(urllib.request.urlopen(request).read())
    folders = {
        match.group(1)
        for entry in listing["tree"]
        if (match := re.fullmatch(r"graphics/pokemon/([a-z0-9_]+)/overworld\.png", entry["path"]))
    }
    names = json.loads((ROOT / "tracker" / "data" / "gen4.json").read_text(encoding="utf8"))["species"]
    table: dict[str, str] = {}
    missing = []
    for number in sorted(names, key=int):
        name = names[number]["name"]
        plain = re.sub(r"[^a-z0-9]", "", name.lower())
        if "♀" in name:
            plain = "nidoranf"
        elif "♂" in name:
            plain = "nidoranm"
        for guess in (ALIASES.get(plain), re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_"), plain):
            if guess and guess in folders:
                table[number] = guess
                break
        else:
            missing.append(f"{number} {name}")
    out = ROOT / "web" / "src" / "emulator" / "followerFolders.json"
    out.write_text(json.dumps(table, separators=(",", ":")) + "\n", encoding="utf8")
    print(f"{len(table)} species with a picture; none for: {', '.join(missing) or 'nothing missing'}")


if __name__ == "__main__":
    main()
