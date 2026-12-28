"""Settings, read from environment variables or the project's .env file."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable
from urllib.parse import urlsplit

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"
DEFAULT_DATABASE = "soullink"


def read_env_file(path: Path = ENV_FILE) -> dict[str, str]:
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except FileNotFoundError:
        return {}
    values = {}
    for line in lines:
        key, separator, value = line.strip().partition("=")
        if separator and not key.startswith("#"):
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            values[key.strip()] = value
    return values


def setting(name: str, default: str = "") -> str:
    return os.environ.get(name) or read_env_file().get(name) or default


LOCAL_HOST = "127.0.0.1"
# Local sign-in only works on the port registered as a redirect with Discord.
LOCAL_PORT = 8777
# Render's default. It sets PORT to say which port it expects.
HOSTED_PORT = 10000


class ConfigError(ValueError):
    """A setting is missing or wrong. The message says which."""


@dataclass(frozen=True)
class Serving:
    host: str
    port: int
    public_url: str
    #: Other names of this site, which send people to `public_url` (a renamed site: ALIAS_HOSTS).
    aliases: tuple[str, ...] = ()


def public_address(text: str) -> str:
    """The site's address as browsers send it: https and a host name."""
    problem = ConfigError("PUBLIC_URL must be the site's address, "
                          "such as https://example.com.")
    try:
        parts = urlsplit(text.strip())
        port = parts.port
    except ValueError:
        raise problem from None
    if (parts.scheme != "https" or not parts.hostname or parts.username
            or parts.password or port not in (None, 443)
            or parts.path not in ("", "/") or parts.query or parts.fragment):
        raise problem
    return f"https://{parts.hostname}"


_HOST_NAME = re.compile(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+")


def alias_hosts(text: str, public_url: str) -> tuple[str, ...]:
    """From ALIAS_HOSTS, host names separated by commas (no address, no port): the site's old or other names, which only send people on to the public address."""
    names: list[str] = []
    for part in text.split(","):
        name = part.strip().lower()
        if not name:
            continue
        if not _HOST_NAME.fullmatch(name):
            raise ConfigError("ALIAS_HOSTS must be host names separated by commas, such as old.example.com.")
        if name != urlsplit(public_url).hostname and name not in names:
            names.append(name)
    return tuple(names)


@dataclass(frozen=True)
class HelperDownload:
    """Where the helper program can be downloaded: it is a 30 MB file, so it is kept on a release page and the site only points to it (and says its hash, so a
    player can check what they got). Not set: the site says the helper is not published yet."""

    url: str
    version: str = ""
    sha256: str = ""


def helper_download(read: Callable[[str], str] = setting) -> HelperDownload | None:
    """From HELPER_URL (an https address), HELPER_VERSION and HELPER_SHA256. None if HELPER_URL is not set."""
    url = read("HELPER_URL").strip()
    if not url:
        return None
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        raise ConfigError("HELPER_URL must be an https address.")
    sha256 = read("HELPER_SHA256").strip().lower()
    if sha256 and (len(sha256) != 64 or any(c not in "0123456789abcdef" for c in sha256)):
        raise ConfigError("HELPER_SHA256 must be 64 hexadecimal characters.")
    return HelperDownload(url, read("HELPER_VERSION").strip(), sha256)


def serving(hosted: bool, local_port: int = LOCAL_PORT,
            read: Callable[[str], str] = setting) -> Serving:
    """Where to listen, and the address players use."""
    if not hosted:
        return Serving(LOCAL_HOST, local_port, f"http://{LOCAL_HOST}:{local_port}")
    port = read("PORT") or str(HOSTED_PORT)
    if not (port.isascii() and port.isdigit() and 0 < int(port) < 65536):
        raise ConfigError("PORT must be a port number.")
    public_url = public_address(read("PUBLIC_URL"))
    return Serving("0.0.0.0", int(port), public_url, alias_hosts(read("ALIAS_HOSTS"), public_url))
