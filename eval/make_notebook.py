"""Generates evaluation.ipynb (kept as a script so the notebook is easy to regenerate)."""
from pathlib import Path
import nbformat as nbf

nb = nbf.v4.new_notebook()
C = []
md = lambda s: C.append(nbf.v4.new_markdown_cell(s.strip()))  # noqa: E731
code = lambda s: C.append(nbf.v4.new_code_cell(s.strip()))  # noqa: E731

md("""
# Baker's Dozen assistant — evaluation (INF 376 final project)

**System.** A website for the SDU dance club *Baker's Dozen* with an AI assistant (the two "Dozen girls").
The assistant is a **LangGraph agent (track F)** whose main custom tool is **RAG over our own club documents (track E)**.

**Task.** Input: a club member's question in natural language. Output: an answer grounded in our documents and the club database
(rehearsal schedule, events, attendance), plus formations and music examples.

**Data.**
* `backend/knowledge_base/` — our document collection (markdown, one file per document).
* `eval/rag_test_questions.csv` — test questions, each with a reference answer and the document that contains it.
* `eval/agent_test_tasks.json` — 22 agent tasks with what a correct result looks like; 11 of them need 2+ tools.
* `eval/seed_eval_db.py` — a fixed club database (date frozen to 2027-03-10) so the agent results are reproducible.

**Size of the data** (printed in section 1): 60 documents, about 130 words each; 39 RAG test questions; 22 agent tasks over a fixed
database of 13 members, 3 events and 8 rehearsals.

**Test-set rule.** The 39 questions and 22 tasks were written before the first run and are used once: the agent prompts and tools
were not tuned on them, and the numbers below come from a single run. Model answers are cached (`rag_answers.csv`,
`agent_results.csv`, `agent_traces_all.json`) so the hand grading and the error analysis always describe exactly the outputs shown here.

**Baselines.** RAG: the same LLM with no retrieval. Agent: the same LLM with no tools.
""")

md("## 0. Setup")
code(r"""
import os, sys, json, time, re
from pathlib import Path
import pandas as pd

ROOT = Path.cwd().parent if Path.cwd().name == "eval" else Path.cwd()
BACKEND, EVAL = ROOT / "backend", ROOT / "eval"
sys.path.insert(0, str(BACKEND))

# The evaluation uses a fixed database and a frozen date -> set BEFORE importing the backend modules.
os.environ["DB_PATH"] = str(EVAL / "eval_club.db")
os.environ["CLUB_TODAY"] = "2027-03-10"

# API key: Colab secrets first, then environment / backend/.env. Never write the key in the notebook.
def get_secret(name):
    try:
        from google.colab import userdata  # type: ignore
        return userdata.get(name)
    except Exception:
        return os.getenv(name)

env_file = BACKEND / ".env"
if env_file.exists():
    for line in env_file.read_text().splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1); os.environ.setdefault(k.strip(), v.strip())
for k in ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL", "SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"):
    v = get_secret(k)
    if v: os.environ[k] = v
HAS_LLM = bool(os.getenv("LLM_API_KEY"))
FORCE_RERUN = False  # True = ask the LLM again and overwrite the saved answers (the hand grades would then no longer match)
print("LLM available:", HAS_LLM, "| model:", os.getenv("LLM_MODEL", "llama-3.3-70b-versatile"))
""")

code(r"""
import subprocess
subprocess.run([sys.executable, str(EVAL / "seed_eval_db.py")], check=True)
import rag, club
print("today (frozen):", club.today())
""")

md("## 1. Data")
code(r"""
docs = rag.load_kb_documents()
retriever_kb = rag.Retriever(docs, mode="bm25")
words = [len(d[2].split()) for d in docs]
questions = pd.read_csv(EVAL / "rag_test_questions.csv")
tasks = json.load(open(EVAL / "agent_test_tasks.json", encoding="utf8"))
print(f"documents: {len(docs)}, passages: {len(retriever_kb.passages)}, words/doc: mean {sum(words)/len(words):.0f}, min {min(words)}, max {max(words)}")
print(f"RAG test questions: {len(questions)}  | agent tasks: {len(tasks)} ({sum(len(t['tools'])>=2 for t in tasks)} need 2+ tools)")
missing = set(questions.source_doc) - {d[0] for d in docs}
assert not missing, f"questions point to missing docs: {missing}"
questions.head()
""")

md("""
## 2. Retrieval: hit rate @ k
The right document is in the top *k* retrieved documents. Setups: TF-IDF, BM25 (track E baseline retrievers), dense embeddings
(multilingual MiniLM) and a hybrid (reciprocal-rank fusion of BM25 + embeddings).
""")
code(r"""
modes = ["tfidf", "bm25"] + (["embed", "hybrid"] if rag.embeddings_available() else [])
if "embed" not in modes:
    print("sentence-transformers not installed -> pip install sentence-transformers  (embedding rows skipped)")
rows, ranks = [], {}
for m in modes:
    t0 = time.time()
    got = [retriever_kb.search_docs(q, k=5, mode=m) for q in questions.question]
    ranks[m] = got
    hit = lambda k: sum(gold in g[:k] for gold, g in zip(questions.source_doc, got)) / len(questions)
    rows.append({"retriever": m, "hit@1": hit(1), "hit@3": hit(3), "hit@5": hit(5), "sec/query": (time.time() - t0) / len(questions)})
retrieval_table = pd.DataFrame(rows).set_index("retriever").round(3)
retrieval_table
""")
code(r"""
# retrieval misses at k=3 (input for the error analysis)
for m in modes:
    miss = [(q, gold, got[:3]) for q, gold, got in zip(questions.question, questions.source_doc, ranks[m]) if gold not in got[:3]]
    print(f"\n{m}: {len(miss)} misses @3")
    for q, gold, got in miss:
        print(f"  - {q}\n      gold={gold} got={got}")
""")

md("""
## 3. Question answering: LLM alone vs RAG
Answers are saved to `rag_answers.csv`. **Correctness is checked by hand**: open the CSV, fill the `correct` column with 1/0
(0.5 for partly correct if you want) by comparing with `reference_answer`, save it as `rag_answers_graded.csv`.
""")
code(r"""
from agent.graph import get_llm
import rag_qa
qa_setups = ["llm_only", "bm25"] + (["embed"] if rag.embeddings_available() else [])
answers_csv = EVAL / "rag_answers.csv"
if answers_csv.exists() and not FORCE_RERUN:
    print("using the saved answers in rag_answers.csv (they are the ones graded by hand)")
elif HAS_LLM:
    llm = get_llm()
    out = []
    for _, r in questions.iterrows():
        for s in qa_setups:
            res = None
            for attempt in range(4):  # free-tier rate limits: wait and try again
                try:
                    res = rag_qa.answer(r.question, llm, retriever_kb, mode=s, k=3)
                    break
                except Exception as e:
                    res = {"answer": f"ERROR {e}", "retrieved": []}
                    if "429" in str(e) or "rate" in str(e).lower(): time.sleep(25)
                    else: break
            out.append({"id": r.id, "setup": s, "question": r.question, "reference_answer": r.reference_answer,
                        "source_doc": r.source_doc, "retrieved": ";".join(res["retrieved"]), "answer": res["answer"], "correct": ""})
            time.sleep(0.3)  # stay under free-tier rate limits
    pd.DataFrame(out).to_csv(EVAL / "rag_answers.csv", index=False)
    print("saved", EVAL / "rag_answers.csv")
else:
    print("No LLM key -> skipped. Add LLM_API_KEY (Colab secret or backend/.env) and re-run.")
""")
code(r"""
graded = EVAL / "rag_answers_graded.csv"
if graded.exists():
    g = pd.read_csv(graded)
    g["correct"] = pd.to_numeric(g["correct"], errors="coerce")
    qa_table = g.groupby("setup")["correct"].agg(["mean", "sum", "count"]).rename(columns={"mean": "accuracy", "sum": "correct", "count": "n"}).round(3)
    display(qa_table)
else:
    print("Grade rag_answers.csv by hand and save it as rag_answers_graded.csv, then re-run this cell.")
""")

md("""
## 4. Agent evaluation
Setups (same LLM, same 20 tasks): **LLM, no tools** (baseline) → **agent without self-check** → **full agent** (tools + self-check loop).
`auto_ok` = every `must_contain` group appears in the answer (`a|b` means a or b) **and** the expected tools were called
(not required for the no-tools baseline). Check every row by hand too (`solved_manual`) — the auto check is only a helper.
""")
code(r"""
from agent.graph import build_graph, run

def auto_check(task, res):
    ans = (res.get("answer") or "").lower()
    text_ok = all(any(alt.lower() in ans for alt in group.split("|")) for group in task["must_contain"])
    called = {t["tool"] for t in res.get("trace", []) if t["type"] == "call"}
    return text_ok, set(task["tools"]) <= called, sorted(called)

agent_rows, traces = [], {}
saved_csv, saved_traces = EVAL / "agent_results.csv", EVAL / "agent_traces_all.json"
if saved_csv.exists() and saved_traces.exists() and not FORCE_RERUN:
    print("using the saved agent run (agent_results.csv + agent_traces_all.json)")
    agent_df = pd.read_csv(saved_csv).fillna({"tools_called": ""})
    agent_rows = agent_df.to_dict("records")
    traces = {tuple(k.split("|", 1)): v for k, v in json.load(open(saved_traces, encoding="utf8")).items()}
    # A row that died of a network error (CRASH ...) says nothing about the agent: ask again, only for those rows.
    bad = [i for i, r in enumerate(agent_rows) if str(r["answer"]).startswith("CRASH")]
    if bad and HAS_LLM:
        llm = get_llm(); graphs = {}
        for i in bad:
            r = agent_rows[i]; t = next(x for x in tasks if x["id"] == r["id"])
            graph = graphs.setdefault(r["setup"], build_graph(r["setup"], llm=llm))
            for attempt in range(4):
                try:
                    res = run([{"role": "user", "content": t["task"]}], graph=graph); break
                except Exception as e:
                    res = {"answer": f"CRASH {type(e).__name__}: {e}", "trace": [], "llm_calls": None, "steps": None}; time.sleep(20)
            text_ok, tools_ok, called = auto_check(t, res)
            agent_rows[i].update({"answer": res["answer"], "tools_called": ",".join(called), "auto_ok": text_ok and (tools_ok or r["setup"] == "no_tools"),
                                  "steps": res.get("steps"), "llm_calls": res.get("llm_calls")})
            traces[(r["setup"], r["id"])] = res
        agent_df = pd.DataFrame(agent_rows); agent_df.to_csv(saved_csv, index=False)
        json.dump({f"{m}|{i}": v for (m, i), v in traces.items()}, open(saved_traces, "w", encoding="utf8"), ensure_ascii=False, default=str)
        print("re-ran after network errors:", [(agent_rows[i]["setup"], agent_rows[i]["id"]) for i in bad])
    order = ["no_tools", "no_check", "full"]
    agent_table = agent_df.groupby("setup").agg(tasks_solved=("auto_ok", "sum"), avg_steps=("steps", "mean"),
                                                avg_llm_calls=("llm_calls", "mean")).reindex(order).round(2)
    agent_table["tasks_solved"] = agent_table["tasks_solved"].astype(int).astype(str) + f" / {len(tasks)}"
    display(agent_table)
elif HAS_LLM:
    llm = get_llm()
    for mode in ["no_tools", "no_check", "full"]:
        graph = build_graph(mode, llm=llm)
        for t in tasks:
            t0 = time.time()
            for attempt in range(4):  # free-tier rate limits: wait and try again
                try:
                    res = run([{"role": "user", "content": t["task"]}], graph=graph)
                    break
                except Exception as e:
                    res = {"answer": f"CRASH {type(e).__name__}: {e}", "trace": [], "llm_calls": None, "steps": None}
                    if "429" in str(e) or "rate" in str(e).lower(): time.sleep(25)
                    else: break
            text_ok, tools_ok, called = auto_check(t, res)
            ok = text_ok and (tools_ok or mode == "no_tools")
            agent_rows.append({"setup": mode, "id": t["id"], "task": t["task"], "expected": t["expected"], "answer": res["answer"],
                               "tools_called": ",".join(called), "auto_ok": ok, "steps": res.get("steps"),
                               "llm_calls": res.get("llm_calls"), "sec": round(time.time() - t0, 1), "solved_manual": ""})
            traces[(mode, t["id"])] = res
            time.sleep(0.5)
    agent_df = pd.DataFrame(agent_rows)
    agent_df.to_csv(saved_csv, index=False)
    json.dump({f"{m}|{i}": v for (m, i), v in traces.items()}, open(saved_traces, "w", encoding="utf8"), ensure_ascii=False, default=str)
    order = ["no_tools", "no_check", "full"]
    agent_table = agent_df.groupby("setup").agg(tasks_solved=("auto_ok", "sum"), avg_steps=("steps", "mean"),
                                                avg_llm_calls=("llm_calls", "mean")).reindex(order).round(2)
    agent_table["tasks_solved"] = agent_table["tasks_solved"].astype(int).astype(str) + f" / {len(tasks)}"
    display(agent_table)
else:
    print("No LLM key -> skipped.")
""")
code(r"""
# Which tasks did the self-check fix / break? (compare no_check vs full)
if agent_rows:
    p = agent_df.pivot(index="id", columns="setup", values="auto_ok")
    print("fixed by self-check:", list(p[(~p["no_check"]) & (p["full"])].index))
    print("broken by self-check:", list(p[(p["no_check"]) & (~p["full"])].index))
    if "solved_manual" in agent_df and agent_df.solved_manual.notna().all():
        agent_df["solved_manual"] = agent_df.solved_manual.astype(int)
        man = agent_df.groupby("setup").solved_manual.sum().reindex(["no_tools", "no_check", "full"])
        agent_table["solved_by_hand"] = man.astype(int).astype(str) + f" / {len(tasks)}"
        display(agent_table)
        pm = agent_df.pivot(index="id", columns="setup", values="solved_manual")
        print("by hand -> fixed by self-check:", list(pm[(pm["no_check"] == 0) & (pm["full"] == 1)].index),
              "| broken by self-check:", list(pm[(pm["no_check"] == 1) & (pm["full"] == 0)].index))
""")

md("## 5. Full traces for 3 tasks (one failed)")
notes = Path(__file__).with_name("trace_notes.md")
code(r"""
if agent_rows:
    full = agent_df[agent_df.setup == "full"]
    failed = list(full[~full.auto_ok].id)
    passed = list(full[full.auto_ok].id)
    fail_setup = "full"
    if not failed:  # the full agent solved everything: show a failure of the agent without the self-check instead
        nc = agent_df[(agent_df.setup == "no_check") & (~agent_df.auto_ok)]
        failed, fail_setup = list(nc.id), "no_check"
    pick = [("full", i) for i in passed[:2]] + ([(fail_setup, failed[0])] if failed else [("full", i) for i in passed[2:3]])
    # chosen after reading all runs: two normal solved tasks and the one where the self-check turned a right answer into a wrong one
    chosen = [("full", "t04"), ("full", "t10"), ("full", "t13")]
    if all(k in traces for k in chosen): pick, failed = chosen, ["t13"]
    saved = {f"{m}|{tid}": traces[(m, tid)] for m, tid in pick}
    failed = [f"{fail_setup}|{i}" if "|" not in i else i for i in failed]
    failed = [("full|" + f) if "|" not in f else f for f in failed]
    json.dump(saved, open(EVAL / "agent_traces.json", "w", encoding="utf8"), indent=1, ensure_ascii=False, default=str)
    for key, res in saved.items():
        tid = key.split("|")[1]
        task = next(t for t in tasks if t["id"] == tid)
        print("=" * 90, f"\n{key} {'FAILED' if key in failed else 'OK'}: {task['task']}\nexpected: {task['expected']}")
        for step in res["trace"]:
            if step["type"] == "call": print(f"  -> {step['tool']}({step['args']})")
            elif step["type"] == "result": print(f"  <- {step['tool']}: {step['content'][:300]}")
            else: print(f"  ~~ {step['content']}")
        print("answer:", res["answer"])
""")

md(notes.read_text(encoding="utf8") if notes.exists() else "(explain the failed trace in eval/trace_notes.md)")
md("""
## 6. Error analysis (≥ 20 errors of the best system)
Collect errors of the best setup (wrong retrievals @3, wrong/partly wrong RAG answers, failed agent tasks), give each a group,
and write 1-2 examples per group. Suggested groups: *retrieval miss (vocabulary mismatch)*, *retrieved right doc but wrong
passage*, *LLM ignored context / hallucinated*, *wrong tool or missing tool call*, *wrong tool arguments (dates)*,
*tool error not recovered*, *answer correct but incomplete*, *language mismatch*.
""")
code(r"""
err = []
if "hybrid" in ranks or "bm25" in ranks:
    best = "hybrid" if "hybrid" in ranks else "bm25"
    for q, gold, got in zip(questions.question, questions.source_doc, ranks[best]):
        if gold not in got[:3]:
            err.append({"source": f"retrieval@3 ({best})", "item": q, "detail": f"gold={gold} got={got[:3]}", "group": ""})
if graded.exists():
    for _, r in g[(g.correct < 1)].iterrows():
        err.append({"source": f"rag answer ({r.setup})", "item": r.question, "detail": r.answer[:200], "group": ""})
if agent_rows:
    for _, r in agent_df[(agent_df.setup == "full") & (~agent_df.auto_ok)].iterrows():
        err.append({"source": "agent (full)", "item": r.task, "detail": f"tools={r.tools_called} | {r.answer[:200]}", "group": ""})
errors = pd.DataFrame(err)
groups_file = EVAL / "error_groups.csv"   # group labels written by hand: one row per error (source, item) -> group, why
if groups_file.exists() and len(errors):
    gl = pd.read_csv(groups_file)
    errors = errors.drop(columns="group").merge(gl, on=["source", "item"], how="left")
errors.to_csv(EVAL / "errors_to_group.csv", index=False)
print(len(errors), "errors collected from the best systems")
if "group" in errors:
    display(errors.groupby("group").size().sort_values(ascending=False).rename("errors").to_frame())
    for gname, rows_ in errors.groupby("group"):
        print("\n###", gname, f"({len(rows_)})")
        for _, r in rows_.head(2).iterrows():
            print(f"  - [{r.source}] {r['item']}\n      {r.get('why', '')}")
errors
""")

md("## 7. Conclusions")
code(r"""
print("RETRIEVAL (hit rate, 39 questions)"); display(retrieval_table)
if graded.exists(): print("RAG ANSWERS (correct by hand)"); display(qa_table)
if agent_rows: print("AGENT (22 tasks)"); display(agent_table)
""")
concl = Path(__file__).with_name("conclusions.md")
md(concl.read_text(encoding="utf8") if concl.exists() else "(write conclusions in eval/conclusions.md and regenerate)")

nb["cells"] = C
nb["metadata"]["kernelspec"] = {"name": "python3", "display_name": "Python 3", "language": "python"}
nbf.write(nb, "evaluation.ipynb")
print("evaluation.ipynb written")
