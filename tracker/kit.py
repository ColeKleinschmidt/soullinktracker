"""The download players get: the Lua script and its instructions."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

LUA_DIR = Path(__file__).resolve().parent.parent / "lua"
FILENAME = "SoulLinkTracker.zip"
# No folder inside the zip: Windows "Extract All" already makes one named after it.
CONTENTS = ("soullink_reader.lua", "READ ME.txt")


def build_kit(folder: Path = LUA_DIR) -> bytes:
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        for name in CONTENTS:
            text = (folder / name).read_text(encoding="utf-8")
            # Windows line endings, so any editor shows the files correctly.
            archive.writestr(name, text.replace("\r\n", "\n").replace("\n", "\r\n"))
    return output.getvalue()
