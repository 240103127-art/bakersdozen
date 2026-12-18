"""Baker's Dozen club website - FastAPI backend.

Run:  cd backend && uvicorn app:app --reload   then open http://localhost:8000
"""
import json
import os
import re
import secrets
from pathlib import Path
from urllib.parse import parse_qs, urlparse


def _load_env(path: Path) -> None:
    if path.exists():
        for line in path.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_env(Path(__file__).parent / ".env")

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile  # noqa: E402
from fastapi.responses import FileResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402

import club  # noqa: E402
import formations as fm  # noqa: E402
import media  # noqa: E402
import tiktok  # noqa: E402
import rag  # noqa: E402
import spotify  # noqa: E402
from db import (ARRANGERS, GOV_ROLES, HEADS, SCHEDULERS, ROLE_LABELS, TASK_GIVERS, UPLOADS, USE_TURSO, db, hash_password,  # noqa: E402
                init_db, jload, rows, verify_password)

FRONTEND = Path(__file__).parent.parent / "frontend"

app = FastAPI(title="Baker's Dozen")
init_db()
if not USE_TURSO:  # the live site's database is in Turso, which keeps its own restore points
    try:
        from backup import backup_db
        backup_db()  # small safety copy of the database at every start (last 10 kept)
    except Exception as e:  # a failed backup must never stop the site
        print("backup skipped:", e)


# ---------------- auth ----------------
def current_user(authorization: str = Header(default="")) -> dict:
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(401, "Log in first")
    with db() as conn:
        r = conn.execute(
            "SELECT u.id, u.username, u.full_name, u.role, u.color, u.photo FROM sessions s "
            "JOIN users u ON u.id = s.user_id WHERE s.token = ? AND u.active = 1", (token,)).fetchone()
    if not r:
        raise HTTPException(401, "Session expired, log in again")
    u = dict(r)
    u["is_gov"] = u["role"] in GOV_ROLES
    u["can_arrange"] = u["role"] in ARRANGERS
    u["can_give_tasks"] = u["role"] in TASK_GIVERS
    u["is_head"] = u["role"] in HEADS
    u["can_schedule"] = u["role"] in SCHEDULERS
    u["role_label"] = ROLE_LABELS.get(u["role"], u["role"])
    return u


def arranger(user: dict = Depends(current_user)) -> dict:
    if not user["can_arrange"]:
        raise HTTPException(403, "Arrangements are made by the Vice Head (or the Head)")
    return user


def task_giver(user: dict = Depends(current_user)) -> dict:
    if not user["can_give_tasks"]:
        raise HTTPException(403, "Tasks are given by the Coordinator (or the Head)")
    return user


def head_user(user: dict = Depends(current_user)) -> dict:
    if not user["is_head"]:
        raise HTTPException(403, "Only the Head can do this")
    return user


def scheduler(user: dict = Depends(current_user)) -> dict:
    if not user["can_schedule"]:
        raise HTTPException(403, "The rehearsal schedule is set by the Vice Head (or the Head)")
    return user


def gov_user(user: dict = Depends(current_user)) -> dict:
    if not user["is_gov"]:
        raise HTTPException(403, "Only the Head, Vice Head or Coordinator can do this")
    return user


class LoginIn(BaseModel):
    username: str
    password: str


@app.post("/api/login")
def login(body: LoginIn):
    with db() as conn:
        r = conn.execute("SELECT * FROM users WHERE username = ? AND active = 1",
                         (body.username.strip().lower(),)).fetchone()
        if not r or not verify_password(body.password, r["password_hash"]):
            raise HTTPException(401, "Wrong username or password")
        token = secrets.token_urlsafe(32)
        conn.execute("INSERT INTO sessions (token, user_id) VALUES (?, ?)", (token, r["id"]))
    return {"token": token}


@app.post("/api/logout")
def logout(authorization: str = Header(default="")):
    with db() as conn:
        conn.execute("DELETE FROM sessions WHERE token = ?", (authorization.removeprefix("Bearer ").strip(),))
    return {"ok": True}


@app.get("/api/me")
def me(user: dict = Depends(current_user)):
    return user


class PasswordIn(BaseModel):
    old_password: str
    new_password: str = Field(min_length=6)


@app.post("/api/me/password")
def change_password(body: PasswordIn, user: dict = Depends(current_user)):
    with db() as conn:
        r = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not verify_password(body.old_password, r["password_hash"]):
            raise HTTPException(400, "Old password is wrong")
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(body.new_password), user["id"]))
    return {"ok": True}


# ---------------- members ----------------
class MemberIn(BaseModel):
    username: str
    full_name: str
    role: str = "member"
    color: str = "#e63946"
    password: str | None = None


@app.get("/api/members")
def list_members(user: dict = Depends(current_user)):
    people = club.members()
    if not user["is_gov"]:  # login names are for the government only
        people = [{k: v for k, v in m.items() if k != "username"} for m in people]
    return people


@app.post("/api/members")
def add_member(body: MemberIn, user: dict = Depends(head_user)):
    if body.role not in ROLE_LABELS:
        raise HTTPException(400, "Unknown role")
    pw = body.password or "bakers13"
    with db() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO users (username, password_hash, full_name, role, color) VALUES (?,?,?,?,?)",
                (body.username.strip().lower(), hash_password(pw), body.full_name.strip(), body.role, body.color))
        except Exception:
            raise HTTPException(400, "That username is taken")
    return {"id": cur.lastrowid, "password": pw}


@app.put("/api/members/{mid}")
def edit_member(mid: int, body: MemberIn, user: dict = Depends(head_user)):
    with db() as conn:
        conn.execute("UPDATE users SET username=?, full_name=?, role=?, color=? WHERE id=?",
                     (body.username.strip().lower(), body.full_name, body.role, body.color, mid))
        if body.password:
            conn.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(body.password), mid))
    return {"ok": True}


@app.delete("/api/members/{mid}")
def remove_member(mid: int, user: dict = Depends(head_user)):
    if mid == user["id"]:
        raise HTTPException(400, "You can't remove yourself")
    with db() as conn:
        conn.execute("UPDATE users SET active = 0 WHERE id = ?", (mid,))
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (mid,))
    return {"ok": True}


# ---------------- rehearsals & attendance ----------------
class RehearsalIn(BaseModel):
    date: str
    start_time: str
    end_time: str | None = None
    location: str | None = "Dance hall"
    note: str | None = None


@app.get("/api/rehearsals")
def list_rehearsals(user: dict = Depends(current_user)):
    with db() as conn:
        out = rows(conn.execute("""
            SELECT r.*, (SELECT COUNT(*) FROM attendance a WHERE a.rehearsal_id=r.id AND a.status IN ('present','late')) AS came,
                        (SELECT COUNT(*) FROM attendance a WHERE a.rehearsal_id=r.id) AS marked,
                        (SELECT status FROM attendance a WHERE a.rehearsal_id=r.id AND a.user_id=?) AS my_status
            FROM rehearsals r ORDER BY r.date DESC, r.start_time DESC""", (user["id"],)))
    return out


@app.put("/api/rehearsals/{rid}")
def edit_rehearsal(rid: int, body: RehearsalIn, user: dict = Depends(scheduler)):
    with db() as conn:
        conn.execute("UPDATE rehearsals SET date=?, start_time=?, end_time=?, location=?, note=? WHERE id=?",
                     (body.date, body.start_time, body.end_time, body.location, body.note, rid))
    return {"ok": True}


@app.post("/api/rehearsals")
def add_rehearsal(body: RehearsalIn, user: dict = Depends(scheduler)):
    with db() as conn:
        cur = conn.execute("INSERT INTO rehearsals (date, start_time, end_time, location, note) VALUES (?,?,?,?,?)",
                           (body.date, body.start_time, body.end_time, body.location, body.note))
    return {"id": cur.lastrowid}


@app.delete("/api/rehearsals/{rid}")
def delete_rehearsal(rid: int, user: dict = Depends(scheduler)):
    with db() as conn:
        conn.execute("DELETE FROM rehearsals WHERE id = ?", (rid,))
    return {"ok": True}


@app.get("/api/rehearsals/{rid}/attendance")
def get_attendance(rid: int, user: dict = Depends(current_user)):
    with db() as conn:
        marks = {r["user_id"]: r["status"] for r in rows(conn.execute(
            "SELECT user_id, status FROM attendance WHERE rehearsal_id = ?", (rid,)))}
    return [{**m, "status": marks.get(m["id"])} for m in club.members()]


class AttendanceIn(BaseModel):
    marks: dict[int, str | None]


@app.put("/api/rehearsals/{rid}/attendance")
def save_attendance(rid: int, body: AttendanceIn, user: dict = Depends(gov_user)):
    with db() as conn:
        for uid, status in body.marks.items():
            if status is None:
                conn.execute("DELETE FROM attendance WHERE rehearsal_id=? AND user_id=?", (rid, uid))
            elif status in ("present", "late", "absent", "excused"):
                conn.execute("INSERT OR REPLACE INTO attendance (rehearsal_id, user_id, status) VALUES (?,?,?)",
                             (rid, uid, status))
    return {"ok": True}


@app.get("/api/attendance/stats")
def attendance_stats(user: dict = Depends(gov_user)):
    return club.attendance_stats()


# ---------------- events ----------------
class EventIn(BaseModel):
    performance: str
    event_name: str | None = None
    location: str
    starts_at: str
    notes: str | None = None
    performers: list[int] = []


@app.get("/api/events")
def list_events(all: int = 0, user: dict = Depends(current_user)):
    if all:
        return club.upcoming_events(limit=200, include_past=True)
    return club.upcoming_events(limit=50)


def _event_values(b: EventIn):
    return (b.performance, b.event_name, b.location, b.starts_at, b.notes, json.dumps(b.performers))


@app.post("/api/events")
def add_event(body: EventIn, user: dict = Depends(head_user)):
    with db() as conn:
        cur = conn.execute("INSERT INTO events (performance, event_name, location, starts_at, notes, performers, "
                           "created_by) VALUES (?,?,?,?,?,?,?)", (*_event_values(body), user["id"]))
    return {"id": cur.lastrowid}


@app.put("/api/events/{eid}")
def edit_event(eid: int, body: EventIn, user: dict = Depends(head_user)):
    with db() as conn:
        conn.execute("UPDATE events SET performance=?, event_name=?, location=?, starts_at=?, notes=?, performers=? "
                     "WHERE id=?", (*_event_values(body), eid))
    return {"ok": True}


@app.delete("/api/events/{eid}")
def delete_event(eid: int, user: dict = Depends(head_user)):
    with db() as conn:
        conn.execute("DELETE FROM events WHERE id = ?", (eid,))
    return {"ok": True}


# ---------------- formations ----------------
class FormationIn(BaseModel):
    title: str
    event_id: int | None = None
    performance_id: int | None = None
    data: dict


@app.get("/api/formations")
def list_formations(user: dict = Depends(current_user)):
    with db() as conn:
        out = rows(conn.execute("""SELECT f.id, f.title, f.event_id, f.performance_id, f.updated_at, f.data, p.name AS performance
            FROM formations f LEFT JOIN performances p ON p.id=f.performance_id ORDER BY f.updated_at DESC"""))
    for f in out:
        d = jload(f.pop("data"), {})
        f["dancers"] = len(d.get("dancers", []))
        f["scenes"] = len(d.get("scenes", []))
    return out


@app.get("/api/formations/{fid}")
def get_formation(fid: int, user: dict = Depends(current_user)):
    with db() as conn:
        r = conn.execute("SELECT * FROM formations WHERE id = ?", (fid,)).fetchone()
    if not r:
        raise HTTPException(404, "Not found")
    f = dict(r)
    f["data"] = jload(f["data"], {})
    return f


@app.post("/api/formations")
def add_formation(body: FormationIn, user: dict = Depends(arranger)):
    with db() as conn:
        cur = conn.execute("INSERT INTO formations (title, event_id, performance_id, data, updated_by) VALUES (?,?,?,?,?)",
                           (body.title, body.event_id, body.performance_id, json.dumps(body.data), user["id"]))
    return {"id": cur.lastrowid}


@app.put("/api/formations/{fid}")
def save_formation(fid: int, body: FormationIn, user: dict = Depends(arranger)):
    with db() as conn:
        conn.execute("UPDATE formations SET title=?, event_id=?, performance_id=?, data=?, updated_by=?, updated_at=CURRENT_TIMESTAMP "
                     "WHERE id=?", (body.title, body.event_id, body.performance_id, json.dumps(body.data), user["id"], fid))
    return {"ok": True}


@app.delete("/api/formations/{fid}")
def delete_formation(fid: int, user: dict = Depends(arranger)):
    with db() as conn:
        conn.execute("DELETE FROM formations WHERE id = ?", (fid,))
    return {"ok": True}


@app.get("/api/formation-template")
def formation_template(n: int, shape: str, user: dict = Depends(current_user)):
    try:
        return {"points": fm.generate(n, shape)}
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/formation-shapes")
def formation_shapes():
    return fm.SHAPES


# ---------------- history ----------------
class HistoryIn(BaseModel):
    year: str
    title: str
    body: str
    image_url: str | None = None
    sort: int = 0


@app.get("/api/history")
def get_history():
    return club.history_entries()


@app.post("/api/history")
def add_history(body: HistoryIn, user: dict = Depends(gov_user)):
    with db() as conn:
        cur = conn.execute("INSERT INTO history (year, title, body, image_url, sort) VALUES (?,?,?,?,?)",
                           (body.year, body.title, body.body, body.image_url, body.sort))
    rag.invalidate()
    return {"id": cur.lastrowid}


@app.put("/api/history/{hid}")
def edit_history(hid: int, body: HistoryIn, user: dict = Depends(gov_user)):
    with db() as conn:
        conn.execute("UPDATE history SET year=?, title=?, body=?, image_url=?, sort=? WHERE id=?",
                     (body.year, body.title, body.body, body.image_url, body.sort, hid))
    rag.invalidate()
    return {"ok": True}


@app.delete("/api/history/{hid}")
def delete_history(hid: int, user: dict = Depends(gov_user)):
    with db() as conn:
        conn.execute("DELETE FROM history WHERE id = ?", (hid,))
    rag.invalidate()
    return {"ok": True}


# ---------------- style & music (government) ----------------
class StyleIn(BaseModel):
    title: str
    style: str
    genre: str | None = None
    description: str | None = None
    event_id: int | None = None
    tracks: list[dict] = []


@app.get("/api/styles")
def list_styles(user: dict = Depends(gov_user)):
    return club.style_briefs()


@app.post("/api/styles")
def add_style(body: StyleIn, user: dict = Depends(gov_user)):
    with db() as conn:
        cur = conn.execute("INSERT INTO styles (event_id, title, style, genre, description, tracks, created_by) "
                           "VALUES (?,?,?,?,?,?,?)", (body.event_id, body.title, body.style, body.genre,
                                                      body.description, json.dumps(body.tracks), user["id"]))
    rag.invalidate()
    return {"id": cur.lastrowid}


@app.delete("/api/styles/{sid}")
def delete_style(sid: int, user: dict = Depends(gov_user)):
    with db() as conn:
        conn.execute("DELETE FROM styles WHERE id = ?", (sid,))
    rag.invalidate()
    return {"ok": True}


@app.get("/api/spotify")
def spotify_search(genre: str, user: dict = Depends(gov_user)):
    try:
        return spotify.search_genre(genre, limit=10)
    except Exception as e:
        raise HTTPException(502, f"Spotify error: {e}")


# ---------------- member photos ----------------
class ImageIn(BaseModel):
    image: str  # data URL / base64


@app.post("/api/members/{mid}/photo")
def upload_photo(mid: int, body: ImageIn, user: dict = Depends(current_user)):
    if mid != user["id"] and not user["is_gov"]:
        raise HTTPException(403, "You can only change your own photo")
    try:
        url = media.save_avatar(body.image)
    except ValueError as e:
        raise HTTPException(400, str(e))
    with db() as conn:
        old = conn.execute("SELECT photo FROM users WHERE id = ?", (mid,)).fetchone()
        conn.execute("UPDATE users SET photo = ? WHERE id = ?", (url, mid))
    media.delete(old["photo"] if old else None)
    return {"photo": url}


@app.delete("/api/members/{mid}/photo")
def delete_photo(mid: int, user: dict = Depends(current_user)):
    if mid != user["id"] and not user["is_gov"]:
        raise HTTPException(403, "You can only change your own photo")
    with db() as conn:
        old = conn.execute("SELECT photo FROM users WHERE id = ?", (mid,)).fetchone()
        conn.execute("UPDATE users SET photo = NULL WHERE id = ?", (mid,))
    media.delete(old["photo"] if old else None)
    return {"ok": True}


# ---------------- tasks: TikTok choreos from the coordinator ----------------
class TaskIn(BaseModel):
    title: str
    tiktok_url: str | None = None
    tiktok_meta: dict = {}
    notes: str | None = None
    deadline: str | None = None
    for_all: bool = False
    assignees: list[int] = []


@app.get("/api/tiktok")
def tiktok_lookup(url: str, user: dict = Depends(current_user)):
    try:
        return tiktok.lookup(url)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(502, f"TikTok didn't answer: {e}")


@app.get("/api/tasks")
def list_tasks(user: dict = Depends(current_user)):
    if user["is_gov"]:
        return club.tasks_for(None)
    return club.tasks_for(user["id"])


@app.get("/api/tasks/mine")
def my_tasks(user: dict = Depends(current_user)):
    return club.tasks_for(user["id"])


def _assign(conn, tid: int, body: TaskIn):
    ids = [m["id"] for m in club.members()] if body.for_all else body.assignees
    if not ids:
        raise HTTPException(400, "Choose who gets this task (or 'everyone')")
    keep = {r["user_id"]: r for r in rows(conn.execute(
        "SELECT user_id, done, done_at, seen FROM task_assignees WHERE task_id = ?", (tid,)))}
    conn.execute("DELETE FROM task_assignees WHERE task_id = ?", (tid,))
    for uid in dict.fromkeys(ids):
        k = keep.get(uid, {"done": 0, "done_at": None, "seen": 0})
        conn.execute("INSERT INTO task_assignees (task_id, user_id, done, done_at, seen) VALUES (?,?,?,?,?)",
                     (tid, uid, k["done"], k["done_at"], k["seen"]))


@app.post("/api/tasks")
def add_task(body: TaskIn, user: dict = Depends(task_giver)):
    with db() as conn:
        cur = conn.execute("INSERT INTO tasks (title, tiktok_url, tiktok_meta, notes, deadline, for_all, created_by) "
                           "VALUES (?,?,?,?,?,?,?)", (body.title, body.tiktok_url, json.dumps(body.tiktok_meta),
                                                      body.notes, body.deadline, int(body.for_all), user["id"]))
        _assign(conn, cur.lastrowid, body)
    return {"id": cur.lastrowid}


@app.put("/api/tasks/{tid}")
def edit_task(tid: int, body: TaskIn, user: dict = Depends(task_giver)):
    with db() as conn:
        conn.execute("UPDATE tasks SET title=?, tiktok_url=?, tiktok_meta=?, notes=?, deadline=?, for_all=? WHERE id=?",
                     (body.title, body.tiktok_url, json.dumps(body.tiktok_meta), body.notes, body.deadline,
                      int(body.for_all), tid))
        _assign(conn, tid, body)
    return {"ok": True}


@app.delete("/api/tasks/{tid}")
def delete_task(tid: int, user: dict = Depends(task_giver)):
    with db() as conn:
        conn.execute("DELETE FROM tasks WHERE id = ?", (tid,))
    return {"ok": True}


class DoneIn(BaseModel):
    done: bool


@app.post("/api/tasks/{tid}/done")
def mark_done(tid: int, body: DoneIn, user: dict = Depends(current_user)):
    with db() as conn:
        cur = conn.execute("UPDATE task_assignees SET done=?, done_at=CASE WHEN ? THEN CURRENT_TIMESTAMP END, seen=1 "
                           "WHERE task_id=? AND user_id=?", (int(body.done), int(body.done), tid, user["id"]))
        if cur.rowcount == 0:
            raise HTTPException(404, "This task isn't assigned to you")
    return {"ok": True}


@app.post("/api/tasks/seen")
def mark_seen(user: dict = Depends(current_user)):
    with db() as conn:
        conn.execute("UPDATE task_assignees SET seen = 1 WHERE user_id = ?", (user["id"],))
    return {"ok": True}


# ---------------- gallery ----------------
class GalleryIn(BaseModel):
    album: str = "Us"
    caption: str | None = None
    images: list[str]


@app.get("/api/gallery")
def gallery(user: dict = Depends(current_user)):
    with db() as conn:
        return rows(conn.execute("""SELECT g.*, u.full_name AS uploaded_by_name FROM gallery g
            LEFT JOIN users u ON u.id = g.uploaded_by ORDER BY g.created_at DESC, g.id DESC"""))


@app.post("/api/gallery")
def add_gallery(body: GalleryIn, user: dict = Depends(current_user)):
    if not body.images or len(body.images) > 30:
        raise HTTPException(400, "Upload 1-30 photos at a time")
    saved = []
    with db() as conn:
        for img in body.images:
            try:
                f = media.save_gallery(img)
            except ValueError as e:
                raise HTTPException(400, str(e))
            cur = conn.execute("INSERT INTO gallery (album, caption, file, thumb, width, height, uploaded_by) "
                               "VALUES (?,?,?,?,?,?,?)", ((body.album or "Us").strip()[:60], body.caption,
                                                          f["file"], f["thumb"], f["width"], f["height"], user["id"]))
            saved.append(cur.lastrowid)
    return {"ids": saved}


@app.delete("/api/gallery/{gid}")
def delete_gallery(gid: int, user: dict = Depends(current_user)):
    with db() as conn:
        r = conn.execute("SELECT * FROM gallery WHERE id = ?", (gid,)).fetchone()
        if not r:
            raise HTTPException(404, "Not found")
        if r["uploaded_by"] != user["id"] and not user["is_gov"]:
            raise HTTPException(403, "Only the person who uploaded it or the government can delete it")
        conn.execute("DELETE FROM gallery WHERE id = ?", (gid,))
    media.delete(r["file"])
    media.delete(r["thumb"])
    return {"ok": True}


# ---------------- our music files ----------------
MAX_AUDIO_MB = int(os.getenv("MAX_AUDIO_MB", "60"))
MAX_VIDEO_MB = int(os.getenv("MAX_VIDEO_MB", "1024"))
MAX_FORMATION_FILE_MB = int(os.getenv("MAX_FORMATION_FILE_MB", "100"))


def _can_delete(row, user) -> bool:
    return bool(user["is_gov"])  # songs and videos belong to the Performances page: government only


@app.get("/api/music")
def list_music(user: dict = Depends(current_user)):
    with db() as conn:
        return rows(conn.execute("""SELECT m.*, u.full_name AS uploaded_by_name, p.name AS performance FROM music_files m
            LEFT JOIN users u ON u.id = m.uploaded_by LEFT JOIN performances p ON p.id = m.performance_id
            ORDER BY m.created_at DESC, m.id DESC"""))


@app.post("/api/music")
async def upload_music(title: str = Form(...), artist: str = Form(""), performance_id: str = Form(""),
                       file: UploadFile = File(...), user: dict = Depends(gov_user)):
    try:
        url, size = await media.save_upload(file, "music", media.AUDIO_EXT, MAX_AUDIO_MB)
    except ValueError as e:
        raise HTTPException(400, str(e))
    with db() as conn:
        cur = conn.execute("INSERT INTO music_files (title, artist, performance_id, file, size, uploaded_by) VALUES (?,?,?,?,?,?)",
                           (title.strip()[:120], artist.strip()[:120] or None, int(performance_id) if performance_id else None,
                            url, size, user["id"]))
    return {"id": cur.lastrowid, "file": url}


@app.delete("/api/music/{mid}")
def delete_music(mid: int, user: dict = Depends(current_user)):
    with db() as conn:
        r = conn.execute("SELECT * FROM music_files WHERE id = ?", (mid,)).fetchone()
        if not r:
            raise HTTPException(404, "Not found")
        if not _can_delete(r, user):
            raise HTTPException(403, "Only the government can delete this")
        conn.execute("DELETE FROM music_files WHERE id = ?", (mid,))
    media.delete(r["file"])
    return {"ok": True}


# ---------------- performance videos ----------------
@app.get("/api/videos")
def list_videos(user: dict = Depends(current_user)):
    with db() as conn:
        return rows(conn.execute("""SELECT v.*, u.full_name AS uploaded_by_name, p.name AS performance FROM videos v
            LEFT JOIN users u ON u.id = v.uploaded_by LEFT JOIN performances p ON p.id = v.performance_id
            ORDER BY v.created_at DESC, v.id DESC"""))


@app.post("/api/videos")
async def upload_video(title: str = Form(...), description: str = Form(""), performance_id: str = Form(""),
                       poster: str = Form(""), file: UploadFile = File(...), user: dict = Depends(gov_user)):
    try:
        url, size = await media.save_upload(file, "videos", media.VIDEO_EXT, MAX_VIDEO_MB)
    except ValueError as e:
        raise HTTPException(400, str(e))
    poster_url = None
    if poster:
        try:
            poster_url = media.save_poster(poster)
        except ValueError:
            poster_url = None
    with db() as conn:
        cur = conn.execute("INSERT INTO videos (title, description, performance_id, file, poster, size, uploaded_by) "
                           "VALUES (?,?,?,?,?,?,?)", (title.strip()[:120], description.strip() or None,
                                                      int(performance_id) if performance_id else None, url, poster_url, size, user["id"]))
    return {"id": cur.lastrowid, "file": url}


class VideoLinkIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    url: str = Field(max_length=300)
    description: str | None = None
    performance_id: int | None = None


_YT_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def youtube_id(url: str) -> str | None:
    """Video id from a YouTube link (watch, youtu.be, shorts, embed, live), or None."""
    try:
        u = urlparse(url.strip())
    except ValueError:
        return None
    host = (u.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    vid = None
    if host == "youtu.be":
        vid = u.path.lstrip("/").split("/")[0]
    elif host in ("youtube.com", "music.youtube.com", "youtube-nocookie.com"):
        if u.path == "/watch":
            vid = (parse_qs(u.query).get("v") or [""])[0]
        else:
            parts = [p for p in u.path.split("/") if p]
            if len(parts) >= 2 and parts[0] in ("shorts", "embed", "live", "v"):
                vid = parts[1]
    return vid if vid and _YT_ID.match(vid) else None


@app.post("/api/videos/link")
def add_video_link(body: VideoLinkIn, user: dict = Depends(gov_user)):
    vid = youtube_id(body.url)
    if not vid:
        raise HTTPException(400, "That is not a YouTube link. Paste a youtube.com or youtu.be address.")
    with db() as conn:
        cur = conn.execute("INSERT INTO videos (title, description, performance_id, file, poster, size, uploaded_by, source) "
                           "VALUES (?,?,?,?,?,?,?,'youtube')",
                           (body.title.strip(), (body.description or "").strip() or None, body.performance_id,
                            f"https://www.youtube.com/watch?v={vid}", f"https://img.youtube.com/vi/{vid}/hqdefault.jpg",
                            0, user["id"]))
    return {"id": cur.lastrowid, "youtube_id": vid}


@app.delete("/api/videos/{vid}")
def delete_video(vid: int, user: dict = Depends(current_user)):
    with db() as conn:
        r = conn.execute("SELECT * FROM videos WHERE id = ?", (vid,)).fetchone()
        if not r:
            raise HTTPException(404, "Not found")
        if not _can_delete(r, user):
            raise HTTPException(403, "Only the government can delete this")
        conn.execute("DELETE FROM videos WHERE id = ?", (vid,))
    media.delete(r["file"])
    media.delete(r["poster"])
    return {"ok": True}


# ---------------- performances (name -> video, song, formation) ----------------
class PerformanceIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    notes: str | None = None


@app.get("/api/performances")
def list_performances(user: dict = Depends(current_user)):
    with db() as conn:
        perfs = rows(conn.execute("SELECT * FROM performances ORDER BY created_at DESC, id DESC"))
        vids = rows(conn.execute("""SELECT v.*, u.full_name AS uploaded_by_name FROM videos v
            LEFT JOIN users u ON u.id = v.uploaded_by ORDER BY v.created_at DESC, v.id DESC"""))
        songs = rows(conn.execute("""SELECT m.*, u.full_name AS uploaded_by_name FROM music_files m
            LEFT JOIN users u ON u.id = m.uploaded_by ORDER BY m.created_at DESC, m.id DESC"""))
        forms = rows(conn.execute("SELECT id, title, performance_id, data FROM formations ORDER BY updated_at DESC"))
        ffiles = rows(conn.execute("SELECT * FROM formation_files ORDER BY created_at DESC, id DESC"))
    for f in forms:
        d = jload(f.pop("data"), {})
        f["dancers"], f["scenes"] = len(d.get("dancers", [])), len(d.get("scenes", []))

    def group(pid):
        return {"videos": [v for v in vids if v["performance_id"] == pid],
                "music": [m for m in songs if m["performance_id"] == pid],
                "formations": [f for f in forms if f["performance_id"] == pid],
                "formation_files": [f for f in ffiles if f["performance_id"] == pid]}
    out = [{**p, **group(p["id"])} for p in perfs]
    loose = group(None)
    return {"performances": out, "unsorted": loose if any(loose.values()) else None}


@app.post("/api/performances")
def add_performance(body: PerformanceIn, user: dict = Depends(gov_user)):
    with db() as conn:
        cur = conn.execute("INSERT INTO performances (name, notes, created_by) VALUES (?,?,?)",
                           (body.name.strip(), (body.notes or "").strip() or None, user["id"]))
    return {"id": cur.lastrowid}


@app.put("/api/performances/{pid}")
def edit_performance(pid: int, body: PerformanceIn, user: dict = Depends(gov_user)):
    with db() as conn:
        conn.execute("UPDATE performances SET name=?, notes=? WHERE id=?",
                     (body.name.strip(), (body.notes or "").strip() or None, pid))
    return {"ok": True}


@app.delete("/api/performances/{pid}")
def delete_performance(pid: int, user: dict = Depends(gov_user)):
    # the video, song and formation stay in the club's files, they just lose the group
    with db() as conn:
        conn.execute("DELETE FROM performances WHERE id = ?", (pid,))
    return {"ok": True}


@app.post("/api/formation-files")
async def upload_formation_file(title: str = Form(...), performance_id: str = Form(""), file: UploadFile = File(...),
                                user: dict = Depends(arranger)):
    try:
        url, size = await media.save_upload(file, "formations", media.FORMATION_EXT, MAX_FORMATION_FILE_MB)
    except ValueError as e:
        raise HTTPException(400, str(e))
    with db() as conn:
        cur = conn.execute("INSERT INTO formation_files (title, performance_id, file, size, uploaded_by) VALUES (?,?,?,?,?)",
                           (title.strip()[:120] or "Formation", int(performance_id) if performance_id else None, url, size, user["id"]))
    return {"id": cur.lastrowid, "file": url}


@app.delete("/api/formation-files/{fid}")
def delete_formation_file(fid: int, user: dict = Depends(arranger)):
    with db() as conn:
        r = conn.execute("SELECT * FROM formation_files WHERE id = ?", (fid,)).fetchone()
        if not r:
            raise HTTPException(404, "Not found")
        conn.execute("DELETE FROM formation_files WHERE id = ?", (fid,))
    media.delete(r["file"])
    return {"ok": True}


@app.put("/api/music/{mid}/performance")
def move_music(mid: int, body: dict, user: dict = Depends(gov_user)):
    with db() as conn:
        conn.execute("UPDATE music_files SET performance_id=? WHERE id=?", (body.get("performance_id") or None, mid))
    return {"ok": True}


@app.put("/api/videos/{vid}/performance")
def move_video(vid: int, body: dict, user: dict = Depends(gov_user)):
    with db() as conn:
        conn.execute("UPDATE videos SET performance_id=? WHERE id=?", (body.get("performance_id") or None, vid))
    return {"ok": True}


# ---------------- dashboard ----------------
@app.get("/api/dashboard")
def dashboard(user: dict = Depends(current_user)):
    s, e = club.week_bounds()
    t = club.today().isoformat()
    upcoming_reh = club.rehearsals(t, (club.today().replace(year=club.today().year + 1)).isoformat())
    return {
        "next_events": club.upcoming_events(limit=3),
        "rehearsal_week": club.rehearsals(s.isoformat(), e.isoformat()),
        "week": [s.isoformat(), e.isoformat()],
        "next_rehearsal": upcoming_reh[0] if upcoming_reh else None,
        "members": len(club.members()),
        "my_tasks": [t for t in club.tasks_for(user["id"]) if not t["my_done"]][:5],
    }


# ---------------- chat (agent) ----------------
class ChatIn(BaseModel):
    messages: list[dict]
    lang: str = "en"  # the language the site is shown in: en, ru or kk


@app.post("/api/chat")
def chat(body: ChatIn, user: dict = Depends(current_user)):
    if not body.messages or body.messages[-1].get("role") != "user":
        raise HTTPException(400, "Last message must be from the user")
    try:
        from agent.graph import run
        msgs = list(body.messages)
        site_lang = {"ru": "Russian", "kk": "Kazakh"}.get(body.lang, "English")
        msgs[-1] = {**msgs[-1], "content": f"(asked by {user['full_name']}, role {user['role_label']}; the site is shown "
                                            f"in {site_lang}, so answer in {site_lang} unless they write in another "
                                            f"language) {msgs[-1]['content']}"}
        return run(msgs, mode=os.getenv("AGENT_MODE", "full"))
    except RuntimeError as e:
        return {"answer": f"Our brain isn't plugged in yet: {e}", "trace": [], "attachments": [], "error": str(e)}
    except Exception as e:
        return {"answer": "Something broke on our side, try again in a moment.", "trace": [], "attachments": [],
                "error": f"{type(e).__name__}: {e}"}


@app.get("/api/status")
def status():
    return {"llm": bool(os.getenv("LLM_API_KEY")), "spotify": spotify.configured(),
            "embeddings": rag.embeddings_available(), "database": "turso" if USE_TURSO else "sqlite",
            "files": "vercel-blob" if media.USE_BLOB else "local", "upload_limit_mb": media.UPLOAD_LIMIT_MB}


# ---------------- frontend ----------------
if not media.USE_BLOB:  # on the live site files are in Vercel Blob and have their own https addresses
    try:
        UPLOADS.mkdir(parents=True, exist_ok=True)
    except OSError as e:  # read-only disk (Vercel without a Blob store): the site still starts
        print("uploads folder unavailable:", e)


@app.middleware("http")
async def revalidate_site_files(request, call_next):
    """Browsers must re-check the site's own scripts and styles on every load, so an update shows up
    without Ctrl+F5 (cheap: unchanged files answer 304). Uploaded media is left to cache normally."""
    resp = await call_next(request)
    if request.url.path.startswith(("/js/", "/css/", "/assets/")) or request.url.path == "/":
        resp.headers["Cache-Control"] = "no-cache"
    return resp


if UPLOADS.is_dir():
    app.mount("/uploads", StaticFiles(directory=UPLOADS), name="uploads")
app.mount("/assets", StaticFiles(directory=FRONTEND / "assets"), name="assets")
app.mount("/css", StaticFiles(directory=FRONTEND / "css"), name="css")
app.mount("/js", StaticFiles(directory=FRONTEND / "js"), name="js")


@app.get("/")
def index():
    return FileResponse(FRONTEND / "index.html")
