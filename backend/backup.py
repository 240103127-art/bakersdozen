"""Backups of the club data (database + uploaded photos, music and videos).

  python backup.py            full backup: data/backups/club-full-<time>.zip (database + uploads)
  python backup.py --restore data/backups/club-full-<time>.zip   put a backup back (stop the server first)

The server also saves a small copy of the database itself every time it starts (last 10 kept).
Everything lives under data/, which git ignores: it holds password hashes and personal data.
"""
import sqlite3
import sys
import zipfile
from datetime import datetime
from pathlib import Path

from db import DB_PATH, UPLOADS

BACKUPS = DB_PATH.parent / "backups"


def _stamp() -> str:
    return datetime.now().strftime("%Y%m%d-%H%M%S")


def backup_db(keep: int = 10) -> Path | None:
    """Consistent copy of the database (safe while the server is running)."""
    if not DB_PATH.exists():
        return None
    BACKUPS.mkdir(parents=True, exist_ok=True)
    dest = BACKUPS / f"club-db-{_stamp()}.db"
    src, dst = sqlite3.connect(DB_PATH), sqlite3.connect(dest)
    try:
        src.backup(dst)
    finally:
        dst.close(); src.close()
    for old in sorted(BACKUPS.glob("club-db-*.db"))[:-keep]:
        old.unlink(missing_ok=True)
    return dest


def backup_full() -> Path:
    db_copy = backup_db() or sys.exit("No database to back up yet.")
    out = BACKUPS / f"club-full-{_stamp()}.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:  # photos/music/videos are already compressed
        z.write(db_copy, "club.db")
        if UPLOADS.exists():
            for f in UPLOADS.rglob("*"):
                if f.is_file():
                    z.write(f, Path("uploads") / f.relative_to(UPLOADS))
    return out


def restore(zip_path: str) -> None:
    safety = backup_db()
    with zipfile.ZipFile(zip_path) as z:
        for name in z.namelist():
            if name != "club.db" and not name.startswith("uploads/"):
                sys.exit(f"Unexpected file in backup: {name}")
        z.extractall(DB_PATH.parent)
    (DB_PATH.parent / "club.db").replace(DB_PATH) if DB_PATH.name != "club.db" else None
    print(f"Restored {zip_path}. The database before the restore was saved as {safety}.")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--restore":
        restore(sys.argv[2])
    else:
        print("Saved", backup_full())
