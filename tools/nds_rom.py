"""Read-only access to the files inside an .nds game file."""

from __future__ import annotations

import struct
from pathlib import Path


class Rom:
    def __init__(self, path: str | Path) -> None:
        self.data = Path(path).read_bytes()
        self.code = self.data[0x0C:0x10].decode("ascii", "replace")
        self.revision = self.data[0x1E]
        self._program = struct.unpack_from("<I", self.data, 0x20)[0], struct.unpack_from("<I", self.data, 0x2C)[0]
        names, _, table, table_size = struct.unpack_from("<IIII", self.data, 0x40)
        self._files = [struct.unpack_from("<II", self.data, table + 8 * i) for i in range(table_size // 8)]
        self.paths: dict[str, int] = {}
        self._walk(names, 0xF000, "")

    def _walk(self, names: int, directory: int, prefix: str) -> None:
        offset, file_id, _ = struct.unpack_from("<IHH", self.data, names + 8 * (directory & 0x0FFF))
        at = names + offset
        while True:
            length = self.data[at]
            at += 1
            if not length:
                return
            name = self.data[at:at + (length & 0x7F)].decode("ascii", "replace")
            at += length & 0x7F
            if length & 0x80:
                child = struct.unpack_from("<H", self.data, at)[0]
                at += 2
                self._walk(names, child, f"{prefix}{name}/")
            else:
                self.paths[prefix + name] = file_id
                file_id += 1

    def file(self, path: str) -> bytes:
        start, end = self._files[self.paths[path]]
        return self.data[start:end]

    def program(self) -> bytes:
        """The main program, where some of the game's tables are built in."""
        offset, size = self._program
        return self.data[offset:offset + size]


def archive(blob: bytes) -> list[bytes]:
    """The files inside a NARC archive."""
    if blob[:4] != b"NARC":
        raise ValueError("not a NARC archive")
    at = struct.unpack_from("<H", blob, 0x0C)[0]
    size, count = struct.unpack_from("<II", blob, at + 4)
    entries = [struct.unpack_from("<II", blob, at + 12 + 8 * i) for i in range(count)]
    names = at + size
    base = names + struct.unpack_from("<I", blob, names + 4)[0] + 8
    return [blob[base + start:base + end] for start, end in entries]
