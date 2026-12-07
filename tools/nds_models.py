"""Draw the DS's 3D models from above: its model (BMD0) and texture (TEX0) formats.

Only what the field maps and their buildings need: textured triangles with vertex
colors, arranged by each model's parts. Needs numpy.
"""

from __future__ import annotations

import struct

import numpy as np


def u16(data: bytes, at: int) -> int:
    return struct.unpack_from("<H", data, at)[0]


def u32(data: bytes, at: int) -> int:
    return struct.unpack_from("<I", data, at)[0]


def fx(value: int, bits: int = 32) -> float:
    """A signed fixed-point number with 12 bits after the point."""
    if value >= 1 << (bits - 1):
        value -= 1 << bits
    return value / 4096


def dictionary(data: bytes, at: int) -> tuple[list[str], list[bytes]]:
    """A named list, as the DS's graphics files store them."""
    count = data[at + 1]
    info = at + 8 + 4 + 4 * count  # past the search tree
    size = u16(data, info)
    entries = [data[info + 4 + size * i:info + 4 + size * (i + 1)] for i in range(count)]
    names_at = info + 4 + size * count
    names = [data[names_at + 16 * i:names_at + 16 * (i + 1)].split(b"\0")[0].decode("latin1") for i in range(count)]
    return names, entries


def blocks(data: bytes) -> dict[bytes, int]:
    """Where each block of a graphics file starts, by its four-letter name."""
    count = u16(data, 14)
    found = {}
    for i in range(count):
        at = u32(data, 16 + 4 * i)
        found[data[at:at + 4]] = at
    return found


def color15(value: int) -> tuple[int, int, int]:
    return tuple((value >> shift & 31) * 255 // 31 for shift in (0, 5, 10))


class Textures:
    """The textures and palettes of one TEX0 block, decoded when first asked for."""

    def __init__(self, data: bytes) -> None:
        self.data = data
        self.base = blocks(data).get(b"TEX0")
        self.textures: dict[str, int] = {}
        self.palettes: dict[str, int] = {}
        self._cache: dict[tuple[str, str, bool], np.ndarray | None] = {}
        if self.base is None:
            return
        base = self.base
        names, entries = dictionary(data, base + u16(data, base + 0x0E))
        self.textures = {name: u32(entry, 0) for name, entry in zip(names, entries)}
        names, entries = dictionary(data, base + u32(data, base + 0x34))
        self.palettes = {name: u16(entry, 0) << 3 for name, entry in zip(names, entries)}
        self._pixels = base + u32(data, base + 0x14)
        self._packed = base + u32(data, base + 0x24)
        self._packed_info = base + u32(data, base + 0x28)
        self._colors = base + u32(data, base + 0x38)

    def image(self, texture: str, palette: str, faithful: bool = True) -> np.ndarray | None:
        """An RGBA picture, or None if this set doesn't have it. `faithful` False gives the see-through textures (water, glass, smoke)
        the nearly invisible alpha the overworld's approved pictures were drawn with; see `_decode`."""
        key = (texture, palette, faithful)
        if key not in self._cache:
            self._cache[key] = self._decode(texture, palette, faithful) if texture in self.textures else None
        return self._cache[key]

    def _decode(self, texture: str, palette: str, faithful: bool) -> np.ndarray | None:
        param = self.textures[texture]
        offset = (param & 0xFFFF) << 3
        width, height = 8 << (param >> 20 & 7), 8 << (param >> 23 & 7)
        kind, clear_first = param >> 26 & 7, bool(param >> 29 & 1)
        data = self.data
        colors_at = self._colors + self.palettes.get(palette, next(iter(self.palettes.values()), 0))

        def table(count: int) -> np.ndarray:
            raw = data[colors_at:colors_at + 2 * count].ljust(2 * count, b"\0")
            values = np.frombuffer(raw, "<u2").astype(np.uint32)
            rgba = np.zeros((count, 4), np.uint8)
            for channel, shift in enumerate((0, 5, 10)):
                rgba[:, channel] = (values >> shift & 31) * 255 // 31
            rgba[:, 3] = 255
            return rgba

        pixels = width * height
        start = self._pixels + offset
        if kind in (2, 3, 4):
            bits = {2: 2, 3: 4, 4: 8}[kind]
            raw = np.frombuffer(data, np.uint8, pixels * bits // 8, start)
            per_byte = 8 // bits
            index = np.stack([(raw >> (bits * i)) & ((1 << bits) - 1) for i in range(per_byte)], 1).reshape(-1)
            colors = table(1 << bits)
            if clear_first:
                colors[0, 3] = 0
            return colors[index].reshape(height, width, 4)
        if kind in (1, 6):
            raw = np.frombuffer(data, np.uint8, pixels, start)
            index_bits = 5 if kind == 1 else 3
            rgba = table(1 << index_bits)[raw & ((1 << index_bits) - 1)]
            # Stays in 8 bits unless `faithful`: there the product wraps around (a fully solid texel comes out 7 to 36 of 255), which is how
            # the overworld pictures the owner approved were drawn, so they ask for it. Everything else gets the game's own alpha.
            alpha = (raw >> index_bits).astype(np.uint32) if faithful else raw >> index_bits
            rgba[:, 3] = alpha * 255 // (7 if kind == 1 else 31)
            return rgba.reshape(height, width, 4)
        if kind == 7:
            values = np.frombuffer(data, "<u2", pixels, start).astype(np.uint32)
            rgba = np.zeros((pixels, 4), np.uint8)
            for channel, shift in enumerate((0, 5, 10)):
                rgba[:, channel] = (values >> shift & 31) * 255 // 31
            rgba[:, 3] = np.where(values >> 15, 255, 0)
            return rgba.reshape(height, width, 4)
        if kind == 5:
            # Squares of 4 by 4 pixels, each choosing four colors of its own.
            rgba = np.zeros((height, width, 4), np.uint8)
            block = 0
            for by in range(0, height, 4):
                for bx in range(0, width, 4):
                    texels = u32(data, self._packed + offset + 4 * block)
                    info = u16(data, self._packed_info + offset // 2 + 2 * block)
                    at, mode = colors_at + (info & 0x3FFF) * 4, info >> 14
                    four = [color15(u16(data, at + 2 * i)) if at + 2 * i + 2 <= len(data) else (0, 0, 0) for i in range(4)]
                    choice = [(*four[0], 255), (*four[1], 255)]
                    mix = lambda a, b, x, y: tuple((a[i] * x + b[i] * y) // (x + y) for i in range(3))
                    if mode == 0:
                        choice += [(*four[2], 255), (0, 0, 0, 0)]
                    elif mode == 1:
                        choice += [(*mix(four[0], four[1], 1, 1), 255), (0, 0, 0, 0)]
                    elif mode == 2:
                        choice += [(*four[2], 255), (*four[3], 255)]
                    else:
                        choice += [(*mix(four[0], four[1], 5, 3), 255), (*mix(four[0], four[1], 3, 5), 255)]
                    for i in range(16):
                        rgba[by + i // 4, bx + i % 4] = choice[texels >> (2 * i) & 3]
                    block += 1
            return rgba
        return None


class Model:
    """One model, read into textured triangles."""

    def __init__(self, data: bytes, offset: int = 0) -> None:
        data = data[offset:]
        self.embedded = Textures(data)
        base = blocks(data)[b"MDL0"]
        _, entries = dictionary(data, base + 8)
        start = base + u32(entries[0], 0)
        sbc, materials, shapes = (start + u32(data, start + 4 * i) for i in (1, 2, 3))
        nodes_count, material_count, shape_count = data[start + 0x17], data[start + 0x18], data[start + 0x19]
        scale = fx(u32(data, start + 0x1C))

        # Which texture and palette each material uses.
        uses: list[list[str]] = [["", ""] for _ in range(material_count)]
        for slot, table_at in enumerate((materials + u16(data, materials), materials + u16(data, materials + 2))):
            names, entries = dictionary(data, table_at)
            for name, entry in zip(names, entries):
                list_at, count = u16(entry, 0), entry[2]
                for i in range(count):
                    which = data[materials + list_at + i]
                    if which < material_count:
                        uses[which][slot] = name
        _, entries = dictionary(data, materials + 4)
        self.materials = []
        for i, entry in enumerate(entries):
            at = materials + u32(entry, 0)
            param = u32(data, at + 0x14)
            alpha = u32(data, at + 0x0C) >> 16 & 31
            # The material's own colour: the diffuse colour (15 bits) and whether the polygon takes its vertex colours instead (bit 15).
            colours = u32(data, at + 0x04)
            diffuse = [round((colours >> shift & 31) * 255 / 31) for shift in (0, 5, 10)]
            self.materials.append({"texture": uses[i][0], "palette": uses[i][1], "alpha": alpha, "diffuse": diffuse, "vertex_colours": bool(colours >> 15 & 1),
                                   "repeat": (bool(param >> 16 & 1), bool(param >> 17 & 1)),
                                   "flip": (bool(param >> 18 & 1), bool(param >> 19 & 1))})

        node_table = start + 0x40
        _, entries = dictionary(data, node_table)
        local = [self._node(data, node_table + u32(entry, 0)) for entry in entries[:nodes_count]]

        _, entries = dictionary(data, shapes)
        shape_data = []
        for entry in entries[:shape_count]:
            at = shapes + u32(entry, 0)
            list_at, size = at + u32(data, at + 8), u32(data, at + 12)
            shape_data.append(data[list_at:list_at + size])

        # The model's script says which material and which part's position each shape uses.
        self.parts: list[tuple[int, np.ndarray, np.ndarray, np.ndarray]] = []
        world: dict[int, np.ndarray] = {}
        stack: dict[int, np.ndarray] = {}
        current = np.eye(4)
        material = 0
        at = sbc
        while True:
            command = data[at]
            code, flags = command & 0x1F, command >> 5
            at += 1
            if code == 0x01:
                break
            if code == 0x02:
                at += 2
            elif code == 0x03:
                current = stack.get(data[at], current)
                at += 1
            elif code == 0x04:
                material = data[at]
                at += 1
            elif code == 0x05:
                shape = data[at]
                at += 1
                if shape < len(shape_data):
                    self._shape(shape_data[shape], material, current, scale, stack)
            elif code == 0x06:
                node, parent = data[at], data[at + 1]
                at += 3
                store = restore = None
                if flags & 1:
                    store = data[at]
                    at += 1
                if flags & 2:
                    restore = data[at]
                    at += 1
                from_matrix = stack.get(restore) if restore is not None else world.get(parent, np.eye(4))
                if from_matrix is None:
                    from_matrix = world.get(parent, np.eye(4))
                current = from_matrix @ (local[node] if node < len(local) else np.eye(4))
                world[node] = current
                if store is not None:
                    stack[store] = current
            elif code in (0x07, 0x08):
                at += 1 + bin(flags).count("1")
            elif code == 0x09:
                at += 2 + 3 * data[at + 1]
            elif code in (0x0C, 0x0D):
                at += 2
            # 0x00 does nothing and 0x0B (scaling) is applied to every vertex.

    @staticmethod
    def _node(data: bytes, at: int) -> np.ndarray:
        flags = u16(data, at)
        first = fx(u16(data, at + 2), 16)
        at += 4
        moved = np.eye(4)
        if not flags & 1:
            moved[:3, 3] = [fx(u32(data, at + 4 * i)) for i in range(3)]
            at += 12
        turned = np.eye(4)
        if not flags & 2:
            if flags & 8:
                a, b = fx(u16(data, at), 16), fx(u16(data, at + 2), 16)
                at += 4
                one = -1 if flags >> 8 & 1 else 1
                c = -b if flags >> 9 & 1 else b
                d = -a if flags >> 10 & 1 else a
                pivot = flags >> 4 & 15
                rows = [r for r in range(3) if r != pivot // 3]
                columns = [k for k in range(3) if k != pivot % 3]
                matrix = np.zeros((3, 3))
                matrix[pivot // 3, pivot % 3] = one
                matrix[rows[0], columns[0]], matrix[rows[0], columns[1]] = a, b
                matrix[rows[1], columns[0]], matrix[rows[1], columns[1]] = c, d
                turned[:3, :3] = matrix.T
            else:
                values = [first] + [fx(u16(data, at + 2 * i), 16) for i in range(8)]
                at += 16
                turned[:3, :3] = np.array(values).reshape(3, 3).T
        sized = np.eye(4)
        if not flags & 4:
            sized[0, 0], sized[1, 1], sized[2, 2] = (fx(u32(data, at + 4 * i)) for i in range(3))
        return moved @ turned @ sized

    def _shape(self, commands: bytes, material: int, matrix: np.ndarray, scale: float, stack: dict) -> None:
        """Runs a shape's drawing commands into triangles."""
        sizes = {0x14: 1, 0x1B: 3, 0x1C: 3, 0x20: 1, 0x21: 1, 0x22: 1, 0x23: 2, 0x24: 1, 0x25: 1, 0x26: 1,
                 0x27: 1, 0x28: 1, 0x29: 1, 0x2A: 1, 0x2B: 1, 0x40: 1}
        position = [0.0, 0.0, 0.0]
        uv = (0.0, 0.0)
        tint = (1.0, 1.0, 1.0)
        shape_kind = 0
        vertices: list[tuple] = []
        points: list[list] = []
        coords: list[list] = []
        tints: list[list] = []
        current = matrix

        def emit(a: tuple, b: tuple, c: tuple) -> None:
            points.append([a[0], b[0], c[0]])
            coords.append([a[1], b[1], c[1]])
            tints.append([a[2], b[2], c[2]])

        def add() -> None:
            placed = current[:3, :3] @ (np.array(position) * scale) + current[:3, 3]
            vertices.append((placed, uv, tint))
            n = len(vertices)
            if shape_kind == 0 and n % 3 == 0:
                emit(*vertices[-3:])
            elif shape_kind == 1 and n % 4 == 0:
                a, b, c, d = vertices[-4:]
                emit(a, b, c)
                emit(a, c, d)
            elif shape_kind == 2 and n >= 3:
                emit(*vertices[-3:])
            elif shape_kind == 3 and n >= 4 and n % 2 == 0:
                a, b, c, d = vertices[-4:]
                emit(a, b, d)
                emit(a, d, c)

        ten = lambda value: ((value & 0x3FF) - 1024 if value & 0x200 else value & 0x3FF)
        at = 0
        while at + 4 <= len(commands):
            group = commands[at:at + 4]
            at += 4
            for command in group:
                count = sizes.get(command, 0)
                values = [u32(commands, at + 4 * i) for i in range(count) if at + 4 * i + 4 <= len(commands)]
                at += 4 * count
                if len(values) < count:
                    break
                if command == 0x40:
                    shape_kind, vertices = values[0] & 3, []
                elif command == 0x14:
                    current = stack.get(values[0] & 31, current)
                elif command == 0x1B:
                    stretch = np.diag([fx(v) for v in values] + [1])
                    current = current @ stretch
                elif command == 0x20:
                    tint = tuple(c / 255 for c in color15(values[0]))
                elif command == 0x22:
                    s, t = values[0] & 0xFFFF, values[0] >> 16
                    uv = ((s - 65536 if s >= 32768 else s) / 16, (t - 65536 if t >= 32768 else t) / 16)
                elif command == 0x23:
                    position = [fx(values[0] & 0xFFFF, 16), fx(values[0] >> 16, 16), fx(values[1] & 0xFFFF, 16)]
                    add()
                elif command == 0x24:
                    position = [ten(values[0] >> shift) / 64 for shift in (0, 10, 20)]
                    add()
                elif command in (0x25, 0x26, 0x27):
                    a, b = fx(values[0] & 0xFFFF, 16), fx(values[0] >> 16, 16)
                    first, second = {0x25: (0, 1), 0x26: (0, 2), 0x27: (1, 2)}[command]
                    position = list(position)
                    position[first], position[second] = a, b
                    add()
                elif command == 0x28:
                    position = [position[i] + ten(values[0] >> (10 * i)) / 4096 for i in range(3)]
                    add()
        if points:
            shades = np.array(tints)
            # Surfaces the game lights itself carry near-black vertex colors; without its
            # lights they'd come out black, so they're drawn at full brightness instead.
            if shades.mean() < 0.4:
                shades = np.ones_like(shades)
            self.parts.append((material, np.array(points), np.array(coords), shades))


# Textures the game draws as see-through water, over a bed of the sea's own colours.
WATER_TEXTURES = ("lake", "puddle")
# The shadow a bridge casts on the ground below it. Where the game has no ground there (a bridge's two ends stand on cliffs with the gap
# between them left empty in the model), the shadow lands on the backdrop: see `Canvas.fill_shadow_holes`.
SHADOW_TEXTURES = ("shadowchip",)
# What a pixel of a Canvas has been painted with.
UNPAINTED, GROUND, WATER = 0, 1, 2


class Canvas:
    """A picture seen from above, which remembers how high each pixel is."""

    def __init__(self, width: int, height: int, game_alpha: bool = True) -> None:
        #: Whether see-through textures (water, glass, smoke) have the game's own alpha; False keeps the overworld's approved look.
        self.game_alpha = game_alpha
        self.color = np.zeros((height, width, 3), np.uint8)
        self.depth = np.full((height, width), -np.inf, np.float32)
        #: Gives the colours of the sea at the pixels (rows, columns), for lakes drawn over it.
        self.water_under = None
        #: What has been painted at each pixel (UNPAINTED, GROUND or WATER), so what stands over nothing can be told from what stands over water.
        self.painted = np.zeros((height, width), np.uint8)
        #: Every pixel a bridge's shadow was drawn on, with how dark it is and its colour: (rows, columns, strength, colour).
        self._shadows: list[tuple] = []
        self._glass: dict[int, bool] = {}

    def _is_glass(self, image: np.ndarray) -> bool:
        """Whether most of what a texture draws is see-through, rather than solid with an uneven edge."""
        found = self._glass.get(id(image))
        if found is None:
            alpha = image[..., 3] / 255
            drawn = alpha > 0
            partial = (alpha > 0.05) & (alpha < 0.6)
            found = bool(drawn.any() and partial.sum() >= 0.6 * drawn.sum())
            self._glass[id(image)] = found
        return found

    def draw(self, model: Model, textures: Textures, place: np.ndarray, per_unit: float,
             origin: tuple[float, float], tilt: float) -> None:
        """Draws `model` moved by `place`. `origin` is the pixel of the world's
        zero. A little `tilt` shows the fronts of things, as the game's camera does."""
        height, width = self.depth.shape
        for material_index, points, coords, tints in model.parts:
            if material_index >= len(model.materials):
                continue
            material = model.materials[material_index]
            if material["alpha"] == 0:
                continue
            image = textures.image(material["texture"], material["palette"], self.game_alpha)
            if image is None:
                image = model.embedded.image(material["texture"], material["palette"], self.game_alpha)
            if image is None and material["texture"]:
                continue
            world = points @ place[:3, :3].T + place[:3, 3]
            xs = origin[0] + world[..., 0] * per_unit
            ys = origin[1] + (world[..., 2] - tilt * world[..., 1]) * per_unit
            # Which of two things is nearer must count across squares, so depth uses the
            # whole picture's position, not just this model's.
            zs = world[..., 1] + tilt * (world[..., 2] + origin[1] / per_unit)
            see_through = material["alpha"] / 31
            for i in range(len(points)):
                x, y = xs[i], ys[i]
                left, right = max(int(x.min()), 0), min(int(np.ceil(x.max())), width)
                top, bottom = max(int(y.min()), 0), min(int(np.ceil(y.max())), height)
                if left >= right or top >= bottom:
                    continue
                area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0])
                if abs(area) < 1e-6:
                    continue
                px, py = np.meshgrid(np.arange(left, right) + 0.5, np.arange(top, bottom) + 0.5)
                w1 = ((px - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (py - y[0])) / area
                w2 = ((x[1] - x[0]) * (py - y[0]) - (px - x[0]) * (y[1] - y[0])) / area
                w0 = 1 - w1 - w2
                inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
                if not inside.any():
                    continue
                depth = w0 * zs[i, 0] + w1 * zs[i, 1] + w2 * zs[i, 2]
                nearer = inside & (depth >= self.depth[top:bottom, left:right] - 1e-3)
                if not nearer.any():
                    continue
                shade = (w0[..., None] * tints[i, 0] + w1[..., None] * tints[i, 1] + w2[..., None] * tints[i, 2])
                if image is None:
                    # No texture: the polygon is its material's own colour (lit by the vertex shading), not white.
                    rgb = np.clip(shade * np.array(material.get("diffuse", (255, 255, 255)), np.float32), 0, 255)[nearer]
                    alpha = np.full(len(rgb), see_through)
                else:
                    tall, wide = image.shape[:2]
                    u = w0 * coords[i, 0, 0] + w1 * coords[i, 1, 0] + w2 * coords[i, 2, 0]
                    v = w0 * coords[i, 0, 1] + w1 * coords[i, 1, 1] + w2 * coords[i, 2, 1]

                    def wrap(value: np.ndarray, size: int, axis: int) -> np.ndarray:
                        whole = np.floor(value).astype(np.int64)
                        if not material["repeat"][axis]:
                            return np.clip(whole, 0, size - 1)
                        if material["flip"][axis]:
                            folded = np.mod(whole, 2 * size)
                            return np.where(folded >= size, 2 * size - 1 - folded, folded)
                        return np.mod(whole, size)

                    texel = image[wrap(v, tall, 1), wrap(u, wide, 0)][nearer]
                    rgb = texel[:, :3] * shade[nearer]
                    alpha = texel[:, 3] / 255 * see_through
                watery = image is not None and self.water_under is not None and material["texture"].startswith(WATER_TEXTURES)
                # Something see-through all over (the glass of a bridge) is blended, not dropped. A texture that is
                # solid with a ragged edge (a tree) must not be: its faint edge pixels carry the colour of an unused
                # palette entry, and blending them draws a dark blue fringe round every tree.
                glass = image is not None and self._is_glass(image)
                solid = np.ones(len(alpha), bool) if watery else alpha > (0.06 if glass else 0.35)
                if not solid.any():
                    continue
                rows, columns = np.nonzero(nearer)
                rows, columns = rows[solid] + top, columns[solid] + left
                strength = alpha[solid][:, None]
                if material["texture"].startswith(SHADOW_TEXTURES):
                    self._shadows.append((rows, columns, strength, rgb[solid]))
                else:
                    self.painted[rows, columns] = WATER if watery else GROUND
                below = self.water_under(rows, columns) if watery else self.color[rows, columns]
                self.color[rows, columns] = np.clip(rgb[solid] * strength + below * (1 - strength), 0, 255).astype(np.uint8)
                # Only solid things hide what is behind them. Water lets trees and buildings that stand in or
                # behind it draw over, as it should.
                if not watery:
                    firm = alpha[solid] > 0.35
                    self.depth[rows[firm], columns[firm]] = depth[nearer][solid][firm]

    def fill_shadow_holes(self, across: int = 96, down: int = 32) -> int:
        """Gives the shadows of bridges that fall on nothing the ground they fall on, and returns how many pixels it changed.

        Some bridges in the game stand on two cliffs with the floor between them missing from the model: the shadow is drawn on
        whatever the picture has there, which on the overworld is the sea. The game shows ground (a ravine floor, the grass beside
        it). A shadow pixel over nothing, with ground to the left and to the right of it within `across` pixels and ground below it (or above)
        within `down`, is such a hole and takes that ground's colour, darkened by the shadow. A shadow over painted water, or over nothing
        with water or no ground beside it (a bridge over the open sea), is left as the game has it."""
        done = 0
        for rows, columns, strength, shade in self._shadows:
            over = self.painted[rows, columns] == UNPAINTED
            for i in np.nonzero(over)[0]:
                row, column = int(rows[i]), int(columns[i])
                sides = []
                for step in (-1, 1):
                    found = 0
                    for distance in range(1, across + 1):
                        x = column + step * distance
                        if not 0 <= x < self.painted.shape[1]:
                            break
                        if self.painted[row, x] != UNPAINTED:
                            found = self.painted[row, x]
                            break
                    sides.append(found)
                if sides != [GROUND, GROUND]:
                    continue
                ground = None
                for step in (1, -1):
                    for distance in range(1, down + 1):
                        y = row + step * distance
                        if not 0 <= y < self.painted.shape[0]:
                            break
                        if self.painted[y, column] == GROUND:
                            ground = self.color[y, column]
                            break
                    if ground is not None:
                        break
                if ground is None:
                    continue
                self.color[row, column] = np.clip(shade[i] * strength[i] + ground * (1 - strength[i]), 0, 255).astype(np.uint8)
                done += 1
        self._shadows.clear()
        return done
