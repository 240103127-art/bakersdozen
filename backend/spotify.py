"""Spotify Web API (client-credentials flow) for finding example tracks by genre."""
import base64
import os
import time

import httpx

_token = {"value": None, "expires": 0.0}


def configured() -> bool:
    return bool(os.getenv("SPOTIFY_CLIENT_ID") and os.getenv("SPOTIFY_CLIENT_SECRET"))


def _get_token() -> str:
    if _token["value"] and time.time() < _token["expires"] - 60:
        return _token["value"]
    cid, secret = os.getenv("SPOTIFY_CLIENT_ID"), os.getenv("SPOTIFY_CLIENT_SECRET")
    auth = base64.b64encode(f"{cid}:{secret}".encode()).decode()
    r = httpx.post(
        "https://accounts.spotify.com/api/token",
        data={"grant_type": "client_credentials"},
        headers={"Authorization": f"Basic {auth}"},
        timeout=10,
    )
    r.raise_for_status()
    data = r.json()
    _token["value"], _token["expires"] = data["access_token"], time.time() + data["expires_in"]
    return _token["value"]


def _track(t: dict) -> dict:
    images = t.get("album", {}).get("images") or [{}]
    return {
        "id": t["id"],
        "name": t["name"],
        "artists": ", ".join(a["name"] for a in t.get("artists", [])),
        "album": t.get("album", {}).get("name"),
        "image": images[-1].get("url") if len(images) == 1 else images[1].get("url"),
        "url": t.get("external_urls", {}).get("spotify"),
        "embed": f"https://open.spotify.com/embed/track/{t['id']}",
    }


def search_genre(genre: str, limit: int = 10, market: str = "KZ") -> dict:
    """Return example tracks for a genre. Tries the genre: filter first, then free text."""
    genre = (genre or "").strip()
    if not genre:
        raise ValueError("genre is empty")
    search_url = f"https://open.spotify.com/search/{genre.replace(' ', '%20')}"
    if not configured():
        return {"configured": False, "genre": genre, "tracks": [], "search_url": search_url}
    headers = {"Authorization": f"Bearer {_get_token()}"}
    tracks: list[dict] = []
    for q in (f'genre:"{genre}"', f"{genre} dance"):
        r = httpx.get(
            "https://api.spotify.com/v1/search",
            params={"q": q, "type": "track", "limit": limit, "market": market},
            headers=headers, timeout=10,
        )
        r.raise_for_status()
        items = r.json().get("tracks", {}).get("items", [])
        tracks = [_track(t) for t in items if t]
        if tracks:
            break
    return {"configured": True, "genre": genre, "tracks": tracks, "search_url": search_url}
