"""Writes web/src/site/licenses.json: the software the site is built with, and under which licence, read from the packages' own metadata (never written from memory).

    .venv/Scripts/python tools/make_licenses.py

The credits page (web/src/site/LegalPages.tsx) lists them. Run it again when a dependency is added or changed.
"""

import json
import re
import sys
from importlib import metadata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
OUT = WEB / "src" / "site" / "licenses.json"


def node_package(name: str) -> dict:
    data = json.loads((WEB / "node_modules" / name / "package.json").read_text(encoding="utf-8"))
    license_ = data.get("license") or (data.get("licenses") or [{}])[0].get("type")
    home = data.get("homepage") or (data.get("repository") or {}).get("url", "")
    home = re.sub(r"^git\+", "", home or "").removesuffix(".git")
    return {"name": name, "version": data["version"], "license": license_, "url": home}


def python_package(name: str) -> dict:
    info = metadata.metadata(name)
    license_ = info.get("License-Expression") or ""
    if not license_:
        text = info.get("License") or ""
        license_ = text if text and len(text) < 60 and "\n" not in text else ""
    if not license_:
        classes = [one.split("::")[-1].strip() for one in info.get_all("Classifier") or [] if one.startswith("License ::")]
        license_ = " / ".join(classes)
    urls = {one.split(",", 1)[0].strip().lower(): one.split(",", 1)[1].strip() for one in info.get_all("Project-URL") or [] if "," in one}
    return {"name": name, "version": metadata.version(name), "license": license_,
            "url": info.get("Home-page") or urls.get("homepage") or urls.get("source") or urls.get("repository") or ""}


def main() -> None:
    web = json.loads((WEB / "package.json").read_text(encoding="utf-8"))
    runtime = [node_package(name) for name in sorted(web["dependencies"])]
    # What turns the source into the files the site serves; its licences ask for no notice in the result, and it is named here anyway.
    built_with = [node_package(name) for name in ("vite", "tailwindcss", "typescript")]
    wanted = [line.split(">")[0].split("=")[0].strip() for line in (ROOT / "tracker" / "requirements.txt").read_text(encoding="utf-8").splitlines() if line.strip() and not line.startswith("#")]
    server = [python_package(name) for name in wanted + ["starlette", "pydantic"]]
    result = {"page": runtime, "builtWith": built_with, "server": server}
    OUT.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\r\n")
    for group, items in result.items():
        for one in items:
            print(f"{group:9s} {one['name']:22s} {one['version']:10s} {one['license'] or '???':24s} {one['url']}")
            if not one["license"]:
                sys.exit(f"No licence found for {one['name']}.")


if __name__ == "__main__":
    main()
