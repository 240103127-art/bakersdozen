# Baker's Dozen: defence guide (10 minutes, two speakers)

## 1. What the project is, in three sentences

Baker's Dozen is a website for the SDU dance club (members, events, rehearsals, performances, attendance, formations, music, gallery) with a chat assistant, "the Dozen girls". The assistant answers from two sources: **60 club documents** (retrieval, the RAG part) and the **live club database** (tools, the agent part). For the INF 376 NLP final project we measured both parts on test sets we wrote: Track E (RAG) and Track F (agent).

## 2. Architecture

```
Browser (frontend/, vanilla JS)  --POST /api/chat-->  backend/app.py (FastAPI)
                                                          |
                                                  agent/graph.py  (LangGraph)
                                                   agent -> tools -> agent -> self_check
                                                          |
                    +-----------+-----------+-------------+-------------+------------+
              search_club_docs  get_*(DB)  suggest_formation  search_music (Spotify)
                    |               |
                 rag.py        db.py / club.py -> SQLite backend/data/club.db
              (BM25 / TF-IDF /
               embeddings / hybrid)
                    |
         backend/knowledge_base/*.md  (60 documents)
```

- **RAG lives in** `backend/rag.py` (retriever) and `backend/rag_qa.py` (plain "retrieve, then answer" used in the evaluation). In the product it is reached through the tool `search_club_docs` in `backend/agent/tools.py`.
- **The agent lives in** `backend/agent/graph.py` (the graph) and `backend/agent/tools.py` (the 9 tools). It is called from `backend/app.py`, route `POST /api/chat` (around line 877).

## 3. Requirements checklist (what to say if the instructor asks "where is it?")

| Requirement | Where | Status |
|---|---|---|
| Task and data described | notebook section 1, slides 2-3 | done |
| Baseline | RAG: LLM alone. Agent: no tools. Retrieval: TF-IDF | done |
| Test set used once | `eval/rag_test_questions.csv` (39), `eval/agent_test_tasks.json` (22), written before the first run | done |
| Results table | notebook sections 2-4, slides 4-6 | done |
| Error analysis (at least 20 errors) | `eval/error_groups.csv`, 53 errors in 11 groups, notebook section 6, slide 8 | partly: the best system (BM25 RAG) has only 4 errors, so the extra errors come from the weaker setups and are labelled |
| **Track E**: 50+ docs, 30+ questions, LLM alone vs TF-IDF/BM25 vs embeddings, hit@k and hand-checked correctness | 60 docs, 39 questions, all compared, hit@1/3/5 and graded answers | done |
| **Track F**: 4+ tools (2+ ours) | 9 tools, 8 ours, 1 external | done |
| A branch or loop | `self_check` node can send the answer back to `agent` | done |
| Tool-error handling | every tool returns `ERROR: ...` text, `ToolNode(handle_tool_errors=True)` | in the code, but no test task actually triggered it |
| 20+ tasks, half with 2+ tools | 22 tasks, 11 multi-tool | done |
| Three setups | `no_tools`, `no_check`, `full` | done |
| Metrics: solved, steps, LLM calls | `eval/agent_results.csv` | done |
| Full traces of 3 tasks, one failed | notebook section 5 (t04, t10 solved, t13 failed), `eval/trace_notes.md` | done |
| No keys in the notebook | keys only in `backend/.env` (not in git) | done |
| Notebook with outputs, runs without errors | `eval/evaluation.ipynb` | done |
| 10 slides at most | 10 slides | done |
| Demo on 2-3 inputs | slide 10 | prepare live |
| "Pick one track" | we did both | **you must email the instructor the plan and confirm both tracks** |

## 4. The RAG system in detail (`backend/rag.py`)

1. **Documents.** `load_kb_documents()` reads every `.md` file in `backend/knowledge_base/` (60 files: dance styles, formations, rehearsal and performance tips, club rules, roles, history, website guide). The first `# heading` is the title, the file name is the document id (for example `club_name_meaning`). `load_db_documents()` adds live club content (history entries and style briefs written on the site) to the product, so the assistant also knows what members wrote. The evaluation uses only the 60 files so it stays frozen.
2. **Chunking.** `split_passages()` cuts each document into passages of at most 140 words.
3. **Retrieval modes** in class `Retriever`:
   - `tfidf`: scikit-learn TF-IDF with cosine similarity (`_scores_tfidf`). Baseline.
   - `bm25`: `rank_bm25.BM25Okapi` (`_scores_bm25`). Keyword ranking that accounts for word frequency and passage length.
   - `embed`: sentence-transformers `paraphrase-multilingual-MiniLM-L12-v2`, normalized vectors, dot product (`_scores_embed`). Multilingual, so Russian and Kazakh queries work.
   - `hybrid`: reciprocal rank fusion of BM25 and embeddings (`1 / (60 + rank)`). In `auto` mode the product uses hybrid if the embedding model loads and BM25 if not.
4. **Search.** `search()` returns the top k passages (for the answer). `search_docs()` returns unique document ids in rank order (for the hit@k metric).
5. **Answering** (`backend/rag_qa.py`): `answer()` has two modes. `llm_only` asks the model directly. Any retrieval mode retrieves k=3 passages and asks the model to answer using only them, citing the source id, or say it does not know.
6. **In the product**, the agent calls the tool `search_club_docs` (`agent/tools.py`), which calls `rag.get_retriever().search(query, k=4)`. The agent decides when to search. `rag.invalidate()` (called in `app.py` whenever club content is edited) forces the index to rebuild.

**Metrics.** hit@k is the share of questions where the source document is among the top k retrieved. Answer correctness was checked by reading each answer against the reference (1 correct, 0.5 partly, 0 wrong).

**Results (39 questions).**

| Retriever | hit@1 | hit@3 | hit@5 |
|---|---|---|---|
| TF-IDF | 0.872 | 0.974 | 0.974 |
| BM25 | 0.872 | 0.974 | 0.974 |
| Embeddings | 0.769 | 0.846 | 0.897 |
| Hybrid | 0.821 | 0.923 | 0.974 |

| Answering setup | Correctness |
|---|---|
| LLM alone | 14.5 / 39 = 0.37 |
| RAG + embeddings | 35 / 39 = 0.90 |
| RAG + BM25 | 37.5 / 39 = 0.96 |

Message: retrieval turns invented club facts into grounded answers (0.37 to 0.96). Surprise: embeddings did not beat keyword search, because our questions reuse the words of the documents and the collection is small.

## 5. The agent in detail (`backend/agent/`)

**`graph.py`** builds a LangGraph state machine with state `messages`, `llm_calls`, `steps`, `checks`.

- Node `agent`: the LLM with the 9 tools bound (`llm.bind_tools`). It either answers or asks for tools.
- Node `tools`: runs the requested tools (`ToolNode(handle_tool_errors=True)`), then goes back to `agent`. This is the **loop**.
- Node `self_check` (only in `full` mode): a second LLM call (`CHECK_PROMPT`) reads question, tool results and draft answer and replies JSON `{"ok": true}` or `{"ok": false, "feedback": ...}`. If not ok (up to `MAX_CHECK_RETRIES`), it injects a `[self-check]` message and sends control back to `agent`. This is the **branch**.
- `run()` executes the graph with `recursion_limit=16` (a `GraphRecursionError` returns a friendly message), and returns `answer`, `trace` (tool calls, results and self-checks), `attachments` (formation drawings, tracks), `llm_calls`, `steps`.
- **Three modes** for the experiment: `no_tools` (LLM only), `no_check` (tools and loop, no critic), `full` (everything).
- `system_prompt()` holds the club persona, the "talk scope" (friendly chat allowed, homework and general facts refused) and the rule to use tools for club facts. This is why the no-tools baseline mostly refuses, which makes it a harsh baseline.

**`tools.py`**: 9 tools, each wrapped so that an exception becomes an `ERROR: ...` string instead of crashing.

| Tool | Source | Ours? |
|---|---|---|
| `search_club_docs` | RAG over the knowledge base | ours |
| `get_upcoming_events` | events table | ours |
| `get_attendance` | attendance table (rates per member) | ours |
| `suggest_formation` | `formations.py`, returns a drawing | ours |
| `get_tasks` | tasks table | ours |
| `get_rehearsals` | rehearsals table | ours |
| `get_performances` | performances table | ours |
| `get_members` | members and roles | ours |
| `search_music` | Spotify API (`spotify.py`) | external |

**Results (22 tasks, 11 need two or more tools).**

| Setup | Solved (auto) | Solved (by hand) | Avg steps | Avg LLM calls |
|---|---|---|---|---|
| no_tools | 1 | 4 | 1.00 | 1.00 |
| no_check | 14 | 18 | 3.00 | 2.00 |
| full | 13 | 17 | 4.55 | 3.36 |

Messages: tools are what matter (4 vs 17-18 solved). The self-check fixed 0 tasks and broke 1, at +1.4 LLM calls per task. The automatic keyword check and the by-hand verdict differ on 4 tasks (the answer was fine but the expected phrase was missing).

**Failed trace (t13, `full`).** Question: who is NOT performing at the Phonk Intro, with attendance rates. The tools returned the right data and the first answer was correct. The critic wrongly said Madina's rate was wrong, the agent replied "You're right!" and dropped two of the three people (7 LLM calls instead of 3). Lesson: a critic that sees the same text can be confidently wrong. Fix: accept a critique only if it quotes a tool line that supports it.

## 6. Every file and document

### Root
| File | What it is |
|---|---|
| `README.md` | How to run, pages, the agent, evaluation, structure, languages |
| `.gitignore` | Keeps `.env`, the real database `backend/data/`, `.venv`, backups and uploads out of git |
| `DEFENCE_GUIDE.md` | This file |

### `backend/` (FastAPI server)
| File | Role |
|---|---|
| `app.py` | All HTTP routes: login, members, events, rehearsals, performances, attendance, tasks, formations, gallery, history, style briefs, `/api/chat`, `/api/status`. Serves `frontend/` as static files. Calls `rag.invalidate()` after content edits |
| `db.py` | SQLite schema, seed data (13 accounts) and helpers. Database file lives in `backend/data/club.db` (not in git) |
| `club.py` | Reads history entries and style briefs (used by RAG to index live content) |
| `formations.py` | Formation geometry: given N dancers and a shape, returns positions to draw |
| `media.py` | Photo and file upload handling for the gallery |
| `spotify.py` | Spotify search, used by the `search_music` tool |
| `tiktok.py` | TikTok link helper for the gallery |
| `backup.py` | Copies the database for backups |
| `rag.py` | The retriever (section 4) |
| `rag_qa.py` | LLM-alone vs RAG answering for the evaluation |
| `agent/graph.py`, `agent/tools.py` | The agent (section 5) |
| `requirements.txt`, `.env.example` | Dependencies and the names of the settings (model, API keys). The real `.env` is private |
| `knowledge_base/*.md` | The 60 documents the RAG searches: `style_*.md` (hip-hop, popping, krump, vogue...), `formation_*.md` and `formations_*_dancers.md`, `club_history`, `club_name_meaning`, `club_roles_government`, `website_guide`, `tasks_guide`, `rehearsal_planning`, `performance_day`, `warm_up`, `injury_prevention`, `stage_*`, `choosing_music`, `counts_and_music`, and so on |

### `frontend/` (what the user sees)
| File | Role |
|---|---|
| `index.html`, `css/style.css`, `css/fonts.css` | Page shell, black/red/yellow style, local fonts |
| `js/app.js`, `js/core.js` | Router, API calls, shared helpers |
| `js/chat.js` | The chat widget: sends history to `/api/chat`, shows answers, formation drawings, tracks |
| `js/i18n.js`, `js/i18n-dict.js` | English, Russian and Kazakh interface text |
| `js/pages/*.js` | One file per page: home, login, events, attendance, formations, gallery, history and others |
| `js/stage-mini.js` | Small stage drawing |
| `assets/` | Logo, the Dozen girls pictures, favicon, fonts |

### `eval/` (the evidence for the defence)
| File | What it is |
|---|---|
| `evaluation.ipynb` | **The main deliverable**: runs everything, outputs saved. Sections: setup, data, retrieval hit@k, LLM-alone vs RAG, agent evaluation, three traces, error analysis, conclusions |
| `make_notebook.py` | Generates the notebook |
| `rag_test_questions.csv` | 39 questions, each with a reference answer and its source document |
| `rag_answers.csv` | Every answer of the three RAG setups (117) |
| `rag_answers_graded.csv` | The same with the verdict per answer (graded by Claude, `graded_by` column says so; the team should spot-check) |
| `agent_test_tasks.json` | 22 tasks with expected answer, required phrases and expected tools |
| `agent_results.csv` | Result of every task in every setup, with steps, LLM calls, auto and by-hand verdict |
| `agent_traces_all.json`, `agent_traces.json` | Full tool-call traces |
| `trace_notes.md` | Explanation of the three traces |
| `errors_to_group.csv`, `error_groups.csv` | The 53 errors and their 11 groups with the reason |
| `conclusions.md` | The conclusions text shown in the notebook |
| `seed_eval_db.py`, `eval_club.db` | Frozen fake database (13 members, 3 events, 8 rehearsals, "today" fixed to 10 March 2027) so every run sees the same facts |
| `make_slides.py`, `make_slides_canva.py`, `slides/*.pptx` | The slides: `bakers_dozen_final.pptx` (first version) and `bakers_dozen_canva.pptx` (template style, for Canva) |

## 7. Ten-minute plan for two speakers

**Speaker A (about 5 min): problem, data, RAG**
1. (0:00-0:45) Slide 1-2. What the club site is, what the assistant answers, why two tracks (documents plus database).
2. (0:45-1:45) Slide 3. Data: 60 documents, 39 questions, 22 tasks, frozen database. Test set written first and used once. Baselines.
3. (1:45-3:30) Slide 4. Four retrievers, hit@k, the surprise that BM25 and TF-IDF beat embeddings and why.
4. (3:30-5:00) Slide 5. LLM alone invents facts (0.37), RAG fixes it (0.96). Say clearly the grading was done by an AI and should be spot-checked.

**Speaker B (about 5 min): agent, errors, demo**
5. (5:00-6:15) Slide 6. Graph, 9 tools, three setups, results table. Tools matter, self-check did not help.
6. (6:15-7:15) Slide 7. The failed trace t13 step by step.
7. (7:15-8:00) Slide 8-9. Errors in groups (and the honest note that the best system has only 4), conclusions and limits.
8. (8:00-9:45) Slide 10. Live demo, three inputs: next performance (database tool), why the name Baker's Dozen (RAG), a 13-person formation (formation tool with drawing).
9. (9:45-10:00) Thank you, questions.

Demo prep: start the server (`cd backend`, then `.\.venv\Scripts\python.exe -m uvicorn app:app --port 8000`), open `localhost:8000`, log in beforehand. Have a screenshot ready in case the internet or the model API fails.

## 8. Likely questions and honest answers

- **Why did embeddings lose?** Our questions reuse words from the documents, so keyword search matches almost perfectly. The collection is small (60 documents). We do not claim embeddings are worse in general. They also took about 75 s against under 1 s for 39 queries.
- **hit@k, what is it?** The share of questions whose source document is among the top k retrieved documents.
- **BM25 vs TF-IDF?** BM25 adds term-frequency saturation and length normalization. On our data they tie.
- **What is hybrid?** Reciprocal rank fusion: each retriever ranks the passages, score is the sum of `1 / (60 + rank)`.
- **Who wrote the test set and who graded?** We wrote the questions and tasks. RAG answer correctness was graded by Claude (an AI assistant), shown in the `graded_by` column, so it needs a human spot-check. State it before they ask.
- **Is 39 questions enough?** No. One question moves the score by 2.5 points, so 0.96 vs 0.90 is too close to rank.
- **Why does the no-tools baseline score so low?** Our system prompt keeps it in the club's scope, so it mostly refuses. It is a harsh baseline.
- **Why does the self-check not help?** In 22 tasks it fixed none and broke one, with +1.4 LLM calls per task. One task is too small to call it worse, but there is no evidence it is better.
- **Did you test tool errors?** The code handles them (every tool returns an `ERROR:` text, the graph handles tool errors), but no test task triggered one, because the model answered without calling the failing tool. Say so.
- **Only 4 errors for the best system, the course wants 20.** We list 53 errors across all setups, each labelled by source, and say plainly that the best system has fewer.
- **Which model?** GPT-4o mini through the OpenAI-compatible API, set in `backend/.env` (`LLM_MODEL`). The code default differs, but the `.env` value is what was used.
- **Where are the API keys?** Only in `backend/.env`, which is not in git and not in the notebook.
- **Both tracks?** The brief says pick one. We did both, and the plan must be confirmed with the instructor by email.
