#!/usr/bin/env python3
"""Ask a running lua/save_dump.lua for a dump, without needing a key.

    .venv/Scripts/python tools/request_dump.py before

The script notices within about a second and writes lua/dumps/<name>.bin.
"""

import sys
from pathlib import Path

name = sys.argv[1] if len(sys.argv) > 1 else ""
Path(__file__).resolve().parent.parent.joinpath("lua", "dump.txt").write_text(name, encoding="utf-8")
print("Asked for a dump" + (f" called {name}" if name else "") + ". Check the Lua window and lua/dumps.")
