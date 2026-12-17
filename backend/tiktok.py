"""TikTok connection through TikTok's official public oEmbed API (no key needed).

Paste a TikTok link -> we get the title, author and cover, and the video id for the official embed player
(https://www.tiktok.com/player/v1/<id>). Short links (vm.tiktok.com / vt.tiktok.com) are resolved first.
"""
import re
from urllib.parse import quote

import httpx

VIDEO_RE = re.compile(r"/video/(\d+)")
HEADERS = {"User-Agent": "Mozilla/5.0 (BakersDozenClubSite)"}


def video_id(url: str) -> str | None:
    m = VIDEO_RE.search(url or "")
    return m.group(1) if m else None


def lookup(url: str) -> dict:
    url = (url or "").strip()
    if not re.match(r"^https?://([a-z0-9-]+\.)?tiktok\.com/", url):
        raise ValueError("That doesn't look like a TikTok link")
    final = url
    if not video_id(url):  # short link -> follow redirects to the full URL
        r = httpx.get(url, headers=HEADERS, follow_redirects=True, timeout=10)
        final = str(r.url)
    vid = video_id(final)
    meta = {"url": final, "video_id": vid, "embed": f"https://www.tiktok.com/player/v1/{vid}" if vid else None}
    try:
        r = httpx.get(f"https://www.tiktok.com/oembed?url={quote(final, safe='')}", headers=HEADERS, timeout=10)
        if r.status_code == 200:
            d = r.json()
            meta.update(title=d.get("title"), author=d.get("author_name"), author_url=d.get("author_url"),
                        thumbnail=d.get("thumbnail_url"))
    except (httpx.HTTPError, ValueError):
        pass  # still usable with just the id/embed
    return meta


def search_url(query: str) -> str:
    return f"https://www.tiktok.com/search?q={quote(query)}"
