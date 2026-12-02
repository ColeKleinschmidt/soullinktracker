"""Reads the game's trainer pictures: one battle sprite for each trainer class.

Each class has five files in poketool/trgra/trfgra.narc: the tiles (NCGR), the colours (NCLR),
the cell that arranges the tiles into the picture (NCER) and two that aren't needed. The
picture is a few hardware sprites ("objects") placed together, so it is put together here.
"""

from __future__ import annotations

import struct

import numpy as np

# Sizes of an object, in pixels, by its shape and size fields.
OBJECT_SIZES = {
    0: [(8, 8), (16, 16), (32, 32), (64, 64)],
    1: [(16, 8), (32, 8), (32, 16), (64, 32)],
    2: [(8, 16), (8, 32), (16, 32), (32, 64)],
}
FILES_PER_CLASS = 5


def _palette(blob: bytes) -> np.ndarray:
    colors = np.frombuffer(blob, "<u2", 256, 0x28)
    rgb = np.zeros((256, 3), np.uint8)
    for channel, shift in enumerate((0, 5, 10)):
        rgb[:, channel] = ((colors >> shift) & 31) * 255 // 31
    return rgb


def _tiles(blob: bytes) -> np.ndarray:
    data = np.frombuffer(blob, np.uint8, offset=0x30)
    pixels = np.empty(len(data) * 2, np.uint8)
    pixels[0::2] = data & 15
    pixels[1::2] = data >> 4
    return pixels.reshape(-1, 8, 8)


def _objects(blob: bytes) -> list[tuple[int, int, tuple[int, int], int]]:
    """The first cell's objects as (x, y, (width, height), first tile)."""
    base = blob.find(b"KBEC")
    count, extended = struct.unpack_from("<HH", blob, base + 8)
    cells_at = struct.unpack_from("<I", blob, base + 12)[0]
    size = 16 if extended else 8
    objects, _, offset = struct.unpack_from("<HHI", blob, base + 8 + cells_at)
    data_at = base + 8 + cells_at + size * count
    found = []
    for k in range(objects):
        a0, a1, a2 = struct.unpack_from("<HHH", blob, data_at + offset + 6 * k)
        y = a0 & 0xFF
        y = y - 256 if y > 127 else y
        x = a1 & 0x1FF
        x = x - 512 if x > 255 else x
        # Tile numbers count in units of two tiles in these files.
        found.append((x, y, OBJECT_SIZES[a0 >> 14][a1 >> 14], (a2 & 0x3FF) * 2))
    return found


def class_sprite(files: list[bytes], number: int) -> np.ndarray | None:
    """An RGBA picture of the trainer class `number`, trimmed to what is drawn."""
    at = number * FILES_PER_CLASS
    if at + 2 >= len(files):
        return None
    tiles, palette, cell = _tiles(files[at]), _palette(files[at + 1]), _objects(files[at + 2])
    if not cell:
        return None
    x0, y0 = min(o[0] for o in cell), min(o[1] for o in cell)
    x1, y1 = max(o[0] + o[2][0] for o in cell), max(o[1] + o[2][1] for o in cell)
    canvas = np.zeros((y1 - y0, x1 - x0), np.uint8)
    for x, y, (width, height), first in cell:
        block = tiles[first:first + (width // 8) * (height // 8)]
        if len(block) < (width // 8) * (height // 8):
            return None
        canvas[y - y0:y - y0 + height, x - x0:x - x0 + width] = (
            block.reshape(height // 8, width // 8, 8, 8).transpose(0, 2, 1, 3).reshape(height, width))
    rgba = np.zeros(canvas.shape + (4,), np.uint8)
    rgba[..., :3] = palette[canvas]
    rgba[..., 3] = np.where(canvas == 0, 0, 255)
    rows, columns = np.nonzero(rgba[..., 3])
    if not len(rows):
        return None
    return rgba[rows.min():rows.max() + 1, columns.min():columns.max() + 1]


def head_icon(sprite: np.ndarray, side: int = 36) -> np.ndarray:
    """The head and shoulders: the top of the picture, centred on the head."""
    columns = np.nonzero(sprite[: side, :, 3].any(axis=0))[0]
    middle = int((columns.min() + columns.max()) // 2) if len(columns) else sprite.shape[1] // 2
    icon = np.zeros((side, side, 4), np.uint8)
    left = middle - side // 2
    for y in range(min(side, sprite.shape[0])):
        for x in range(side):
            if 0 <= left + x < sprite.shape[1]:
                icon[y, x] = sprite[y, left + x]
    return icon
