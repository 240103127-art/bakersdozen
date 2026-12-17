"""Saving uploaded photos (member avatars, gallery) to backend/data/uploads/."""
import base64
import io
import secrets

from PIL import Image, ImageOps

from db import UPLOADS

MAX_BYTES = 15 * 1024 * 1024


def _decode(data_url: str) -> Image.Image:
    if "," in data_url:
        data_url = data_url.split(",", 1)[1]
    raw = base64.b64decode(data_url, validate=False)
    if len(raw) > MAX_BYTES:
        raise ValueError("image is too big (max 15 MB)")
    try:
        img = Image.open(io.BytesIO(raw))
        img = ImageOps.exif_transpose(img)
        return img.convert("RGB")
    except Exception:
        raise ValueError("this file is not an image")


def _save(img: Image.Image, folder: str, quality: int = 86) -> str:
    d = UPLOADS / folder
    d.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_hex(8)}.jpg"
    img.save(d / name, "JPEG", quality=quality)
    return f"/uploads/{folder}/{name}"


def save_avatar(data_url: str) -> str:
    img = _decode(data_url)
    side = min(img.size)
    left, top = (img.width - side) // 2, (img.height - side) // 2
    img = img.crop((left, top, left + side, top + side)).resize((320, 320), Image.LANCZOS)
    return _save(img, "avatars")


def save_gallery(data_url: str) -> dict:
    img = _decode(data_url)
    img.thumbnail((2000, 2000), Image.LANCZOS)
    full = _save(img, "gallery")
    th = img.copy()
    th.thumbnail((600, 600), Image.LANCZOS)
    thumb = _save(th, "gallery/thumbs", quality=80)
    return {"file": full, "thumb": thumb, "width": img.width, "height": img.height}


def delete(url: str | None) -> None:
    if url and url.startswith("/uploads/"):
        p = UPLOADS / url.removeprefix("/uploads/")
        try:
            p.unlink(missing_ok=True)
        except OSError:
            pass


AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".webm"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".m4v", ".mkv"}
FORMATION_EXT = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".mov", ".webm"}


async def save_upload(upload, folder: str, allowed: set[str], max_mb: int) -> tuple[str, int]:
    """Stream an uploaded file to disk in chunks (works for big videos). Returns (url, size)."""
    import os
    ext = os.path.splitext(upload.filename or "")[1].lower()
    if ext not in allowed:
        raise ValueError(f"File type {ext or '?'} is not allowed. Use: {', '.join(sorted(allowed))}")
    d = UPLOADS / folder
    d.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_hex(8)}{ext}"
    size, limit = 0, max_mb * 1024 * 1024
    with open(d / name, "wb") as f:
        while chunk := await upload.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                f.close()
                (d / name).unlink(missing_ok=True)
                raise ValueError(f"File is too big (max {max_mb} MB)")
            f.write(chunk)
    return f"/uploads/{folder}/{name}", size


def save_poster(data_url: str) -> str:
    img = _decode(data_url)
    img.thumbnail((960, 960), Image.LANCZOS)
    return _save(img, "videos/posters", quality=80)
