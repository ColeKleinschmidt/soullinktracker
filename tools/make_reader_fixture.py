"""Makes the golden fixture the web page's reader is tested against (web/src/emulator/gameReader.test.ts).

    .venv/Scripts/python -X utf8 tools/make_reader_fixture.py <4 MB dump of the emulator's main RAM> [out.json]

The dump is DS main memory (0x02000000 to 0x023FFFFF) from a running game, from the browser emulator or DeSmuME. The helper's Python reader (tools/helper/reader.py)
reads it, and every byte it looks at is kept, with the snapshot and the position it made. The page's TypeScript reader must make the same text from the same bytes, so
the two cannot drift apart. Writes only what was read (a few hundred KB of zeros in the PC are kept as a fill).
"""

from __future__ import annotations

import base64
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from tools.helper.reader import Reader  # noqa: E402

BASE = 0x2_0000_0000
RAM_START = 0x02000000
DEFAULT_OUT = Path(__file__).resolve().parent.parent / "web" / "src" / "emulator" / "fixtures" / "platinum.json"


class Recording:
    """The helper's Memory interface over one dump, remembering which DS addresses were read."""

    def __init__(self, ram: bytes) -> None:
        self.ram = ram
        self.reads: list[tuple[int, int]] = []

    def read(self, address: int, length: int):
        start = address - BASE
        if start < 0 or start + length > len(self.ram):
            return None
        if length != len(self.ram):  # the helper's check that the whole block can be read is not a read of the game
            self.reads.append((start, length))
        return self.ram[start:start + length]

    def find(self, needle: bytes):
        at = self.ram.find(needle)
        while at != -1:
            yield BASE + at
            at = self.ram.find(needle, at + 1)


def merged(reads: list[tuple[int, int]]) -> list[tuple[int, int]]:
    spans = sorted(set(reads))
    out: list[list[int]] = []
    for start, length in spans:
        if out and start <= out[-1][0] + out[-1][1]:
            out[-1][1] = max(out[-1][1], start + length - out[-1][0])
        else:
            out.append([start, length])
    return [(s, n) for s, n in out]


def main() -> None:
    ram = Path(sys.argv[1]).read_bytes()
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else DEFAULT_OUT
    memory = Recording(ram)
    reader = Reader(memory)
    assert reader.attach(), "the dump does not hold a game the helper knows"
    memory.reads.clear()
    first = reader.snapshot()
    second = reader.snapshot()
    position = reader.position()
    assert first.state == "ok" and first.text and position, "the dump must hold a loaded save"
    segments = []
    for start, length in merged(memory.reads):
        data = ram[start:start + length]
        if len(set(data)) == 1 and length > 64:
            segments.append({"address": RAM_START + start, "length": length, "fill": data[0]})
        else:
            segments.append({"address": RAM_START + start, "base64": base64.b64encode(data).decode("ascii")})
    out.parent.mkdir(parents=True, exist_ok=True)
    # A snapshot is 150 KB, mostly the PC: kept as its length, its SHA-256 and its first characters (to read in a failing test), not whole.
    kept = [{"length": len(s.text), "sha256": hashlib.sha256(s.text.encode("utf-8")).hexdigest(), "head": s.text[:300]} for s in (first, second)]
    out.write_text(json.dumps({"about": "Bytes of DS main memory the readers look at, and what the helper's Python reader made of them (tools/make_reader_fixture.py).",
                               "segments": segments, "snapshots": kept, "position": position}, indent=1) + "\n", encoding="utf-8")
    print(f"{out}: {len(segments)} segments, snapshot {len(first.text)} characters, position {position}")


if __name__ == "__main__":
    main()
