"""Club data queries shared by the API and the agent tools."""
import os
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from db import db, rows, jload

TZ = ZoneInfo(os.getenv("CLUB_TZ", "Asia/Almaty"))


def today() -> date:
    """CLUB_TODAY=YYYY-MM-DD freezes the date (used by the evaluation for reproducible runs)."""
    fixed = os.getenv("CLUB_TODAY")
    return date.fromisoformat(fixed) if fixed else datetime.now(TZ).date()


def week_bounds(day: date | None = None) -> tuple[date, date]:
    day = day or today()
    start = day - timedelta(days=day.weekday())
    return start, start + timedelta(days=6)


# ---------- hall ----------
def hall_bookings(start: str, end: str) -> list[dict]:
    with db() as conn:
        return rows(conn.execute(
            "SELECT * FROM hall_bookings WHERE date BETWEEN ? AND ? ORDER BY date, start_time",
            (start, end)))


# ---------- events ----------
def upcoming_events(limit: int = 10, include_past: bool = False) -> list[dict]:
    now = today().isoformat() if os.getenv("CLUB_TODAY") else datetime.now(TZ).strftime("%Y-%m-%dT%H:%M")
    with db() as conn:
        if include_past:
            out = rows(conn.execute("SELECT * FROM events ORDER BY starts_at DESC LIMIT ?", (limit,)))
        else:
            out = rows(conn.execute(
                "SELECT * FROM events WHERE starts_at >= ? ORDER BY starts_at LIMIT ?", (now, limit)))
        names = {r["id"]: r["full_name"] for r in rows(conn.execute("SELECT id, full_name FROM users"))}
    for e in out:
        ids = jload(e["performers"], [])
        e["performers"] = ids
        e["performer_names"] = [names.get(i, f"#{i}") for i in ids]
    return out


# ---------- members / attendance ----------
def members(active_only: bool = True) -> list[dict]:
    with db() as conn:
        q = "SELECT id, username, full_name, role, color, photo, active FROM users"
        if active_only:
            q += " WHERE active = 1"
        return rows(conn.execute(q + " ORDER BY full_name"))


def attendance_stats() -> list[dict]:
    with db() as conn:
        stats = rows(conn.execute("""
            SELECT u.id, u.full_name, u.color,
              SUM(CASE WHEN a.status='present' THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN a.status='late' THEN 1 ELSE 0 END) AS late,
              SUM(CASE WHEN a.status='absent' THEN 1 ELSE 0 END) AS absent,
              SUM(CASE WHEN a.status='excused' THEN 1 ELSE 0 END) AS excused
            FROM users u LEFT JOIN attendance a ON a.user_id = u.id
            WHERE u.active = 1 GROUP BY u.id ORDER BY u.full_name"""))
    for s in stats:
        for k in ("present", "late", "absent", "excused"):
            s[k] = s[k] or 0
        s["marked"] = s["present"] + s["late"] + s["absent"] + s["excused"]
        counted = s["present"] + s["late"] + s["absent"]  # excused absences don't lower the rate
        s["rate"] = round(100 * (s["present"] + s["late"]) / counted, 1) if counted else None
    return stats


def rehearsals(start: str | None = None, end: str | None = None) -> list[dict]:
    with db() as conn:
        if start and end:
            return rows(conn.execute(
                "SELECT * FROM rehearsals WHERE date BETWEEN ? AND ? ORDER BY date, start_time", (start, end)))
        return rows(conn.execute("SELECT * FROM rehearsals ORDER BY date DESC, start_time DESC"))


def history_entries() -> list[dict]:
    with db() as conn:
        return rows(conn.execute("SELECT * FROM history ORDER BY sort, id"))


def style_briefs() -> list[dict]:
    with db() as conn:
        out = rows(conn.execute("""
            SELECT s.*, e.performance AS event_performance FROM styles s
            LEFT JOIN events e ON e.id = s.event_id ORDER BY s.created_at DESC"""))
    for s in out:
        s["tracks"] = jload(s["tracks"], [])
    return out


# ---------- tasks (TikTok choreos given out by the coordinator) ----------
def tasks_for(user_id: int | None = None) -> list[dict]:
    """All tasks with assignees (user_id=None) or only the tasks of one member."""
    with db() as conn:
        if user_id is None:
            ts = rows(conn.execute("SELECT * FROM tasks ORDER BY (deadline IS NULL), deadline, id DESC"))
        else:
            ts = rows(conn.execute("""SELECT t.*, a.done AS my_done, a.seen AS my_seen FROM tasks t
                JOIN task_assignees a ON a.task_id = t.id AND a.user_id = ?
                ORDER BY a.done, (t.deadline IS NULL), t.deadline""", (user_id,)))
        ass = rows(conn.execute("""SELECT a.task_id, a.user_id, a.done, a.done_at, u.full_name, u.color, u.photo
            FROM task_assignees a JOIN users u ON u.id = a.user_id"""))
        creators = {r["id"]: r["full_name"] for r in rows(conn.execute("SELECT id, full_name FROM users"))}
    by_task: dict[int, list] = {}
    for a in ass:
        by_task.setdefault(a["task_id"], []).append(a)
    for t in ts:
        t["tiktok_meta"] = jload(t["tiktok_meta"], {})
        t["assignees"] = by_task.get(t["id"], [])
        t["created_by_name"] = creators.get(t["created_by"])
    return ts
