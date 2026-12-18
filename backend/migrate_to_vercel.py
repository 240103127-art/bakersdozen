"""One-time move of the club's existing data to the live site (Turso database + Vercel Blob files).

Run it once on the computer that has the real data (backend/data/club.db and backend/data/uploads/),
after creating the Turso database and the Vercel Blob store, and before the club starts using the
live site:

    cd backend
    python migrate_to_vercel.py            # shows what it would do, changes nothing
    python migrate_to_vercel.py --go       # copies everything

It reads three keys from backend/.env.vercel (a file git ignores) or from the environment:
    TURSO_DATABASE_URL=libsql://....turso.io
    TURSO_AUTH_TOKEN=...
    BLOB_READ_WRITE_TOKEN=vercel_blob_rw_...

What it does: uploads every file in data/uploads/ to Vercel Blob, copies every table of club.db into
the Turso database with the same ids, and points the copied rows at the new file addresses. The local
data is only read, never changed. It refuses to run into a Turso database that already has members
(so it can't overwrite the live site), unless you add --overwrite.
"""
from __future__ import annotations

import argparse
import mimetypes
import os
import re
import sqlite3
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_env(path: Path) -> None:
    if path.exists():
        for line in path.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--go", action="store_true", help="really copy (without it: only show the plan)")
    ap.add_argument("--overwrite", action="store_true", help="replace the data already in Turso")
    ap.add_argument("--db", default=str(HERE / "data" / "club.db"), help="local database (default data/club.db)")
    ap.add_argument("--skip-files", action="store_true", help="copy the database only, not the uploads")
    args = ap.parse_args()

    load_env(HERE / ".env.vercel")
    url, token = os.getenv("TURSO_DATABASE_URL", ""), os.getenv("TURSO_AUTH_TOKEN", "")
    if not url:
        sys.exit("TURSO_DATABASE_URL is missing (put it in backend/.env.vercel).")
    if not args.skip_files and not (os.getenv("BLOB_READ_WRITE_TOKEN") or os.getenv("VERCEL_BLOB_READ_WRITE_TOKEN")):
        sys.exit("BLOB_READ_WRITE_TOKEN is missing (put it in backend/.env.vercel), or add --skip-files.")

    db_path = Path(args.db)
    if not db_path.exists():
        sys.exit(f"No local database at {db_path}.")
    uploads = db_path.parent / "uploads"

    import turso  # this folder's Turso client

    local = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)  # read-only: the local data is never changed
    remote = turso.connect(url, token)

    tables = [(n, sql) for n, sql in local.execute(
        "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")]
    indexes = [sql for (sql,) in local.execute(
        "SELECT sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL")]
    counts = {n: local.execute(f'SELECT COUNT(*) FROM "{n}"').fetchone()[0] for n, _ in tables}
    files = [] if args.skip_files or not uploads.exists() else sorted(f for f in uploads.rglob("*") if f.is_file())
    total_mb = sum(f.stat().st_size for f in files) / 1024 / 1024

    existing = {n for (n,) in remote.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
    names = [r[0] for r in remote.execute("SELECT username FROM users").fetchall()] if "users" in existing else []
    members_there = len(names)
    # If the live site was opened before this move, it only holds the four starter accounts: that is
    # safe to replace. Anything more means real use, so then --overwrite is required.
    other_rows = sum(remote.execute(f'SELECT COUNT(*) FROM "{n}"').fetchone()[0]
                     for n in existing if n not in {"users", "sessions", "history", "sqlite_sequence", "sqlite_stat1"})
    fresh = set(names) <= {"head", "vicehead", "coordinator", "member"} and other_rows == 0
    if members_there and fresh:
        args.overwrite = True

    print(f"Local database: {db_path}")
    for n, _ in tables:
        print(f"  {n:<20} {counts[n]:>6} rows")
    print(f"Files to upload: {len(files)} ({total_mb:.1f} MB)")
    if total_mb > 900:
        print("  Warning: Vercel Blob's free plan holds 1 GB. Move big videos to YouTube first.")
    print(f"Turso database: {url}  ({members_there} members there now"
          f"{', only the starter accounts: they will be replaced' if members_there and fresh else ''})")
    if members_there and not args.overwrite:
        sys.exit("The Turso database already has members, so nothing was copied (it may be the live site). "
                 "Add --overwrite only if you are sure it should be replaced.")
    if not args.go:
        print("\nNothing was changed. Run again with --go to copy.")
        return

    # 1. files -> Vercel Blob, remembering the new address of each one
    moved: dict[str, str] = {}
    if files:
        import time
        from datetime import timedelta

        from vercel.blob import sync as blob
        try:  # the SDK gives each request 60 s: too short for a 10 MB song on a slow home connection
            from vercel._internal.core import http as _blob_http
            _blob_http.DEFAULT_TIMEOUT = timedelta(minutes=10)
        except Exception:
            pass
        for i, f in enumerate(files, 1):
            rel = f.relative_to(uploads).as_posix()
            ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
            for attempt in range(1, 4):
                try:
                    res = blob.put_blob(rel, f.read_bytes(), access=os.getenv("BLOB_ACCESS", "public"),
                                        content_type=ctype, allow_overwrite=True, cache_control_max_age=31536000)
                    break
                except Exception as e:
                    if attempt == 3:
                        sys.exit(f"Uploading {rel} failed 3 times ({type(e).__name__}). Nothing was copied to the "
                                 "database yet; check the internet connection and run the same command again.")
                    print(f"  {rel}: upload failed ({type(e).__name__}), trying again…")
                    time.sleep(3 * attempt)
            moved[f"/uploads/{rel}"] = res.url
            print(f"  file {i}/{len(files)}  {rel}  ({f.stat().st_size / 1024 / 1024:.1f} MB)", flush=True)

    def fix(v):
        if isinstance(v, str) and "/uploads/" in v:
            if v in moved:
                return moved[v]
            for old, new in moved.items():  # an address inside a longer text (JSON, for example)
                v = v.replace(old, new)
        return v

    # 2. tables -> Turso, same structure and same ids
    remote.execute("PRAGMA foreign_keys = OFF")
    if args.overwrite:
        for n in existing - {"sqlite_sequence"}:
            if n not in {"sqlite_stat1"}:
                remote.executescript(f'DROP TABLE IF EXISTS "{n}"')
    for n, sql in tables:
        remote.executescript(sql.replace("CREATE TABLE", "CREATE TABLE IF NOT EXISTS", 1)
                             if "IF NOT EXISTS" not in sql.upper() else sql)
    for sql in indexes:
        remote.executescript(re.sub(r"^CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)", r"CREATE \1INDEX IF NOT EXISTS ",
                                    sql, flags=re.I))
    for n, _ in tables:
        cur = local.execute(f'SELECT * FROM "{n}"')
        cols = [d[0] for d in cur.description]
        insert = f'INSERT OR REPLACE INTO "{n}" ({", ".join(chr(34) + c + chr(34) for c in cols)}) ' \
                 f'VALUES ({", ".join("?" * len(cols))})'
        batch = []
        for row in cur:
            batch.append([fix(v) for v in row])
            if len(batch) == 200:
                remote.executemany(insert, batch); batch = []
        if batch:
            remote.executemany(insert, batch)
        remote.commit()
        got = remote.execute(f'SELECT COUNT(*) FROM "{n}"').fetchone()[0]
        mark = "ok" if got == counts[n] else f"MISMATCH (local {counts[n]})"
        print(f"  table {n:<20} {got:>6} rows  {mark}")
    remote.close()
    local.close()
    print("\nDone. Open the live site and log in with your usual account.")


if __name__ == "__main__":
    sys.path.insert(0, str(HERE))
    main()
