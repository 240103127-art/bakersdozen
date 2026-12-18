"""Saving uploaded photos, music, videos and formation files.

Locally they go to backend/data/uploads/ and are served at /uploads/... .
On the live site (Vercel, whose disk is wiped all the time) they go to Vercel Blob instead and the
database keeps the file's full https://...blob.vercel-storage.com/... address. Vercel Blob is used
when the project has a Blob store connected (BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID is set).
"""
import base64
import io
import mimetypes
import os
import secrets

from PIL import Image, ImageOps

from db import UPLOADS

MAX_BYTES = 15 * 1024 * 1024
USE_BLOB = bool(os.getenv("BLOB_READ_WRITE_TOKEN") or os.getenv("BLOB_STORE_ID"))
# A Vercel function accepts at most 4.5 MB per request, so on the live site files are capped below that.
# Videos and songs go on YouTube / Spotify and are added as links.
UPLOAD_LIMIT_MB = float(os.getenv("UPLOAD_LIMIT_MB", "4")) if USE_BLOB else None


def _store(data: bytes, folder: str, ext: str) -> str:
    """Save bytes under folder/ with a random name. Returns the address the site shows it at."""
    name = f"{secrets.token_hex(8)}{ext}"
    if USE_BLOB:
        from vercel.blob import sync as blob
        ctype = mimetypes.guess_type(name)[0] or "application/octet-stream"
        try:
            res = blob.put_blob(f"{folder}/{name}", data, access=os.getenv("BLOB_ACCESS", "public"),
                                content_type=ctype, cache_control_max_age=31536000)  # names never repeat
        except Exception as e:
            print("blob upload failed:", type(e).__name__, e)
            raise ValueError("Saving the file failed, try again in a moment") from e
        return res.url
    d = UPLOADS / folder
    d.mkdir(parents=True, exist_ok=True)
    (d / name).write_bytes(data)
    return f"/uploads/{folder}/{name}"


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
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality)
    return _store(buf.getvalue(), folder, ".jpg")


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
    elif url and USE_BLOB and ".blob.vercel-storage.com/" in url:
        try:
            from vercel.blob import sync as blob
            blob.delete_blob(url)
        except Exception as e:  # a file left behind must never break deleting the entry
            print("blob delete skipped:", e)


AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".webm"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".m4v", ".mkv"}
FORMATION_EXT = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".mov", ".webm"}


async def save_upload(upload, folder: str, allowed: set[str], max_mb: int) -> tuple[str, int]:
    """Stream an uploaded file to disk in chunks (works for big videos). Returns (url, size)."""
    ext = os.path.splitext(upload.filename or "")[1].lower()
    if ext not in allowed:
        raise ValueError(f"File type {ext or '?'} is not allowed. Use: {', '.join(sorted(allowed))}")
    if USE_BLOB:
        limit = int(min(max_mb, UPLOAD_LIMIT_MB) * 1024 * 1024)
        data = bytearray()
        while chunk := await upload.read(1024 * 1024):
            data += chunk
            if len(data) > limit:
                raise ValueError(too_big_message())
        return _store(bytes(data), folder, ext), len(data)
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


def too_big_message() -> str:
    return (f"On the live site a file can be up to {UPLOAD_LIMIT_MB:g} MB. Put videos on YouTube and add the link; "
            "for songs, add a Spotify link.")
