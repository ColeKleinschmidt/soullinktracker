"""Experiment: can a program outside DeSmuME read the game without the Lua script?

Windows only. It opens DeSmuME with permission to look at its memory, never to
change it, and sends nothing anywhere. If the Lua script is also running, the two
readings are compared.

    .venv\\Scripts\\python tools/direct_read_test.py --lua lua/snapshot.json
"""

from __future__ import annotations

import argparse
import ctypes
import json
import struct
import sys
import time
from ctypes import wintypes
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tracker import platinum  # noqa: E402

GAME_CODE = b"CPUE"
RAM_START = 0x02000000
RAM_BYTES = 0x400000
# Offsets into the DS's main memory. These match lua/soullink_reader.lua.
GAME_CODE_OFFSET = 0x3FFE0C
BASE_POINTER_OFFSET = 0x101D2C
SAVE_FROM_POINTER = 0xCFF4
FIELDS = {  # name: (offset from the start of the save data, length)
    "trainer": (0x68, 0x20),
    "party_header": (0x98, 8),
    "party": (0xA0, 6 * 236),
    "pc": (0xCF30, 18 * 30 * 136),
}

PROCESS_VM_READ = 0x0010
PROCESS_QUERY_INFORMATION = 0x0400
MEM_COMMIT = 0x1000
PAGE_GUARD = 0x100
WRITABLE = 0x04 | 0x08 | 0x40 | 0x80  # the emulated memory is always writable
TH32CS_SNAPPROCESS = 0x2
CHUNK = 1 << 20


class ProcessEntry(ctypes.Structure):
    _fields_ = [
        ("size", wintypes.DWORD), ("usage", wintypes.DWORD), ("pid", wintypes.DWORD),
        ("heap", ctypes.c_size_t), ("module", wintypes.DWORD), ("threads", wintypes.DWORD),
        ("parent", wintypes.DWORD), ("priority", wintypes.LONG), ("flags", wintypes.DWORD),
        ("name", wintypes.WCHAR * 260),
    ]


class MemoryInfo(ctypes.Structure):
    _fields_ = [
        ("base", ctypes.c_void_p), ("allocation_base", ctypes.c_void_p),
        ("allocation_protect", wintypes.DWORD), ("partition", wintypes.WORD),
        ("size", ctypes.c_size_t), ("state", wintypes.DWORD),
        ("protect", wintypes.DWORD), ("type", wintypes.DWORD),
    ]


kernel = ctypes.WinDLL("kernel32", use_last_error=True)
kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
kernel.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessEntry)]
kernel.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(ProcessEntry)]
kernel.OpenProcess.restype = wintypes.HANDLE
kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
kernel.CloseHandle.argtypes = [wintypes.HANDLE]
kernel.VirtualQueryEx.restype = ctypes.c_size_t
kernel.VirtualQueryEx.argtypes = [
    wintypes.HANDLE, ctypes.c_void_p, ctypes.POINTER(MemoryInfo), ctypes.c_size_t]
kernel.ReadProcessMemory.argtypes = [
    wintypes.HANDLE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t,
    ctypes.POINTER(ctypes.c_size_t)]


def emulator_processes() -> list[tuple[int, str]]:
    snapshot = kernel.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    entry = ProcessEntry()
    entry.size = ctypes.sizeof(entry)
    found = []
    more = kernel.Process32FirstW(snapshot, ctypes.byref(entry))
    while more:
        if "desmume" in entry.name.lower():
            found.append((entry.pid, entry.name))
        more = kernel.Process32NextW(snapshot, ctypes.byref(entry))
    kernel.CloseHandle(snapshot)
    return found


class Process:
    def __init__(self, pid: int) -> None:
        self.handle = kernel.OpenProcess(
            PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, False, pid)
        if not self.handle:
            raise OSError(ctypes.get_last_error(), "Windows did not allow reading DeSmuME")

    def read(self, address: int, length: int) -> bytes | None:
        buffer = ctypes.create_string_buffer(length)
        done = ctypes.c_size_t()
        ok = kernel.ReadProcessMemory(
            self.handle, address, buffer, length, ctypes.byref(done))
        return buffer.raw if ok and done.value == length else None

    def regions(self):
        address, info = 0, MemoryInfo()
        while kernel.VirtualQueryEx(
                self.handle, address, ctypes.byref(info), ctypes.sizeof(info)):
            base = info.base or 0
            if info.state == MEM_COMMIT and info.protect & WRITABLE \
                    and not info.protect & PAGE_GUARD:
                yield base, info.size
            address = base + info.size

    def find(self, needle: bytes):
        for base, size in self.regions():
            for start in range(0, size, CHUNK):
                # Overlap so a match across two chunks is not missed.
                length = min(CHUNK + len(needle) - 1, size - start)
                data = self.read(base + start, length)
                if data is None:
                    continue
                index = data.find(needle)
                while index != -1:
                    yield base + start + index
                    index = data.find(needle, index + 1)


def read_save(process: Process, ram: int) -> dict[str, bytes] | None:
    """The same bytes the Lua script copies, or None if no save is there."""
    if process.read(ram + GAME_CODE_OFFSET, 4) != GAME_CODE:
        return None
    raw = process.read(ram + BASE_POINTER_OFFSET, 4)
    if raw is None:
        return None
    pointer = struct.unpack("<I", raw)[0]
    last = SAVE_FROM_POINTER + sum(FIELDS["pc"])
    if not RAM_START <= pointer < RAM_START + RAM_BYTES - last:
        return None
    save = ram + (pointer - RAM_START) + SAVE_FROM_POINTER
    fields = {name: process.read(save + offset, length)
              for name, (offset, length) in FIELDS.items()}
    if any(value is None for value in fields.values()):
        return None
    capacity, count = struct.unpack("<II", fields["party_header"])
    return fields if capacity == 6 and count <= 6 else None


def find_ram(process: Process) -> tuple[list[int], int]:
    """Where the DS's memory starts inside DeSmuME. Also counts false leads."""
    matches, rejected = [], 0
    for address in process.find(GAME_CODE):
        ram = address - GAME_CODE_OFFSET
        if ram > 0 and read_save(process, ram):
            matches.append(ram)
        else:
            rejected += 1
    return matches, rejected


def decode(fields: dict[str, bytes]) -> platinum.GameState:
    snapshot = {"format": 1, "sequence": 0, "game_code": GAME_CODE.decode(), "state": "ok"}
    snapshot.update({name: value.hex() for name, value in fields.items()})
    return platinum.parse_snapshot(json.dumps(snapshot))


def stability(process: Process, ram: int, seconds: float) -> None:
    """Outside reads can land halfway through a frame. How often does that matter?"""
    reads = failed = unreadable = changed = 0
    spent = 0.0
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        started = time.perf_counter()
        first = read_save(process, ram)
        spent += time.perf_counter() - started
        second = read_save(process, ram)
        reads += 1
        if first is None or second is None:
            failed += 1
            continue
        changed += first != second
        try:
            unreadable += bool(decode(first).unreadable)
        except platinum.SnapshotError:
            failed += 1
        time.sleep(0.05)
    print(f"  {reads} reads over {seconds:.0f}s, averaging {1000 * spent / max(reads, 1):.2f} ms each")
    print(f"  reads that failed completely: {failed}")
    print(f"  reads with an unreadable Pokemon: {unreadable}")
    print(f"  back-to-back reads that differed: {changed}")


def compare(process: Process, ram: int, lua_file: Path, samples: int) -> None:
    seen, results, deadline = None, [], time.monotonic() + samples * 6 + 10
    while len(results) < samples and time.monotonic() < deadline:
        try:
            modified = lua_file.stat().st_mtime
            if modified == seen or time.time() - modified > 5:
                time.sleep(0.02)
                continue
            lua = json.loads(lua_file.read_text())
            direct = read_save(process, ram)
        except (OSError, ValueError):
            time.sleep(0.02)
            continue
        seen = modified
        if direct is None or lua.get("state") != "ok":
            results.append(None)
            continue
        different = [name for name in FIELDS if bytes.fromhex(lua[name]) != direct[name]]
        try:
            same_pokemon = decode(direct).slots == platinum.parse_snapshot(json.dumps(lua)).slots
        except platinum.SnapshotError:
            same_pokemon = False
        results.append((different, same_pokemon))
    if not results:
        print("  The Lua file did not update, so there was nothing to compare.")
        return
    usable = [r for r in results if r is not None]
    print(f"  Lua snapshots compared: {len(usable)} of {len(results)}")
    print(f"  identical byte for byte: {sum(not r[0] for r in usable)}")
    print(f"  same decoded Pokemon:    {sum(r[1] for r in usable)}")
    for name in FIELDS:
        count = sum(name in r[0] for r in usable)
        if count:
            print(f"  '{name}' bytes differed in {count}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--lua", type=Path, help="snapshot.json written by the Lua script")
    parser.add_argument("--samples", type=int, default=20)
    parser.add_argument("--seconds", type=float, default=60)
    args = parser.parse_args()

    processes = emulator_processes()
    if not processes:
        print("DeSmuME is not running.")
        return 1
    pid, name = processes[0]
    process = Process(pid)
    print(f"Opened {name} for reading only.")

    started = time.perf_counter()
    matches, rejected = find_ram(process)
    print(f"Searched in {time.perf_counter() - started:.2f}s: {len(matches)} location(s) "
          f"with a loaded save, {rejected} false lead(s) rejected.")
    if not matches:
        print("No loaded Platinum (US) save was found.")
        return 1
    ram = matches[0]
    state = decode(read_save(process, ram))
    party = [s for s in state.slots if s.area == "party"]
    print(f"Read trainer ID {state.trainer.trainer_id}: {len(party)} in the party, "
          f"{len(state.slots) - len(party)} in the PC, {len(state.unreadable)} unreadable.")
    if args.lua:
        print("Comparing with the Lua script:")
        compare(process, ram, args.lua, args.samples)
    print("Checking repeated reads:")
    stability(process, ram, args.seconds)
    return 0


if __name__ == "__main__":
    sys.exit(main())
