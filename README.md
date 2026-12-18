# BAKER'S DOZEN — SDU dance club website + AI assistant

Website for the members of the SDU dance club **Baker's Dozen**, built as the INF 376 NLP final project.
The AI assistant (the two "Dozen girls" in the corner) is a **LangGraph agent (track F)** whose main tool is
**RAG over the club's own documents (track E)**.

## Run it

```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                     # then put your LLM key (and Spotify keys) in .env
uvicorn app:app --reload
```
Open **http://localhost:8000**. The database (`backend/data/club.db`) is created on the first run with these accounts:

| username | password | role |
|---|---|---|
| head | head123 | Head |
| vicehead | vice123 | Vice Head |
| coordinator | coord123 | Coordinator |
| member | member123 | Member |

Change the passwords (🔑 button) and add the real members on the **Members** page. New members get password `bakers13` unless you set one.

## Put it online (free)

See **[DEPLOY_VERCEL.md](DEPLOY_VERCEL.md)**: Vercel for the site, Turso for the database, Vercel Blob for photos and files.
No bank card needed. Running it locally (above) is unchanged.

## Where the data lives and backups

Everything (accounts, history, events, rehearsals, performances, formations, tasks, attendance) is stored in one SQLite file, `backend/data/club.db`; photos, music and videos are in `backend/data/uploads/`. It stays there after you reload the page, log out or restart the server, and logins stay active until you press Out. The database is only filled with the starter accounts when it is completely empty.

* The server saves a copy of the database every time it starts: `backend/data/backups/club-db-*.db` (last 10 kept).
* Full backup (database + uploads): `python backup.py` in `backend/`. Restore (stop the server first): `python backup.py --restore data/backups/club-full-<time>.zip`.
* `backend/data/` is ignored by git on purpose (password hashes, personal data). To move the site to another computer or a hosting service, copy that folder; hosting that wipes its disk on every deploy needs a persistent volume.

## Pages

| Page | Members | Government (Head, Vice Head, Coordinator) |
|---|---|---|
| Home | ✓ next gig, your tasks, rehearsals this week, next rehearsal | ✓ |
| Tasks | do tasks, press Done | Coordinator (and Head) gives TikTok tasks |
| Events | view | Head adds / edits |
| Rehearsals | the week's schedule: when, where, what we work on | Vice Head (and Head) sets it |
| Performances | one card per performance: its name, the video (uploaded file or YouTube link), the song and the formation (a file such as a PDF, or one drawn on the board) | add performances; Vice Head (and Head) adds formation files and draws formations; the formation board has a PDF download for everyone |
| Gallery | upload / view | + delete anything |
| Photobooth | ✓ | ✓ |
| Members | see the crew | Head adds / edits / removes; photos |
| Our story | read | edit |
| Attendance | — | roll call, stats |
| Style & sound | — | style ideas + Spotify examples |

**Photobooth:** 7 layouts, 12 filters, 12 effects (hearts, sparkles, confetti, stars, kisses, butterflies, snow, glitter,
bokeh, light leak, film dust, flames) shown live on the camera, frame styles, rounded photo corners, stickers, text in 4 fonts,
undo/redo, retake one photo; only the logo (small) at the bottom; PNG / PDF / gallery / share.

Roles: **Head** = everything (only the Head adds members and events). **Vice Head** = rehearsal schedule and formations. **Coordinator** = TikTok tasks.
The government (Head, Vice Head, Coordinator) adds performances, marks attendance, edits the history and writes style and music ideas.
Every member can upload their own photo by clicking their name at the bottom of the menu.

**TikTok connection.** Paste a TikTok link in a task: the site asks TikTok's official oEmbed API (no key needed) for the
title, author and cover, and plays the video with TikTok's official embed player. "Search ↗" opens TikTok search for a style.
(TikTok has no open search API, so finding videos happens on TikTok itself; the link is what connects them to the site.)

Uploaded photos are stored in `backend/data/uploads/`.

## The AI girls (agent)

`backend/agent/graph.py` — LangGraph graph:

```
START → agent ──tool calls──▶ tools ──▶ agent   (loop)
          └──final answer──▶ self_check ──OK / retry used──▶ END
                                  └──problem found──▶ agent (retry with feedback)
```

Tools (`backend/agent/tools.py`) — 9 tools, 8 written by us, 1 external API:

| tool | type | what |
|---|---|---|
| `search_club_docs` | ours (RAG) | retrieval over `knowledge_base/` + history and style briefs from the DB |
| `get_upcoming_events` | ours (DB) | guest performances |
| `get_attendance` | ours (DB) | attendance stats + next rehearsals |
| `suggest_formation` | ours | formation coordinates for N dancers and a shape — drawn in the chat, "Open in Formations" |
| `search_music` | external API | Spotify Web API search by genre |
| `get_tasks` | ours (DB) | TikTok tasks, deadlines, who has finished |
| `get_rehearsals` | ours (DB) | the weekly rehearsal schedule: day, time, place, what we work on |
| `get_performances` | ours (DB) | each performance with its video, song and formation |
| `get_members` | ours (DB) | who is in the club and their roles (never usernames) |

Every tool catches its own errors and returns `ERROR: …` text; `ToolNode(handle_tool_errors=True)` covers bad arguments;
the recursion limit is caught too — so the agent never crashes on a tool error.

## Evaluation (what you bring to the defense)

```bash
cd eval
python make_notebook.py         # (re)generates evaluation.ipynb
jupyter notebook evaluation.ipynb
```
* `rag_test_questions.csv` — 39 questions with reference answer + source document.
* `agent_test_tasks.json` — 20 tasks (10 need 2+ tools) with the expected result, run on a fixed database (`seed_eval_db.py`, date frozen to 2027-03-10).
* The notebook computes **hit@1/3/5** for TF-IDF, BM25, embeddings, hybrid; generates answers for **LLM alone vs BM25-RAG vs embedding-RAG** (you grade correctness by hand); runs the agent in 3 setups (**no tools → no self-check → full**) with tasks solved, avg steps, avg LLM calls; saves 3 full traces (one failed) and collects errors for the error analysis.
* It runs top to bottom without a key (LLM parts are skipped); add `LLM_API_KEY` as a Colab secret or in `backend/.env` for the full run.

**Before the defense — make the data yours:**
1. Replace `attendance_policy_template.md` and the History chapters with your real rules and story, and add your own club documents (rules, past performances, choreography notes, regulations) to `backend/knowledge_base/` — the course needs ≥ 50 documents of *your* choice; 60 documents are there now.
2. Add test questions about your new documents, and write some of them in Russian / Kazakh and with different words than the documents — BM25 already gets 97% hit@3 on the starter questions because they use the same words, so harder questions will show the value of embeddings.
3. Send the teacher the one-paragraph proposal: track F (agent with a RAG tool), your data, metrics.

## Project structure

```
backend/
  app.py            FastAPI: auth, all APIs, serves the frontend
  db.py club.py     SQLite schema + queries
  rag.py rag_qa.py  retrieval (tfidf / bm25 / embed / hybrid) and plain RAG QA
  formations.py     formation templates
  spotify.py        Spotify client-credentials search
  agent/            LangGraph agent + tools
  knowledge_base/   the document collection (markdown)
frontend/           index.html, css/, js/ (vanilla ES modules, no build step), assets/ (logo, girls, self-hosted fonts)
eval/               test sets, eval DB seeder, notebook generator
```

## Languages (English, Russian, Kazakh)

The interface can be switched with the **EN / RU / ҚАЗ** buttons in the top bar (the choice is remembered in the browser). The pages are written in English; `frontend/js/i18n.js` swaps each piece of interface text for its translation from `frontend/js/i18n-dict.js` (one row per phrase: English, Russian, Kazakh). To change a translation or add a phrase, edit that file; `window.__i18nMissing` in the browser console lists phrases on screen that have no translation yet. Text that people type (names, notes, captions, performances) is never translated. The AI girls answer in the site language (or in the language the user writes in). Cyrillic and Kazakh letters use Oswald and Roboto (self-hosted in `frontend/assets/fonts/`).
