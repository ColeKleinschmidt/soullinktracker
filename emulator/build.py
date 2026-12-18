"""Builds the browser emulator core: DeSmuME compiled to WebAssembly with Emscripten (GPL-2.0-or-later; see emulator/README.md for what it is based on).

    .venv/Scripts/python -X utf8 emulator/build.py                 builds web/public/emulator/nds.js and nds.wasm
    .venv/Scripts/python -X utf8 emulator/build.py --out <folder>  builds into another folder (for trying a change)
    .venv/Scripts/python -X utf8 emulator/build.py --simd          builds nds-simd.js and nds-simd.wasm instead: the same, with DeSmuME's own vector code (SSE2, SSSE3 and SSE4.1: the 2D
                                                                   compositing, the 3D set-up and the colour conversion) turned on, which Emscripten runs as WebAssembly SIMD
    .venv/Scripts/python -X utf8 emulator/build.py --profile       builds nds-profile.js and nds-profile.wasm: the same, keeping the functions' names so a browser's profiler can say where the time goes
    .venv/Scripts/python -X utf8 emulator/build.py --check         only says what it would compile

It needs Emscripten (https://emscripten.org: `emsdk install` then `emsdk activate`), found through the SOULLINK_EMSDK setting (default E:/soullink-build/emsdk, the
folder the project's build machine uses). The DeSmuME source is fetched from the upstream port at one pinned commit into SOULLINK_BUILD (default E:/soullink-build),
our patches in emulator/patches/ are applied on top, and the list of files to compile comes from DeSmuME's own build file (src/Makefile.am), so it follows the source.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HERE = Path(__file__).resolve().parent
EMSDK = Path(os.environ.get("SOULLINK_EMSDK", "E:/soullink-build/emsdk"))
BUILD = Path(os.environ.get("SOULLINK_BUILD", "E:/soullink-build"))
UPSTREAM = "https://github.com/44670/desmume-wasm.git"
UPSTREAM_COMMIT = "1015846aa90741d22bd0e93286a7921e607685c2"  # DeSmuME 0.9.12 as the upstream port left it (GPL-2.0)
WORK = BUILD / "desmume-wasm"
OBJ = BUILD / "obj"
# What the vector build adds: DeSmuME's SSE2, SSSE3 and SSE4.1 code paths, which Emscripten turns into WebAssembly SIMD. A browser without SIMD cannot run that build, so
# the page picks between the two (web/src/emulator/core.ts).
SIMD_FLAGS = ["-msimd128", "-msse2", "-mssse3", "-msse4.1", "-DENABLE_SSE2", "-DENABLE_SSSE3", "-DENABLE_SSE4_1"]
# Built without DeSmuME's vector macros even in the vector build: the software rasterizer's SSE2 pixel code calls a function with an older signature (it does not compile).
# The compiler still vectorises what it can there (-msimd128).
NO_VECTOR_MACROS = ("rasterize.cpp",)

# Files the Makefile lists that a browser build does not use: the command line (needs glib), the x86 vector variants and JIT, OpenGL and sound back ends.
SKIP = ("commandline.cpp", "colorspacehandler_SSE2", "colorspacehandler_AVX2", "colorspacehandler_AltiVec", "arm_jit", "AsmJit", "OGLRender", "mic_",
        "SndOut", "Timestretcher", "SoundTouch", "features_cpu", "utils/task.cpp")  # task.cpp: the port keeps its own one-thread Task in task.h
FLAGS = ["-O3", "-flto", "-DHAVE_LIBZ", "-sUSE_ZLIB=1", "-w"]
EXTRA_FLAGS: list[str] = []  # filled in by main(): -DHAVE_JIT when a patch brought the JIT
EXPORTS = ["_main", "_malloc", "_free", "_prepareRomBuffer", "_loadROM", "_runFrame", "_getSymbol", "_savGetSize", "_savGetPointer", "_savUpdateChangeFlag",
           "_fillAudioBuffer", "_setSampleRate", "_emuSetOpt", "_micWriteSamples", "_reset",
           "_stateSave", "_stateGetPointer", "_stateLoad", "_setSpuMute"]


def tools_env() -> dict[str, str]:
    """The environment `emsdk_env` would make: the compiler, its node and its python first on the path."""
    env = dict(os.environ)
    extra = [EMSDK, EMSDK / "upstream" / "emscripten", *sorted((EMSDK / "node").glob("*/bin")), *sorted((EMSDK / "python").glob("*"))]
    env["PATH"] = os.pathsep.join([str(p) for p in extra] + [env.get("PATH", "")])
    env["EMSDK"] = str(EMSDK)
    env["EM_CONFIG"] = str(EMSDK / ".emscripten")
    return env


def run(command: list[str], **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(command, check=True, **kwargs)


def fetch_source() -> Path:
    """The pinned upstream source with the patches in emulator/patches/ applied. When a patch changes, the source is put back to the pinned commit and patched again
    (and everything is compiled again, since any file may have changed)."""
    if not WORK.exists():
        BUILD.mkdir(parents=True, exist_ok=True)
        run(["git", "-c", "http.sslBackend=schannel", "clone", UPSTREAM, str(WORK)])
    patches = sorted((HERE / "patches").glob("*.patch"))
    fingerprint = hashlib.sha256(b"".join(p.name.encode() + p.read_bytes() for p in patches)).hexdigest()
    marker = WORK / ".soullink-patches"
    if not marker.exists() or marker.read_text() != fingerprint:
        run(["git", "reset", "-q", "--hard", UPSTREAM_COMMIT], cwd=WORK)
        run(["git", "clean", "-fdq"], cwd=WORK)
        for patch in patches:
            run(["git", "apply", "--ignore-whitespace", str(patch)], cwd=WORK)
            print("applied", patch.name)
        marker.write_text(fingerprint)
        shutil.rmtree(OBJ, ignore_errors=True)
        shutil.rmtree(BUILD / "obj-simd", ignore_errors=True)
    return WORK / "desmume"


def has_jit(src: Path) -> bool:
    """Whether a patch brought the WebAssembly JIT (arm_jit_wasm.cpp): without it the ARM code is interpreted, about 10 times slower."""
    return (src / "src" / "arm_jit_wasm.cpp").exists()


def source_files(src: Path, simd: bool = False) -> list[Path]:
    """The unconditional .c and .cpp files in `libdesmume_a_SOURCES` of src/Makefile.am (what DeSmuME's own build compiles for every platform), minus SKIP."""
    files: list[str] = []
    depth_off = 0  # inside an `if` block we do not build
    listing = False
    for line in (src / "src" / "Makefile.am").read_text(encoding="utf-8", errors="replace").splitlines():
        text = line.strip()
        if text.startswith("if "):
            depth_off += 1
        elif text == "endif":
            depth_off = max(0, depth_off - 1)
        if depth_off:
            continue
        if re.match(r"libdesmume_a_SOURCES\s*\+?=", text):
            listing = True
            text = text.split("=", 1)[1]
        elif not listing:
            continue
        files += re.findall(r"[\w/\-.]+\.(?:cpp|c)\b", text)
        listing = text.endswith("\\")
    skip = [bit for bit in SKIP if not (simd and bit == "colorspacehandler_SSE2")]  # the vector build uses the SSE2 colour conversion
    found = [src / "src" / name for name in files if not any(bit in name for bit in skip) and (src / "src" / name).exists()]  # the Makefile names a file or two the port left out
    extra = [src / "src" / "driver.cpp", src / "src" / "libretro-common" / "encodings" / "encoding_utf.c", src / "wasm-port" / "main.cpp", HERE / "stubs.cpp"]
    if has_jit(src):
        extra.append(src / "src" / "arm_jit_wasm.cpp")
    return found + extra


def compile_one(compiler: Path, src: Path, source: Path, env: dict[str, str]) -> Path:
    name = str(source.relative_to(src)) if src in source.parents else "ours_" + source.name
    out = OBJ / (name.replace("/", "_").replace("\\", "_") + ".o")
    if out.exists() and out.stat().st_mtime >= source.stat().st_mtime:
        return out
    c_file = source.suffix == ".c"
    extra = [flag for flag in EXTRA_FLAGS if not (source.name in NO_VECTOR_MACROS and flag.startswith(("-DENABLE_S", "-msse", "-mssse")))]
    command = [str(compiler), *(["-std=gnu11", "-Wno-error=implicit-function-declaration"] if c_file else ["-std=gnu++14"]), *FLAGS, *extra,
               f"-I{src / 'src'}", f"-I{src / 'src' / 'libretro-common' / 'include'}", f"-I{src / 'src' / 'frontend'}", "-c", str(source), "-o", str(out)]
    result = subprocess.run(command, env=env, capture_output=True, text=True)
    if result.returncode:
        print(f"FAILED {source.name}:\n{result.stderr[-1500:]}")
        raise SystemExit(1)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=ROOT / "web" / "public" / "emulator")
    parser.add_argument("--check", action="store_true", help="only list what would be compiled")
    parser.add_argument("--simd", action="store_true", help="build nds-simd.js and nds-simd.wasm with the vector code on")
    parser.add_argument("--profile", action="store_true", help="build nds-profile.js and nds-profile.wasm with the function names kept, for a profiler")
    args = parser.parse_args()
    global OBJ
    if args.simd:
        OBJ = BUILD / "obj-simd"
        EXTRA_FLAGS.extend(SIMD_FLAGS)
    stem = "nds-simd" if args.simd else "nds-profile" if args.profile else "nds"
    src = fetch_source()
    files = source_files(src, args.simd)
    if args.check:
        print(f"{len(files)} files:", *[str(f.relative_to(src)) for f in files], sep="\n  ")
        return
    if has_jit(src):
        EXTRA_FLAGS.append("-DHAVE_JIT")
    env = tools_env()
    em = shutil.which("em++", path=env["PATH"])
    emcc = shutil.which("emcc", path=env["PATH"])
    if not em or not emcc:
        sys.exit(f"Emscripten was not found in {EMSDK}: install it (emsdk install, emsdk activate) or set SOULLINK_EMSDK.")
    OBJ.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as pool:
        objects = list(pool.map(lambda f: compile_one(Path(emcc if f.suffix == ".c" else em), src, f, env), files))
    args.out.mkdir(parents=True, exist_ok=True)
    link = [em, "-O3", "-flto", *[str(o) for o in objects], "-o", str(args.out / f"{stem}.js"), *(["-msimd128"] if args.simd else []), *(["--profiling-funcs"] if args.profile else []), "-sUSE_ZLIB=1", "-sALLOW_MEMORY_GROWTH=1", "-sINITIAL_MEMORY=256MB",
            "-sMAXIMUM_MEMORY=1GB", "-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sEXPORT_NAME=createDesmume", "-sEXPORTED_FUNCTIONS=" + ",".join(EXPORTS),
            "-sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP16,HEAPU32,wasmTable"]
    if has_jit(src):
        link.append("-sALLOW_TABLE_GROWTH=1")  # the JIT adds the functions it compiles to the module's table
    run(link, env=env)
    for name in (f"{stem}.js", f"{stem}.wasm"):
        print(f"{args.out / name}  {(args.out / name).stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
