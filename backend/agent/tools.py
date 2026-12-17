"""Tools for the Baker's Dozen assistant agent.

Written by us (custom): search_club_docs (RAG over our documents), check_hall_schedule,
get_upcoming_events, get_attendance (SQL queries over the club database), suggest_formation
(formation generator). External API: search_music (Spotify Web API).
Every tool catches its own errors and returns a readable error string, so a failing tool
never crashes the agent; the LLM sees the error and can retry or explain.
"""
import json
from datetime import date, timedelta

from langchain_core.tools import tool

import club
import formations as fm
import rag
import spotify


def _err(e: Exception) -> str:
    return f"ERROR: {type(e).__name__}: {e}"


@tool
def search_club_docs(query: str) -> str:
    """Search the club knowledge base: club history, rules, roles, how the website works,
    dance styles, formations, choreography, rehearsal and performance tips, style briefs.
    Use it for any question about the club or about dance knowledge. Input: a search query."""
    try:
        hits = rag.get_retriever().search(query, k=4)
        if not hits:
            return "No matching documents found. Try different keywords."
        return "\n\n".join(f"[{h['doc_id']}] {h['title']}\n{h['text']}" for h in hits)
    except Exception as e:
        return _err(e)


@tool
def check_hall_schedule(start_date: str = "", end_date: str = "") -> str:
    """Check the dance hall bookings. Dates are YYYY-MM-DD. With no dates it returns the
    current week (Monday-Sunday). Each booking says whether the hall is OURS (Baker's Dozen)
    or booked by someone else. Use it for questions like 'is the hall ours this week'."""
    try:
        if start_date:
            s = date.fromisoformat(start_date)
            e = date.fromisoformat(end_date) if end_date else s + timedelta(days=6)
        else:
            s, e = club.week_bounds()
        if e < s:
            return "ERROR: end_date is before start_date."
        if (e - s).days > 62:
            return "ERROR: range too long, ask for at most two months."
        b = club.hall_bookings(s.isoformat(), e.isoformat())
        head = f"Hall bookings {s} to {e}:"
        if not b:
            return head + " NO bookings recorded in this period (the hall is not booked for us)."
        lines = [
            f"- {x['date']} ({date.fromisoformat(x['date']).strftime('%A')}) {x['start_time']}-{x['end_time']}, "
            f"{x['hall']}: {'OURS' if x['ours'] else 'booked by ' + (x['booked_by'] or 'another group')}"
            + (f" - {x['note']}" if x['note'] else "")
            for x in b
        ]
        return head + "\n" + "\n".join(lines)
    except ValueError as e:
        return f"ERROR: bad date format ({e}). Use YYYY-MM-DD."
    except Exception as e:
        return _err(e)


@tool
def get_upcoming_events(limit: int = 5, include_past: bool = False) -> str:
    """List guest performances (events) of the club: performance name, event, location,
    date/time and who performs. By default only upcoming ones, soonest first."""
    try:
        ev = club.upcoming_events(limit=max(1, min(limit, 20)), include_past=include_past)
        if not ev:
            return "No events found." if include_past else "No upcoming events are planned yet."
        return "\n".join(
            f"- {e['starts_at'].replace('T', ' ')}: performance '{e['performance']}'"
            f"{' at event ' + e['event_name'] if e['event_name'] else ''}, location: {e['location']}"
            f"; performers: {', '.join(e['performer_names']) or 'not assigned'}"
            + (f"; notes: {e['notes']}" if e['notes'] else "")
            for e in ev
        )
    except Exception as e:
        return _err(e)


@tool
def get_attendance(member_name: str = "") -> str:
    """Rehearsal attendance. With a member name: that member's statistics. Without: the
    statistics of all members plus the next scheduled rehearsals."""
    try:
        stats = club.attendance_stats()
        if member_name:
            q = member_name.lower().strip()
            stats = [s for s in stats if q in s["full_name"].lower()]
            if not stats:
                return f"No member found matching '{member_name}'."
        lines = [
            f"- {s['full_name']}: present {s['present']}, late {s['late']}, absent {s['absent']}, "
            f"excused {s['excused']}, rate {str(s['rate']) + '%' if s['rate'] is not None else 'n/a'}"
            for s in stats
        ]
        today = club.today()
        upcoming = club.rehearsals(today.isoformat(), (today + timedelta(days=14)).isoformat())
        nxt = "; ".join(f"{r['date']} {r['start_time']} at {r['location'] or 'hall'}" for r in upcoming) or "none scheduled"
        return "Attendance:\n" + "\n".join(lines) + f"\nNext rehearsals (14 days): {nxt}"
    except Exception as e:
        return _err(e)


@tool(response_format="content_and_artifact")
def suggest_formation(num_dancers: int, shape: str) -> tuple[str, dict]:
    """Generate a stage formation for a number of dancers. shape is one of: v, inverted_v,
    lines, staggered, diagonal, circle, pyramid, block, two_groups, arc. Returns positions
    in stage percent seen from the audience (x: left->right, y: back->front)."""
    try:
        pts = fm.generate(int(num_dancers), shape)
        text = f"{fm.SHAPES[shape.lower().replace(' ', '_').replace('-', '_')]} for {num_dancers} dancers:\n"
        text += "\n".join(fm.describe(pts))
        return text, {"type": "formation", "shape": shape, "n": int(num_dancers), "points": pts}
    except Exception as e:
        return _err(e), {}


@tool(response_format="content_and_artifact")
def search_music(genre: str) -> tuple[str, dict]:
    """Find example tracks on Spotify for a music genre or dance style (e.g. 'phonk',
    'hip hop', 'afrobeats', 'house'). Returns track names and artists."""
    try:
        res = spotify.search_genre(genre, limit=6)
        if not res["configured"]:
            return (f"Spotify is not connected on this server. Suggest searching '{genre}' at "
                    f"{res['search_url']}"), {"type": "music", **res}
        if not res["tracks"]:
            return f"Spotify returned no tracks for '{genre}'. Try a broader genre.", {}
        text = "\n".join(f"- {t['name']} by {t['artists']}" for t in res["tracks"])
        return f"Spotify examples for {genre}:\n{text}", {"type": "music", **res}
    except Exception as e:
        return _err(e), {}


@tool
def get_tasks(member_name: str = "") -> str:
    """Dance tasks (TikTok choreographies to learn) given out by the coordinator, with deadlines and
    who has finished. With a member name: only that member's tasks. Use for 'what are my tasks',
    'what do I have to learn', 'who hasn't finished the TikTok'."""
    try:
        tasks = club.tasks_for(None)
        if member_name:
            q = member_name.lower().strip()
            tasks = [t for t in tasks if any(q in a["full_name"].lower() for a in t["assignees"])]
            if not tasks:
                return f"No tasks found for '{member_name}'."
        if not tasks:
            return "No tasks have been given out."
        out = []
        for t in tasks:
            who = "everyone" if t["for_all"] else ", ".join(a["full_name"] for a in t["assignees"])
            done = [a["full_name"] for a in t["assignees"] if a["done"]]
            left = [a["full_name"] for a in t["assignees"] if not a["done"]]
            out.append(f"- '{t['title']}' deadline {t['deadline'] or 'none'}; for: {who}; done: {', '.join(done) or 'nobody'}; "
                       f"not done: {', '.join(left) or 'nobody'}" + (f"; TikTok: {t['tiktok_url']}" if t['tiktok_url'] else "")
                       + (f"; notes: {t['notes']}" if t['notes'] else ""))
        return "Tasks:\n" + "\n".join(out)
    except Exception as e:
        return _err(e)


ALL_TOOLS = [search_club_docs, check_hall_schedule, get_upcoming_events, get_attendance,
             suggest_formation, search_music, get_tasks]
