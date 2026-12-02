"""Sign in with Discord (OAuth2 authorization code flow).

Only the `identify` scope is requested. The access token is used once to read the
player's ID, name and avatar, and is never stored.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

AUTHORIZE_URL = "https://discord.com/oauth2/authorize"
TOKEN_URL = "https://discord.com/api/oauth2/token"
USER_URL = "https://discord.com/api/users/@me"
# Discord rejects the default Python user agent.
USER_AGENT = "SoulLinkTracker/1.0"
TIMEOUT_SECONDS = 15


class SignInError(RuntimeError):
    """Discord sign-in failed. The message never includes secrets or codes."""


@dataclass(frozen=True)
class Identity:
    discord_id: str
    name: str
    avatar: str | None


def _fetch(request: urllib.request.Request, step: str) -> dict:
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            data = json.load(response)
    except urllib.error.HTTPError as error:
        reason = ""
        try:
            # A short code such as "invalid_client" explains most setup mistakes.
            reason = f" ({str(json.load(error)['error'])[:40]})"
        except (ValueError, KeyError, TypeError):
            pass
        raise SignInError(f"Discord {step} request returned {error.code}{reason}.") from None
    except (OSError, ValueError) as error:
        raise SignInError(f"Discord {step} request failed ({type(error).__name__}).") from None
    if not isinstance(data, dict):
        raise SignInError(f"Discord {step} request returned unexpected data.")
    return data


class DiscordSignIn:
    def __init__(self, client_id: str, client_secret: str) -> None:
        self._client_id = client_id
        self._client_secret = client_secret

    def authorize_url(self, redirect_uri: str, state: str, prompt: str = "none") -> str:
        """`prompt` "none" lets Discord skip its approval screen for people who already approved
        this site, so signing back in is one quick bounce. "consent" always asks, which is how
        someone picks another account."""
        query = urllib.parse.urlencode({
            "client_id": self._client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "identify",
            "state": state,
            "prompt": prompt,
        })
        return f"{AUTHORIZE_URL}?{query}"

    def identify(self, code: str, redirect_uri: str) -> Identity:
        form = urllib.parse.urlencode({
            "client_id": self._client_id,
            "client_secret": self._client_secret,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
        }).encode()
        token = _fetch(urllib.request.Request(TOKEN_URL, data=form, headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": USER_AGENT,
        }), "token").get("access_token")
        if not token:
            raise SignInError("Discord did not return an access token.")
        user = _fetch(urllib.request.Request(USER_URL, headers={
            "Authorization": f"Bearer {token}",
            "User-Agent": USER_AGENT,
        }), "user")
        discord_id = str(user.get("id", ""))
        if not discord_id.isdigit():
            raise SignInError("Discord did not return a user ID.")
        name = str(user.get("global_name") or user.get("username") or "Player")
        avatar = user.get("avatar")
        return Identity(discord_id, name[:64], str(avatar) if avatar else None)
