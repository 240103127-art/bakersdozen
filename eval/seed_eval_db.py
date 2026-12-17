"""Builds a fixed, reproducible club database for the agent evaluation.

The evaluation runs with CLUB_TODAY=2027-03-10 (a Wednesday), so 'this week' is 2027-03-08..2027-03-14.
Usage:  python seed_eval_db.py   (writes eval/eval_club.db)
"""
import os
import sys
from pathlib import Path

HERE = Path(__file__).parent
os.environ["DB_PATH"] = str(HERE / "eval_club.db")
os.environ["CLUB_TODAY"] = "2027-03-10"
sys.path.insert(0, str(HERE.parent / "backend"))

if Path(os.environ["DB_PATH"]).exists():
    Path(os.environ["DB_PATH"]).unlink()

import json  # noqa: E402
from db import db, hash_password, init_db  # noqa: E402

MEMBERS = [  # username, name, role, color
    ("aruzhan", "Aruzhan Kassymova", "head", "#e10600"),
    ("dana", "Dana Serikova", "vice_head", "#ffd60a"),
    ("madina", "Madina Tulegen", "coordinator", "#f77f00"),
    ("ayana", "Ayana Bekova", "member", "#4cc9f0"),
    ("zhansaya", "Zhansaya Murat", "member", "#7209b7"),
    ("aida", "Aida Nurlan", "member", "#06d6a0"),
    ("kamila", "Kamila Rakhim", "member", "#ff4d8d"),
    ("tomiris", "Tomiris Abai", "member", "#ffffff"),
    ("saltanat", "Saltanat Omar", "member", "#3a86ff"),
    ("aigerim", "Aigerim Daulet", "member", "#8ac926"),
    ("asel", "Asel Zhaksy", "member", "#fb5607"),
    ("meruyert", "Meruyert Sapar", "member", "#b5179e"),
    ("inkar", "Inkar Talgat", "member", "#9d4edd"),
]

init_db()
with db() as conn:
    conn.execute("DELETE FROM users")
    for i, (u, n, r, c) in enumerate(MEMBERS, start=1):
        conn.execute("INSERT INTO users (id, username, password_hash, full_name, role, color) VALUES (?,?,?,?,?,?)",
                     (i, u, hash_password("eval123"), n, r, c))
    hall = [
        ("2027-03-08", "18:00", "20:00", 1, "Baker's Dozen", None),
        ("2027-03-10", "18:00", "20:00", 1, "Baker's Dozen", None),
        ("2027-03-11", "16:00", "18:00", 0, "Volleyball club", None),
        ("2027-03-13", "12:00", "15:00", 1, "Baker's Dozen", "Run-through before Nauryz show"),
        ("2027-03-15", "18:00", "20:00", 0, "Debate club", None),
        ("2027-03-17", "18:00", "20:00", 1, "Baker's Dozen", None),
    ]
    conn.executemany("INSERT INTO hall_bookings (date, start_time, end_time, hall, ours, booked_by, note) "
                     "VALUES (?,?,?,'Dance hall',?,?,?)", [(d, s, e, o, b, n) for d, s, e, o, b, n in hall])
    events = [
        ("Nauryz Savage Set", "SDU Nauryz Festival", "SDU Main Hall", "2027-03-21T17:00", "Arrive 16:00, black + red", list(range(1, 14))),
        ("Phonk Intro", "IT Faculty Night", "SDU Block F Auditorium", "2027-04-02T19:00", None, [1, 2, 4, 5, 6, 7, 8, 9, 10, 11]),
        ("Winter Showcase", "SDU New Year Fest", "SDU Main Hall", "2026-12-27T18:30", None, list(range(1, 12))),
    ]
    for p, en, loc, t, notes, perf in events:
        conn.execute("INSERT INTO events (performance, event_name, location, starts_at, notes, performers) VALUES (?,?,?,?,?,?)",
                     (p, en, loc, t, notes, json.dumps(perf)))
    rehearsals = ["2027-02-24", "2027-02-26", "2027-03-01", "2027-03-03", "2027-03-08"]
    for d in rehearsals:
        conn.execute("INSERT INTO rehearsals (date, start_time, end_time, location) VALUES (?, '18:00', '20:00', 'Dance hall')", (d,))
    conn.execute("INSERT INTO rehearsals (date, start_time, end_time, location, note) VALUES "
                 "('2027-03-10', '18:00', '20:00', 'Dance hall', 'Formations for Nauryz')")
    # deterministic attendance: member i misses rehearsal r when (i + r) % 6 == 0; Inkar (13) always absent
    for r in range(1, 6):
        for i in range(1, 14):
            if i == 13:
                st = "absent"
            elif i == 1:
                st = "present"
            elif (i + r) % 6 == 0:
                st = "absent"
            elif (i + r) % 7 == 0:
                st = "late"
            elif (i * r) % 11 == 0:
                st = "excused"
            else:
                st = "present"
            conn.execute("INSERT INTO attendance (rehearsal_id, user_id, status) VALUES (?,?,?)", (r, i, st))
print("eval DB written to", os.environ["DB_PATH"])
