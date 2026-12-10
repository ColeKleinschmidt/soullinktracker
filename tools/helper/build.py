"""Builds the double-clickable helper (Windows): one file, no console, with the logo as its icon.

    .venv/Scripts/python -X utf8 tools/helper/build.py                 builds runtime/helper-build/dist/SoulLinkHelper.exe
    .venv/Scripts/python -X utf8 tools/helper/build.py --console       also builds SoulLinkHelperConsole.exe, which prints (for checking a build)
    .venv/Scripts/python -X utf8 tools/helper/build.py --scan          also asks Windows Defender to scan what was built

It is not signed. Signing comes before anything that writes into the emulator ships (docs/HELPER_AND_INSTALL_PLAN.md); until then the file is published with
its SHA-256 (printed here) so a player can check it is the one that was built. Output goes under runtime/, which git ignores.
"""

from __future__ import annotations

import argparse
import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "runtime" / "helper-build"
SEP = ";"  # PyInstaller's separator for --add-data on Windows


def build(name: str, console: bool) -> Path:
    command = [
        sys.executable, "-X", "utf8", "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile",
        "--console" if console else "--noconsole", "--name", name,
        "--icon", str(ROOT / "tools" / "helper" / "assets" / "soullink.ico"),
        "--add-data", f"{ROOT / 'tools' / 'data'}{SEP}tools/data",
        "--add-data", f"{ROOT / 'tools' / 'helper' / 'assets'}{SEP}tools/helper/assets",
        "--paths", str(ROOT), "--distpath", str(OUT / "dist"), "--workpath", str(OUT / "work"), "--specpath", str(OUT / "spec"),
        str(ROOT / "tools" / "helper" / "launch.py"),
    ]
    subprocess.run(command, check=True, cwd=ROOT)
    return OUT / "dist" / f"{name}.exe"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def scan(path: Path) -> None:
    """Asks Windows Defender to scan one file and says what it found."""
    candidates = sorted(Path("C:/ProgramData/Microsoft/Windows Defender/Platform").glob("*/MpCmdRun.exe"), reverse=True)
    candidates.append(Path("C:/Program Files/Windows Defender/MpCmdRun.exe"))
    tool = next((one for one in candidates if one.exists()), None)
    if not tool:
        print("Windows Defender's command line tool was not found.")
        return
    result = subprocess.run([str(tool), "-Scan", "-ScanType", "3", "-File", str(path), "-DisableRemediation"], capture_output=True, text=True)
    print(f"Defender scan of {path.name}: exit {result.returncode} (0 = nothing found)")
    print((result.stdout or result.stderr).strip()[-400:])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--console", action="store_true", help="also build a version that prints, for checking")
    parser.add_argument("--scan", action="store_true", help="ask Windows Defender to scan what was built")
    args = parser.parse_args()
    built = [build("SoulLinkHelper", console=False)]
    if args.console:
        built.append(build("SoulLinkHelperConsole", console=True))
    for path in built:
        print(f"{path}  {path.stat().st_size / 1e6:.1f} MB  sha256 {sha256(path)}")
        if args.scan:
            scan(path)


if __name__ == "__main__":
    main()
