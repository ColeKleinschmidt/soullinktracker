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


def _cells(blob: bytes) -> list[list[tuple[int, int, tuple[int, int], int, bool, bool, int]]]:
    """Every cell of a class's cell file as its objects: (x, y, (width, height), first tile, turned left to right, turned top to bottom, palette row).

    The cell file may end with a table of VRAM transfers (its header's fifth number is where it starts): the tile file then holds a block of tiles for each
    cell, and the game copies that cell's block to the start of the sprite memory before it draws the cell, so the objects' tile numbers count from the start
    of the cell's own block. Fantina's tile file is eight blocks of 100 tiles (a picture of her for each cell); read as one block, every cell drew the first
    cell's tiles and her intro looked like one pose swaying (found 2026-12-29, from the owner's picture of her last pose in the game).
    """
    base = blob.find(b"KBEC")
    count, extended = struct.unpack_from("<HH", blob, base + 8)
    cells_at = struct.unpack_from("<I", blob, base + 12)[0]
    transfer_at = struct.unpack_from("<I", blob, base + 20)[0] if cells_at >= 0x18 else 0
    size = 16 if extended else 8
    data_at = base + 8 + cells_at + size * count
    cells = []
    for number in range(count):
        objects, _, offset = struct.unpack_from("<HHI", blob, base + 8 + cells_at + size * number)
        block = 0
        if transfer_at:
            listing = base + 8 + transfer_at
            block = struct.unpack_from("<I", blob, listing + struct.unpack_from("<I", blob, listing + 4)[0] + 8 * number)[0] // 32
        found = []
        for k in range(objects):
            a0, a1, a2 = struct.unpack_from("<HHH", blob, data_at + offset + 6 * k)
            y = a0 & 0xFF
            y = y - 256 if y > 127 else y
            x = a1 & 0x1FF
            x = x - 512 if x > 255 else x
            found.append((x, y, OBJECT_SIZES[a0 >> 14][a1 >> 14], block + (a2 & 0x3FF) * 2, bool(a1 & 0x1000), bool(a1 & 0x2000), a2 >> 12))
        cells.append(found)
    return cells


def _sequences(blob: bytes) -> list[tuple[int, list[tuple[int, int]]]]:
    """The animations of a class's animation file: (how it plays: 1 once, 2 round and round, 3 and 4 backwards, [(cell, how long in sixtieths of a second)])."""
    base = blob.find(b"KNBA")
    body = base + 8
    count, _, at, frames_at, data_at = struct.unpack_from("<HHIII", blob, body)
    sequences = []
    for number in range(count):
        frames, _, _, _, kind, first = struct.unpack_from("<HHHHII", blob, body + at + 16 * number)
        steps = []
        for k in range(frames):
            offset, length, _ = struct.unpack_from("<IHH", blob, body + frames_at + first + 8 * k)
            steps.append((struct.unpack_from("<H", blob, body + data_at + offset)[0], length))
        sequences.append((kind, steps))
    return sequences


def class_animation(files: list[bytes], number: int) -> tuple[np.ndarray, dict] | None:
    """The intro of the trainer class `number`, or None if it stands still (most do).

    The story's people (the rival, the leaders, the Elite Four, the champion, Team Galactic's bosses) have several cells in their cell file and an animation
    file whose first animation holds the pose they rest in and whose second plays once when the battle opens. Returns every cell side by side in one RGBA
    sheet (each cell is the same size, trimmed to what any of them draws, so nothing jumps) and the facts the page needs: `n` cells of `w` by `h`, `play`, the
    intro as [cell, milliseconds] (the same cell twice in a row is joined), `arrive`, the cell they slide in with, and `rest`, the cell the picture stays on: where
    the intro ends, as an animation that plays once does (the game's own idle cell, the first animation's, is another cell for 20 of the 25 and would make the
    picture jump at the end).
    """
    at = number * FILES_PER_CLASS
    if at + 3 >= len(files):
        return None
    cells = _cells(files[at + 2])
    sequences = _sequences(files[at + 3])
    intro = next((steps for kind, steps in sequences[1:] if kind == 1 and steps), None)
    if len(cells) < 2 or not sequences or not sequences[0][1] or intro is None:
        return None
    tiles, palette = _tiles(files[at]), _palette(files[at + 1])
    x0, y0 = min(o[0] for cell in cells for o in cell), min(o[1] for cell in cells for o in cell)
    x1, y1 = max(o[0] + o[2][0] for cell in cells for o in cell), max(o[1] + o[2][1] for cell in cells for o in cell)
    frames = []
    for cell in cells:
        canvas = np.zeros((y1 - y0, x1 - x0), np.int32)
        for x, y, (width, height), first, across, down, row in reversed(cell):  # the first object is in front
            block = tiles[first:first + (width // 8) * (height // 8)]
            if len(block) < (width // 8) * (height // 8):
                return None
            picture = block.reshape(height // 8, width // 8, 8, 8).transpose(0, 2, 1, 3).reshape(height, width).astype(np.int32)
            if across:
                picture = picture[:, ::-1]
            if down:
                picture = picture[::-1, :]
            patch = canvas[y - y0:y - y0 + height, x - x0:x - x0 + width]
            patch[picture > 0] = picture[picture > 0] + row * 16
        frames.append(canvas)
    drawn = np.any([frame > 0 for frame in frames], axis=0)
    rows, columns = np.nonzero(drawn)
    top, bottom, left, right = rows.min(), rows.max() + 1, columns.min(), columns.max() + 1
    height, width = bottom - top, right - left
    sheet = np.zeros((height, width * len(frames), 4), np.uint8)
    for k, frame in enumerate(frames):
        piece = frame[top:bottom, left:right]
        part = sheet[:, k * width:(k + 1) * width]
        part[..., :3] = palette[piece]
        part[..., 3] = np.where(piece > 0, 255, 0)
    play: list[list[int]] = []
    for cell, length in intro:
        milliseconds = round(length * 1000 / 60)
        if play and play[-1][0] == cell:
            play[-1][1] += milliseconds
        else:
            play.append([cell, milliseconds])
    # The pose they come in with, while they slide onto the screen (battle_display.c, Task_SetTrainerEncounter): the third animation if there is one, else the first (their idle cell).
    arrive = (sequences[2][1] or sequences[0][1])[0][0] if len(sequences) > 2 else sequences[0][1][0][0]
    return sheet, {"n": len(frames), "w": int(width), "h": int(height), "rest": play[-1][0], "arrive": arrive, "play": play}


def pokemon_front(files: list[bytes], number: int, shiny: bool = False, face: int = 3) -> np.ndarray | None:
    """A Pokémon's front picture as an 80 x 80 RGBA image, from Platinum's `pl_pokegra` archive, or None if it has none.

    Each Pokémon has six files in a row: the back pictures of each sex, the front pictures of each sex (`face` 3 is the
    male one, 2 the female), then the normal and the shiny colours. A picture file holds two frames side by side (160 x 80,
    4 bits a pixel, row by row); the first is the one used here. Its data is scrambled: each 16-bit word is XORed with the
    low half of a number that starts as the first scrambled word and moves on by the game's usual random step
    (pokeplatinum, pokemon_sprite.c: PokemonSprite_DecryptPt). Colour 0 is see-through.
    """
    first = number * 6
    if first + 5 >= len(files):
        return None
    # A Pokémon that is always female has no male picture (an empty file): its female one is used.
    ncgr, nclr = files[first + face] or files[first + 5 - face], files[first + 4 + int(shiny)]
    if len(ncgr) < 0x30 + 6400 or len(nclr) < 0x28 + 32:
        return None
    words = np.frombuffer(ncgr, "<u2", 3200, 0x30).copy()
    seed = int(words[0])
    for index in range(3200):
        words[index] ^= seed & 0xFFFF
        seed = (seed * 0x41C64E6D + 0x6073) & 0xFFFFFFFF
    raw = np.frombuffer(words.tobytes(), np.uint8).reshape(80, 80)
    pixels = np.empty((80, 160), np.uint8)
    pixels[:, 0::2] = raw & 15
    pixels[:, 1::2] = raw >> 4
    colors = np.frombuffer(nclr, "<u2", 16, 0x28)
    rgb = np.stack([((colors >> shift) & 31) * 255 // 31 for shift in (0, 5, 10)], axis=1).astype(np.uint8)
    frame = pixels[:, :80]
    image = np.zeros((80, 80, 4), np.uint8)
    image[..., :3] = rgb[frame]
    image[..., 3] = np.where(frame > 0, 255, 0)
    return image


# The frames of an overworld character's picture (data/mmodel/mmodel.narc: sixteen of 32 by 32 pixels, four for each way it can face) that stand still, by the way it faces.
FACING_FRAMES = (1, 5, 9, 13)  # up, down, left, right (the number a map's event file gives for the way a person faces: 0, 1, 2, 3)


def overworld_sheet(blob: bytes):
    """The four standing pictures of an overworld character (a member of data/mmodel/mmodel.narc), side by side as a PIL image of 4 by 32 pixels across: up, down,
    left and right, in the order of the number an event file gives for the way a person faces."""
    from nds_models import Textures
    from PIL import Image

    found = Textures(blob)
    palette = next(iter(found.palettes))
    base = next(iter(found.textures)).rsplit(".", 1)[0]
    sheet = Image.new("RGBA", (32 * len(FACING_FRAMES), 32), (0, 0, 0, 0))
    for at, frame in enumerate(FACING_FRAMES):
        sheet.paste(Image.fromarray(found.image(f"{base}.{frame}", palette)), (32 * at, 0))
    return sheet
