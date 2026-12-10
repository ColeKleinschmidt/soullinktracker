"""The few Windows things the helper does besides reading: where its files are, starting with Windows, and running only once."""

from __future__ import annotations

import ctypes
import sys
from pathlib import Path

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_NAME = "SoulLinkHelper"
MUTEX_NAME = "Local\\SoulLinkTrackerHelper"
ERROR_ALREADY_EXISTS = 183


def frozen() -> bool:
    """True when this is the double-clickable program (made by PyInstaller), not the source."""
    return bool(getattr(sys, "frozen", False))


def resource(relative: str) -> Path:
    """A file shipped with the helper: next to the source, or unpacked beside the program."""
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent.parent))
    return base / relative


def autostart_enabled() -> bool:
    if sys.platform != "win32":
        return False
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            winreg.QueryValueEx(key, RUN_NAME)
            return True
    except OSError:
        return False


def set_autostart(on: bool) -> None:
    """Starts the helper with Windows (only for this user, and only for the program: running from source does not register itself)."""
    if sys.platform != "win32" or not frozen():
        return
    import winreg

    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
        if on:
            winreg.SetValueEx(key, RUN_NAME, 0, winreg.REG_SZ, f'"{sys.executable}"')
        else:
            try:
                winreg.DeleteValue(key, RUN_NAME)
            except OSError:
                pass


_mutex = None


def already_running() -> bool:
    """True if another copy of the helper is running for this Windows user. Two would send the same game twice."""
    global _mutex
    if sys.platform != "win32":
        return False
    _mutex = ctypes.windll.kernel32.CreateMutexW(None, False, MUTEX_NAME)
    return ctypes.windll.kernel32.GetLastError() == ERROR_ALREADY_EXISTS
