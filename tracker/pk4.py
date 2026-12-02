"""Decoding for Generation 4 Pokémon structures.

Layout and encryption were checked against the pret/pokeplatinum decompilation
and PKHeX. A boxed Pokémon is 136 bytes: an 8 byte header followed by four
32 byte blocks (A-D) that are shuffled and encrypted. A party Pokémon adds 100
bytes of separately encrypted battle stats.
"""

from __future__ import annotations

import struct
from dataclasses import dataclass

BOX_SIZE = 136
PARTY_SIZE = 236
BLOCK_SIZE = 32
MAX_HP = 999  # well above anything the game can produce

# Indexed by ((PID >> 13) & 31) % 24. Each row gives, for logical blocks
# A, B, C and D, the position where that block is stored.
BLOCK_ORDER = (
    (0, 1, 2, 3), (0, 1, 3, 2), (0, 2, 1, 3), (0, 3, 1, 2),
    (0, 2, 3, 1), (0, 3, 2, 1), (1, 0, 2, 3), (1, 0, 3, 2),
    (2, 0, 1, 3), (3, 0, 1, 2), (2, 0, 3, 1), (3, 0, 2, 1),
    (1, 2, 0, 3), (1, 3, 0, 2), (2, 1, 0, 3), (3, 1, 0, 2),
    (2, 3, 0, 1), (3, 2, 0, 1), (1, 2, 3, 0), (1, 3, 2, 0),
    (2, 1, 3, 0), (3, 1, 2, 0), (2, 3, 1, 0), (3, 2, 1, 0),
)

# Set by the game while it temporarily holds the data unencrypted in memory.
FLAG_PARTY_DECRYPTED = 1
FLAG_BOX_DECRYPTED = 2

TERMINATOR = 0xFFFF

# The order in which the game stores both EVs and IVs.
STATS = ("hp", "attack", "defense", "speed", "sp_attack", "sp_defense")


def _build_character_table() -> dict[int, str]:
    """Characters used by English names. Anything else is shown as '�'."""
    table: dict[int, str] = {}

    def run(start: int, characters: str) -> None:
        for offset, character in enumerate(characters):
            table[start + offset] = character

    run(0x121, "0123456789")
    run(0x12B, "ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    run(0x145, "abcdefghijklmnopqrstuvwxyz")
    run(0x15F, "ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ")
    run(0x177, "ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö")
    run(0x196, "øùúûüýþÿŒœ")
    run(0x1A8, "$¡¿!?,.")
    run(0x1B0, "･/‘'“”„«»()♂♀+-*#=&~:;")
    run(0x1D0, "@")
    run(0x1D2, "%")
    run(0x1DE, " ")
    run(0x0EE, "♂♀")
    return table


CHARACTERS = _build_character_table()


def decode_string(raw: bytes) -> str:
    result = []
    for (value,) in struct.iter_unpack("<H", raw):
        if value in (TERMINATOR, 0):
            break
        result.append(CHARACTERS.get(value, "�"))
    return "".join(result)


def crypt(data: bytes, seed: int) -> bytes:
    """XOR 16-bit words with the game's LCRNG. Encrypts and decrypts."""
    words = list(struct.unpack(f"<{len(data) // 2}H", data))
    for index in range(len(words)):
        seed = (seed * 0x41C64E6D + 0x6073) & 0xFFFFFFFF
        words[index] ^= seed >> 16
    return struct.pack(f"<{len(words)}H", *words)


def checksum(blocks: bytes) -> int:
    return sum(struct.unpack(f"<{len(blocks) // 2}H", blocks)) & 0xFFFF


def block_order(pid: int) -> tuple[int, int, int, int]:
    return BLOCK_ORDER[((pid >> 13) & 31) % 24]


class CorruptPokemon(ValueError):
    """The slot holds data that does not decode to a valid Pokémon."""


@dataclass(frozen=True)
class PartyStats:
    status: int
    level: int
    hp: int
    max_hp: int


@dataclass(frozen=True)
class Pokemon:
    pid: int
    species: int
    held_item: int
    trainer_id: int
    secret_id: int
    experience: int
    friendship: int  # for an egg, the steps left until it hatches
    ability: int
    evs: tuple[int, ...]  # in STATS order
    ivs: tuple[int, ...]  # in STATS order
    moves: tuple[int, ...]
    is_egg: bool
    is_nicknamed: bool
    gender: int  # 0 male, 1 female, 2 genderless
    form: int
    nickname: str
    trainer_name: str
    met_location: int
    egg_location: int
    met_level: int
    party: PartyStats | None = None

    @property
    def key(self) -> str:
        """Identity that survives moving, evolving, levelling and renaming."""
        return f"{self.pid:08x}-{self.secret_id:04x}{self.trainer_id:04x}"

    @property
    def nature(self) -> int:
        return self.pid % 25

    @property
    def is_shiny(self) -> bool:
        value = self.trainer_id ^ self.secret_id ^ (self.pid >> 16) ^ (self.pid & 0xFFFF)
        return value < 8


def _either_way(region: bytes, seed: int, flagged_plain: bool):
    """Both readings of an encrypted region, the one the flag indicates first.

    The game changes its "decrypted" flags before it has finished decrypting or
    encrypting, so memory copied at that moment can disagree with them. Callers
    must validate whichever reading they use.
    """
    yield region if flagged_plain else crypt(region, seed)
    yield crypt(region, seed) if flagged_plain else region


def _party_stats(region: bytes, pid: int, flagged_plain: bool) -> PartyStats:
    for stats in _either_way(region, pid, flagged_plain):
        status, level, _capsule, hp, max_hp = struct.unpack_from("<IBBHH", stats)
        # There is no checksum here, so the values must be believable.
        if 1 <= level <= 100 and 1 <= max_hp <= MAX_HP and hp <= max_hp:
            return PartyStats(status=status, level=level, hp=hp, max_hp=max_hp)
    raise CorruptPokemon("implausible battle stats")


def decode(raw: bytes) -> Pokemon | None:
    """Decode a 136 byte box slot or 236 byte party slot.

    Returns None for an empty slot and raises CorruptPokemon for bad data.
    """
    if len(raw) not in (BOX_SIZE, PARTY_SIZE):
        raise ValueError(f"unexpected Pokémon size: {len(raw)}")
    if not any(raw):
        return None

    pid, flags, expected = struct.unpack_from("<IHH", raw)

    for stored in _either_way(raw[8:BOX_SIZE], expected, bool(flags & FLAG_BOX_DECRYPTED)):
        if checksum(stored) == expected:
            break
    else:
        raise CorruptPokemon("checksum mismatch")

    # Rebuild the unshuffled structure so offsets match published documentation.
    data = bytearray(raw[:8])
    for position in block_order(pid):
        data += stored[position * BLOCK_SIZE : (position + 1) * BLOCK_SIZE]

    def u16(offset: int) -> int:
        return struct.unpack_from("<H", data, offset)[0]

    species = u16(0x08)
    if species == 0:
        return None
    if species > 493:
        raise CorruptPokemon(f"unknown species {species}")

    party = None
    if len(raw) == PARTY_SIZE:
        party = _party_stats(raw[BOX_SIZE:], pid, bool(flags & FLAG_PARTY_DECRYPTED))

    iv_word = struct.unpack_from("<I", data, 0x38)[0]

    # Platinum stores locations at 0x44/0x46. Pokémon from Diamond and Pearl
    # only have the older fields at 0x7E/0x80.
    return Pokemon(
        pid=pid,
        species=species,
        held_item=u16(0x0A),
        trainer_id=u16(0x0C),
        secret_id=u16(0x0E),
        experience=struct.unpack_from("<I", data, 0x10)[0],
        friendship=data[0x14],
        ability=data[0x15],
        evs=tuple(data[0x18:0x1E]),
        ivs=tuple(iv_word >> (5 * i) & 0x1F for i in range(len(STATS))),
        moves=tuple(m for m in (u16(0x28 + 2 * i) for i in range(4)) if m),
        is_egg=bool(iv_word >> 30 & 1),
        is_nicknamed=bool(iv_word >> 31 & 1),
        gender=data[0x40] >> 1 & 3,
        form=data[0x40] >> 3,
        nickname=decode_string(bytes(data[0x48:0x5E])),
        trainer_name=decode_string(bytes(data[0x68:0x78])),
        met_location=u16(0x46) or u16(0x80),
        egg_location=u16(0x44) or u16(0x7E),
        met_level=data[0x84] & 0x7F,
        party=party,
    )
