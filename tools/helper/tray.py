"""The helper as a program in the tray: double-click it, type the code once, and it reads the game and says what it is doing in its tooltip and menu.

Nothing is drawn but the tray icon, its menu and two small dialogs (the code, and a mistake in it); everything else stays in the site (see "The web app stays
the interface" in docs/HELPER_AND_INSTALL_PLAN.md).
"""

from __future__ import annotations

import os
import socket
import threading
import time
import webbrowser
from typing import Callable

from . import config
from .app import LOOP_SLEEP_SECONDS, Helper
from .memory import Emulator, lower_own_priority
from .reader import Reader
from .uplink import PositionSender, Sync, Unpaired, Uplink, UplinkError, pair
from .windows import already_running, autostart_enabled, frozen, resource, set_autostart

TITLE = "The Nuzlocke Tracker"


class Controller:
    """Runs the helper on a thread of its own and keeps what the menu needs to show: its status, whether it is paused, whether the site has forgotten it."""

    def __init__(self, settings: dict, make_helper: Callable[[dict], tuple[Helper, PositionSender]] | None = None,
                 sleep: Callable[[float], None] = time.sleep) -> None:
        self.settings = settings
        self.status = "Starting."
        self.paused = False
        self.removed = False
        self.on_change: Callable[[], None] = lambda: None
        self._make_helper = make_helper or self._real_helper
        self._sleep = sleep
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    @staticmethod
    def _real_helper(settings: dict) -> tuple[Helper, PositionSender]:
        uplink = Uplink(settings["server"], settings["token"])
        positions = PositionSender(uplink)
        positions.start()
        return Helper(Reader(Emulator()), Sync(uplink), positions), positions

    def _say(self, line: str) -> None:
        if line != self.status:
            self.status = line
            self.on_change()

    def start(self) -> None:
        self._stop.clear()
        self.removed = False
        self._thread = threading.Thread(target=self._work, name="helper", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(3)

    def _work(self) -> None:
        helper, positions = self._make_helper(self.settings)
        try:
            while not self._stop.is_set():
                if self.paused:
                    self._say("Paused. Not reading your game.")
                else:
                    try:
                        helper.step()
                    except Unpaired:
                        self.removed = True
                        self._say("This helper was removed on the site. Choose Pair again.")
                        return
                    self._say(helper.status())
                self._sleep(LOOP_SLEEP_SECONDS)
        finally:
            positions.stop()

    def toggle_pause(self) -> None:
        self.paused = not self.paused
        self.on_change()


def computer_name() -> str:
    return os.environ.get("COMPUTERNAME") or socket.gethostname() or "This computer"


def ask_to_pair(server: str, say: Callable[[str, str], None] | None = None) -> dict | None:
    """Asks for the code the site shows, until it works or the player cancels. Returns what to save, or None."""
    import tkinter as tk
    from tkinter import messagebox, simpledialog

    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    try:
        while True:
            code = simpledialog.askstring(TITLE, "On the site, open Settings, choose Your helper, and type the code it shows:", parent=root)
            if not code or not code.strip():
                return None
            try:
                result = pair(server, code.strip(), computer_name())
            except (UplinkError, ValueError) as error:
                messagebox.showerror(TITLE, str(error), parent=root)
                continue
            settings = {"server": server.rstrip("/"), "token": result["token"], "player": result["player"], "run": result["run"]}
            config.save(settings)
            return settings
    finally:
        root.destroy()


def start_tray() -> int:
    import pystray
    from PIL import Image

    if already_running():
        _notice("The Nuzlocke Tracker helper is already running. Look for its icon beside the clock.")
        return 0
    lower_own_priority()
    server = os.environ.get("SOULLINK_SERVER") or config.DEFAULT_SERVER
    settings = config.load()
    if not settings:
        settings = ask_to_pair(server)
        if not settings:
            return 1
    controller = Controller(settings)
    image = Image.open(resource("tools/helper/assets/soullink-256.png"))

    def title() -> str:
        return f"{TITLE}: {controller.status}"[:120]

    def open_site(_icon, _item):
        webbrowser.open(controller.settings["server"])

    def pause(_icon, _item):
        controller.toggle_pause()

    def autostart(_icon, _item):
        set_autostart(not autostart_enabled())

    def pair_again(icon, _item):
        def ask():
            found = ask_to_pair(controller.settings["server"])
            if found:
                controller.stop()
                controller.settings = found
                controller.start()
                icon.update_menu()

        threading.Thread(target=ask, name="pairing", daemon=True).start()

    def quit_(icon, _item):
        controller.stop()
        icon.stop()

    menu = pystray.Menu(
        pystray.MenuItem(lambda _item: controller.status, None, enabled=False),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Open the Nuzlocke Tracker", open_site, default=True),
        pystray.MenuItem("Pause reading", pause, checked=lambda _item: controller.paused),
        pystray.MenuItem("Start with Windows", autostart, checked=lambda _item: autostart_enabled(), enabled=frozen()),
        pystray.MenuItem("Pair again", pair_again),
        pystray.MenuItem("Quit", quit_),
    )
    icon = pystray.Icon("SoulLinkTracker", image, title(), menu)

    def changed():
        icon.title = title()
        icon.update_menu()
        if controller.removed:
            icon.notify("The site no longer knows this helper. Choose Pair again in the tray menu.", TITLE)

    controller.on_change = changed
    controller.start()
    icon.run()
    return 0


def _notice(text: str) -> None:
    try:
        import tkinter as tk
        from tkinter import messagebox

        root = tk.Tk()
        root.withdraw()
        messagebox.showinfo(TITLE, text, parent=root)
        root.destroy()
    except Exception:
        print(text)
