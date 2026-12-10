"""The program's entry point (what PyInstaller builds): no arguments starts the tray; the commands of `python -m tools.helper` still work with them."""

import sys

from tools.helper.__main__ import main

if __name__ == "__main__":
    sys.exit(main())
