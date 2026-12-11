"""Builds the helper for Windows: an installer (what players download), and optionally the single file it replaces.

    .venv/Scripts/python -X utf8 tools/helper/build.py                 builds runtime/helper-build/dist/SoulLinkHelperSetup.exe (the installer) and its .sha256
    .venv/Scripts/python -X utf8 tools/helper/build.py --portable      also builds the single file SoulLinkHelper.exe (unpacks to a temp folder at every start)
    .venv/Scripts/python -X utf8 tools/helper/build.py --console       also builds SoulLinkHelperConsole.exe, which prints (for checking a build)
    .venv/Scripts/python -X utf8 tools/helper/build.py --scan          also asks Windows Defender to scan what was built
    .venv/Scripts/python -X utf8 tools/helper/build.py --hash-only     only rewrites the installer's .sha256 (do this after signing it)

The installer holds the program as a folder (PyInstaller's one-folder build) and puts it in the player's own AppData, so antivirus programs scan its files once, not
at every start as they do the single file's temp copies. It is made with Inno Setup 6 (`winget install -e --id JRSoftware.InnoSetup --source winget --scope user`),
from tools/helper/installer.iss. Nothing here is signed (docs/HELPER_AND_INSTALL_PLAN.md, "Signing the helper": sign the inner SoulLinkHelper.exe before the
installer is made, and the installer after). Each build leaves <file>.sha256 beside the file (`hash *name`, as sha256sum writes it): attach both to the release and
the site reads the hash from that small file (tracker/helper_hash.py). Signing changes the file, so the hash is written again after it. Output goes under runtime/,
which git ignores.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

from tools.helper import __version__  # noqa: E402

OUT = ROOT / "runtime" / "helper-build"
DIST = OUT / "dist"
INSTALLER_SCRIPT = ROOT / "tools" / "helper" / "installer.iss"
INSTALLER = "SoulLinkHelperSetup.exe"
SEP = ";"  # PyInstaller's separator for --add-data on Windows


def pyinstaller(name: str, console: bool, one_file: bool) -> Path:
    """Builds the program: one file (dist/<name>.exe) or one folder (dist/<name>/<name>.exe with its files beside it)."""
    command = [
        sys.executable, "-X", "utf8", "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile" if one_file else "--onedir",
        "--console" if console else "--noconsole", "--name", name,
        "--icon", str(ROOT / "tools" / "helper" / "assets" / "soullink.ico"),
        "--add-data", f"{ROOT / 'tools' / 'data'}{SEP}tools/data",
        "--add-data", f"{ROOT / 'tools' / 'helper' / 'assets'}{SEP}tools/helper/assets",
        "--paths", str(ROOT), "--distpath", str(DIST), "--workpath", str(OUT / "work"), "--specpath", str(OUT / "spec"),
        str(ROOT / "tools" / "helper" / "launch.py"),
    ]
    subprocess.run(command, check=True, cwd=ROOT)
    return DIST / f"{name}.exe" if one_file else DIST / name


def find_inno_setup() -> Path | None:
    """The Inno Setup compiler, wherever winget or the installer put it."""
    found = shutil.which("ISCC")
    candidates = [Path(found)] if found else []
    for base in (os.environ.get("LOCALAPPDATA"), os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles")):
        if base:
            candidates.append(Path(base) / "Programs" / "Inno Setup 6" / "ISCC.exe")
            candidates.append(Path(base) / "Inno Setup 6" / "ISCC.exe")
    return next((one for one in candidates if one.exists()), None)


def make_installer(folder: Path) -> Path:
    """Wraps the built program folder in the installer."""
    compiler = find_inno_setup()
    if not compiler:
        sys.exit("Inno Setup 6 is not installed: winget install -e --id JRSoftware.InnoSetup --source winget --scope user")
    subprocess.run([str(compiler), "/Q", f"/DAppVersion={__version__}", f"/DSourceDir={folder}", f"/DOutputDir={DIST}", f"/DRoot={ROOT}", str(INSTALLER_SCRIPT)],
                   check=True, cwd=ROOT)
    return DIST / INSTALLER


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_hash(path: Path) -> Path:
    """Writes `<hash> *<name>` to <name>.sha256 beside the file (the form sha256sum writes, which the site reads)."""
    beside = path.with_name(path.name + ".sha256")
    beside.write_bytes(f"{sha256(path)} *{path.name}\n".encode("ascii"))
    return beside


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
    parser.add_argument("--portable", action="store_true", help="also build the single file SoulLinkHelper.exe")
    parser.add_argument("--console", action="store_true", help="also build a version that prints, for checking")
    parser.add_argument("--scan", action="store_true", help="ask Windows Defender to scan what was built")
    parser.add_argument("--hash-only", action="store_true", help="do not build: rewrite the installer's .sha256 (after signing it)")
    args = parser.parse_args()
    if args.hash_only:
        installer = DIST / INSTALLER
        if not installer.exists():
            sys.exit(f"{installer} is not there yet: build it first.")
        built = [installer]
    else:
        built = [make_installer(pyinstaller("SoulLinkHelper", console=False, one_file=False))]
        if args.portable:
            built.append(pyinstaller("SoulLinkHelper", console=False, one_file=True))
        if args.console:
            built.append(pyinstaller("SoulLinkHelperConsole", console=True, one_file=True))
    for path in built:
        beside = write_hash(path)
        print(f"{path}  {path.stat().st_size / 1e6:.1f} MB  sha256 {sha256(path)}  (written to {beside.name})")
        if args.scan:
            scan(path)


if __name__ == "__main__":
    main()
