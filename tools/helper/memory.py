"""Looking at another program's memory, read only (Windows).

The helper never writes to the emulator and never stops it: ReadProcessMemory copies bytes out of DeSmuME while it keeps running, so the
emulator, and its speed-up key, cannot tell. Anything with `read(address, length)` and `find(needle)` can stand in for a process in the
reader and its tests (see tests/helper_fakes.py).
"""

from __future__ import annotations

import ctypes
import sys
from typing import Iterator, Protocol

# The emulated memory is always writable, so only writable, committed, unguarded regions are searched.
PROCESS_VM_READ = 0x0010
PROCESS_QUERY_INFORMATION = 0x0400
MEM_COMMIT = 0x1000
PAGE_GUARD = 0x100
WRITABLE = 0x04 | 0x08 | 0x40 | 0x80
TH32CS_SNAPPROCESS = 0x2
CHUNK = 1 << 20
BELOW_NORMAL_PRIORITY_CLASS = 0x4000


class Memory(Protocol):
    def read(self, address: int, length: int) -> bytes | None: ...
    def find(self, needle: bytes) -> Iterator[int]: ...


class MemoryError_(OSError):
    """Windows did not let the helper look at the emulator."""


if sys.platform == "win32":
    from ctypes import wintypes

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
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.SetPriorityClass.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel.VirtualQueryEx.restype = ctypes.c_size_t
    kernel.VirtualQueryEx.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.POINTER(MemoryInfo), ctypes.c_size_t]
    kernel.ReadProcessMemory.argtypes = [wintypes.HANDLE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.POINTER(ctypes.c_size_t)]


def lower_own_priority() -> None:
    """Runs the helper below normal priority, so it can never take time from the emulator."""
    if sys.platform == "win32":
        kernel.SetPriorityClass(kernel.GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS)


def emulator_processes(names: tuple[str, ...] = ("desmume",)) -> list[tuple[int, str]]:
    """(process number, program name) of every running program whose name contains one of `names`."""
    if sys.platform != "win32":
        return []
    snapshot = kernel.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    entry = ProcessEntry()
    entry.size = ctypes.sizeof(entry)
    found = []
    more = kernel.Process32FirstW(snapshot, ctypes.byref(entry))
    while more:
        if any(name in entry.name.lower() for name in names):
            found.append((entry.pid, entry.name))
        more = kernel.Process32NextW(snapshot, ctypes.byref(entry))
    kernel.CloseHandle(snapshot)
    return found


class Process:
    """A running program opened for reading only."""

    def __init__(self, pid: int) -> None:
        self.pid = pid
        self.handle = kernel.OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, False, pid)
        if not self.handle:
            raise MemoryError_(ctypes.get_last_error(), "Windows did not allow reading the emulator")

    def close(self) -> None:
        if self.handle:
            kernel.CloseHandle(self.handle)
            self.handle = None

    def read(self, address: int, length: int) -> bytes | None:
        """The bytes, or None if any of them could not be read (the program closed, or the address is not memory)."""
        if not self.handle:
            return None
        buffer = ctypes.create_string_buffer(length)
        done = ctypes.c_size_t()
        ok = kernel.ReadProcessMemory(self.handle, address, buffer, length, ctypes.byref(done))
        return buffer.raw if ok and done.value == length else None

    def regions(self) -> Iterator[tuple[int, int]]:
        address, info = 0, MemoryInfo()
        while kernel.VirtualQueryEx(self.handle, address, ctypes.byref(info), ctypes.sizeof(info)):
            base = info.base or 0
            if info.state == MEM_COMMIT and info.protect & WRITABLE and not info.protect & PAGE_GUARD:
                yield base, info.size
            address = base + info.size

    def find(self, needle: bytes) -> Iterator[int]:
        for base, size in self.regions():
            for start in range(0, size, CHUNK):
                # Overlap, so a match across two chunks is not missed.
                length = min(CHUNK + len(needle) - 1, size - start)
                data = self.read(base + start, length)
                if data is None:
                    continue
                index = data.find(needle)
                while index != -1:
                    yield base + start + index
                    index = data.find(needle, index + 1)


class Emulator:
    """DeSmuME, found by name whenever it is running. Reads fail (give None) while it is not, so the helper can be started first and wait; when DeSmuME closes and
    opens again, the next search finds the new one."""

    def __init__(self, names: tuple[str, ...] = ("desmume",)) -> None:
        self.names = names
        self._process: Process | None = None

    def _open(self, refresh: bool = False) -> Process | None:
        if self._process is not None and not refresh:
            return self._process
        found = emulator_processes(self.names)
        if self._process is not None and any(pid == self._process.pid for pid, _ in found):
            return self._process
        if self._process is not None:
            self._process.close()
            self._process = None
        for pid, _name in found:
            try:
                self._process = Process(pid)
                break
            except MemoryError_:
                continue
        return self._process

    @property
    def name(self) -> str | None:
        found = emulator_processes(self.names)
        return found[0][1] if found else None

    def read(self, address: int, length: int) -> bytes | None:
        process = self._open()
        return process.read(address, length) if process else None

    def find(self, needle: bytes) -> Iterator[int]:
        process = self._open(refresh=True)
        return process.find(needle) if process else iter(())
