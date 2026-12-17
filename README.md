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

## Pages

| Page | Members | Government (Head, Vice Head, Coordinator) |
|---|---|---|
| Home | ✓ next gig, your tasks, hall this week, next rehearsal | ✓ |
| Tasks | do tasks, press Done | Coordinator (and Head) gives TikTok tasks |
| Events | view | add / edit |
| Hall | view | add / edit bookings |
| Formations | view + play | Vice Head (and Head) makes arrangements |
| Gallery | upload / view | + delete anything |
| Photobooth | ✓ | ✓ |
| Our music | upload / play audio files | + delete anything |
| Performances | upload / watch videos (up to 1 GB) | + delete anything |
| Members | see the crew | add / edit / remove, photos |
| Our story | read | edit |
| Attendance | — | roll call, stats |
| Style & sound | — | style ideas + Spotify examples |

**Photobooth:** 7 layouts, 12 filters, 12 effects (hearts, sparkles, confetti, stars, kisses, butterflies, snow, glitter,
bokeh, light leak, film dust, flames) shown live on the camera, frame styles, rounded photo corners, stickers, text in 4 fonts,
undo/redo, retake one photo; only the logo (small) at the bottom; PNG / PDF / gallery / share.

Roles: **Head** = everything. **Vice Head** = arrangements (Formations). **Coordinator** = TikTok tasks.
All three (the government) manage events, hall, attendance, history, music ideas and members.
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

Tools (`backend/agent/tools.py`) — 7 tools, 6 written by us, 1 external API:

| tool | type | what |
|---|---|---|
| `search_club_docs` | ours (RAG) | retrieval over `knowledge_base/` + history and style briefs from the DB |
| `check_hall_schedule` | ours (DB) | hall bookings for a date range, default this week |
| `get_upcoming_events` | ours (DB) | guest performances |
| `get_attendance` | ours (DB) | attendance stats + next rehearsals |
| `suggest_formation` | ours | formation coordinates for N dancers and a shape — drawn in the chat, "Open in Formations" |
| `search_music` | external API | Spotify Web API search by genre |
| `get_tasks` | ours (DB) | TikTok tasks, deadlines, who has finished |

Every tool catches its own errors and returns `ERROR: …` text; `ToolNode(handle_tool_errors=True)` covers bad arguments;
the recursion limit is caught too — so the agent never crashes on a tool error.

## Evaluation (what you bring to the defense)

```bash
cd eval
python make_notebook.py         # (re)generates evaluation.ipynb
jupyter notebook evaluation.ipynb
```
* `rag_test_questions.csv` — 35 questions with reference answer + source document.
* `agent_test_tasks.json` — 20 tasks (10 need 2+ tools) with the expected result, run on a fixed database (`seed_eval_db.py`, date frozen to 2027-03-10).
* The notebook computes **hit@1/3/5** for TF-IDF, BM25, embeddings, hybrid; generates answers for **LLM alone vs BM25-RAG vs embedding-RAG** (you grade correctness by hand); runs the agent in 3 setups (**no tools → no self-check → full**) with tasks solved, avg steps, avg LLM calls; saves 3 full traces (one failed) and collects errors for the error analysis.
* It runs top to bottom without a key (LLM parts are skipped); add `LLM_API_KEY` as a Colab secret or in `backend/.env` for the full run.

**Before the defense — make the data yours:**
1. Replace `attendance_policy_template.md` and the History chapters with your real rules and story, and add your own club documents (rules, past performances, choreography notes, regulations) to `backend/knowledge_base/` — the course needs ≥ 50 documents of *your* choice; 59 starter documents are there now.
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
