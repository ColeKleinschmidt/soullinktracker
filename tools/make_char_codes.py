"""Writes the game's text codes for the letters, digits and signs a name or menu uses, as a table the game's worker can draw the game's own font with
(web/src/emulator/charCodes.ts): the game keeps text as 16-bit codes, and the font has one picture for each code (the code minus one). `py tools/make_char_codes.py`."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from tracker import pk4  # noqa: E402

OUT = ROOT / "web" / "src" / "emulator" / "charCodes.ts"
# The few signs the table above has no entry for, by the same codes pret/pokeplatinum's charcode.h gives them.
EXTRA = {" ": 0x1DE}


def main() -> None:
    inverse: dict[str, int] = {}
    for code, char in pk4.CHARACTERS.items():
        inverse.setdefault(char, code)
    table = {char: code for char, code in inverse.items() if char != "�"}
    table.update(EXTRA)
    # Plain keyboard look-alikes of the game's curly signs.
    for plain, curly in (('"', "”"), ("'", "'")):
        if curly in table:
            table.setdefault(plain, table[curly])
    OUT.write_text(
        "// The game's text codes for the characters a name or menu uses (made by tools/make_char_codes.py from tracker/pk4.py: do not edit).\n"
        "export const CHAR_CODES: Record<string, number> = " + json.dumps(table, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf8",
    )
    print(f"{len(table)} characters")


if __name__ == "__main__":
    main()
