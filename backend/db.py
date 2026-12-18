"""SQLite storage for the Baker's Dozen club site."""
import hashlib
import json
import os
import secrets
import sqlite3
from contextlib import contextmanager
from pathlib import Path

DB_PATH = Path(os.getenv("DB_PATH", Path(__file__).parent / "data" / "club.db"))
UPLOADS = DB_PATH.parent / "uploads"
# On the live site (Vercel) the data lives in Turso, a hosted SQLite database, because Vercel's disk is
# wiped all the time. Locally nothing changes: without TURSO_DATABASE_URL the SQLite file above is used.
TURSO_URL = os.getenv("TURSO_DATABASE_URL", "").strip()
USE_TURSO = bool(TURSO_URL)

GOV_ROLES = {"head", "vice_head", "coordinator"}
ROLE_LABELS = {
    "head": "Head",
    "vice_head": "Vice Head",
    "coordinator": "Coordinator",
    "member": "Member",
}
ARRANGERS = {"head", "vice_head"}      # vice head does the arrangements (formations)
SCHEDULERS = {"head", "vice_head"}     # vice head puts the rehearsal schedule up
HEADS = {"head"}                       # head adds members and events
TASK_GIVERS = {"head", "coordinator"}  # coordinator finds TikToks and gives them out as tasks

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    color TEXT NOT NULL DEFAULT '#e63946',
    photo TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS rehearsals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT,
    location TEXT,
    note TEXT
);
CREATE TABLE IF NOT EXISTS attendance (
    rehearsal_id INTEGER NOT NULL REFERENCES rehearsals(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('present','late','absent','excused')),
    PRIMARY KEY (rehearsal_id, user_id)
);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    performance TEXT NOT NULL,
    event_name TEXT,
    location TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    notes TEXT,
    performers TEXT DEFAULT '[]',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS formations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    data TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id),
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS performances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    notes TEXT,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS formation_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    performance_id INTEGER REFERENCES performances(id) ON DELETE SET NULL,
    file TEXT NOT NULL,
    size INTEGER,
    uploaded_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS styles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    style TEXT NOT NULL,
    genre TEXT,
    description TEXT,
    tracks TEXT DEFAULT '[]',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    tiktok_url TEXT,
    tiktok_meta TEXT DEFAULT '{}',
    notes TEXT,
    deadline TEXT,
    for_all INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS task_assignees (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    seen INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (task_id, user_id)
);
CREATE TABLE IF NOT EXISTS gallery (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    album TEXT NOT NULL DEFAULT 'Us',
    caption TEXT,
    file TEXT NOT NULL,
    thumb TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    uploaded_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS music_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    artist TEXT,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    file TEXT NOT NULL,
    size INTEGER,
    uploaded_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    file TEXT NOT NULL,
    poster TEXT,
    size INTEGER,
    uploaded_by INTEGER REFERENCES users(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    image_url TEXT,
    sort INTEGER DEFAULT 0
);
"""


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 200_000)
    return f"{salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    salt, _ = stored.split("$", 1)
    return secrets.compare_digest(hash_password(password, salt), stored)


def connect() -> sqlite3.Connection:
    if USE_TURSO:
        import turso
        conn = turso.connect(TURSO_URL, os.getenv("TURSO_AUTH_TOKEN", ""))
        conn.queue("PRAGMA foreign_keys = ON")
        return conn
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def db():
    conn = connect()
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def rows(cur) -> list[dict]:
    return [dict(r) for r in cur.fetchall()]


def init_db() -> None:
    with db() as conn:
        conn.executescript(SCHEMA)
        # migrations for databases created by older versions
        cols = {r[1] for r in conn.execute("PRAGMA table_info(users)")}
        if "photo" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN photo TEXT")
        # videos can be a YouTube link instead of an uploaded file
        if "source" not in {r[1] for r in conn.execute("PRAGMA table_info(videos)")}:
            conn.execute("ALTER TABLE videos ADD COLUMN source TEXT NOT NULL DEFAULT 'file'")
        # performances group a video, a song and a formation under one name
        for table in ("music_files", "videos", "formations"):
            tcols = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
            if "performance_id" not in tcols:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN performance_id INTEGER REFERENCES performances(id) ON DELETE SET NULL")
                # items that were tied to a gig become part of a performance with the gig's name
                for (eid, name) in conn.execute(
                        f"SELECT DISTINCT e.id, e.performance FROM {table} t JOIN events e ON e.id = t.event_id").fetchall():
                    pid = conn.execute("SELECT id FROM performances WHERE name = ?", (name,)).fetchone()
                    pid = pid[0] if pid else conn.execute("INSERT INTO performances (name) VALUES (?)", (name,)).lastrowid
                    conn.execute(f"UPDATE {table} SET performance_id = ? WHERE event_id = ?", (pid, eid))
        if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
            seed(conn)


def seed(conn: sqlite3.Connection) -> None:
    """Starter accounts and placeholder content. Change passwords after first login."""
    people = [
        ("head", "head123", "Club Head", "head", "#e63946"),
        ("vicehead", "vice123", "Vice Head", "vice_head", "#ffd60a"),
        ("coordinator", "coord123", "Coordinator", "coordinator", "#f77f00"),
        ("member", "member123", "Demo Member", "member", "#4cc9f0"),
    ]
    for u, p, name, role, color in people:
        conn.execute(
            "INSERT INTO users (username, password_hash, full_name, role, color) VALUES (?,?,?,?,?)",
            (u, hash_password(p), name, role, color),
        )
    history = [
        ("13", "Why 'Baker's Dozen'", "A baker's dozen is thirteen, one more than a regular dozen. "
         "That extra one is the whole idea of the club: always giving a little more than expected. "
         "The 13 on our logo comes from here.", 0),
        ("Year one", "How it started", "Write the story of how the club was founded at SDU: who started it, "
         "where the first rehearsals happened and what the first crew looked like. "
         "(Government can edit this entry.)", 1),
        ("First stage", "Our first performance", "Describe the first time Baker's Dozen performed: "
         "the event, the song, the nerves. (Edit me.)", 2),
        ("Now", "Baker's Dozen today", "Describe the club today: how many members, which styles you dance, "
         "where you perform as guests. (Edit me.)", 3),
    ]
    conn.executemany("INSERT INTO history (year, title, body, sort) VALUES (?,?,?,?)", history)


def jload(value, default):
    try:
        return json.loads(value) if value else default
    except (TypeError, json.JSONDecodeError):
        return default
