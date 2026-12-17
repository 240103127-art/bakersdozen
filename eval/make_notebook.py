"""Generates evaluation.ipynb (kept as a script so the notebook is easy to regenerate)."""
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
(hall schedule, events, attendance), plus formations and music examples.

**Data.**
* `backend/knowledge_base/` — our document collection (markdown, one file per document).
* `eval/rag_test_questions.csv` — test questions, each with a reference answer and the document that contains it.
* `eval/agent_test_tasks.json` — 20 agent tasks with what a correct result looks like; 10 of them need 2+ tools.
* `eval/seed_eval_db.py` — a fixed club database (date frozen to 2027-03-10) so the agent results are reproducible.

The test questions/tasks were written **before** tuning and are used **once** at the end. Tune prompts on your own dev questions.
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
tasks = json.load(open(EVAL / "agent_test_tasks.json"))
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
if HAS_LLM:
    llm = get_llm()
    out = []
    for _, r in questions.iterrows():
        for s in qa_setups:
            try:
                res = rag_qa.answer(r.question, llm, retriever_kb, mode=s, k=3)
            except Exception as e:
                res = {"answer": f"ERROR {e}", "retrieved": []}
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
if HAS_LLM:
    llm = get_llm()
    for mode in ["no_tools", "no_check", "full"]:
        graph = build_graph(mode, llm=llm)
        for t in tasks:
            t0 = time.time()
            try:
                res = run([{"role": "user", "content": t["task"]}], graph=graph)
            except Exception as e:
                res = {"answer": f"CRASH {type(e).__name__}: {e}", "trace": [], "llm_calls": None, "steps": None}
            text_ok, tools_ok, called = auto_check(t, res)
            ok = text_ok and (tools_ok or mode == "no_tools")
            agent_rows.append({"setup": mode, "id": t["id"], "task": t["task"], "expected": t["expected"], "answer": res["answer"],
                               "tools_called": ",".join(called), "auto_ok": ok, "steps": res.get("steps"),
                               "llm_calls": res.get("llm_calls"), "sec": round(time.time() - t0, 1), "solved_manual": ""})
            traces[(mode, t["id"])] = res
            time.sleep(0.5)
    agent_df = pd.DataFrame(agent_rows)
    agent_df.to_csv(EVAL / "agent_results.csv", index=False)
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
""")

md("## 5. Full traces for 3 tasks (one failed)")
code(r"""
if agent_rows:
    full = agent_df[agent_df.setup == "full"]
    failed = list(full[~full.auto_ok].id)
    passed = list(full[full.auto_ok].id)
    pick = passed[:2] + failed[:1] if failed else passed[:3]
    saved = {tid: traces[("full", tid)] for tid in pick}
    json.dump(saved, open(EVAL / "agent_traces.json", "w"), indent=1, ensure_ascii=False, default=str)
    for tid, res in saved.items():
        task = next(t for t in tasks if t["id"] == tid)
        print("=" * 90, f"\n{tid} {'FAILED' if tid in failed else 'OK'}: {task['task']}\nexpected: {task['expected']}")
        for step in res["trace"]:
            if step["type"] == "call": print(f"  -> {step['tool']}({step['args']})")
            elif step["type"] == "result": print(f"  <- {step['tool']}: {step['content'][:300]}")
            else: print(f"  ~~ {step['content']}")
        print("answer:", res["answer"])
""")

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
errors.to_csv(EVAL / "errors_to_group.csv", index=False)
print(len(errors), "errors collected -> fill the 'group' column in errors_to_group.csv")
errors.head(25)
""")

md("""
## 7. Conclusions (fill in with your numbers)
* Best retriever: … hit@3 = … vs BM25 … (Δ = …).
* RAG vs LLM alone: accuracy … vs … on … questions.
* Agent: full agent solved … / 20 vs … / 20 without self-check and … / 20 without tools; the self-check costs … extra LLM calls per task.
  If the difference is only 1-2 tasks, say it is too small to call it better and show which tasks changed.
* Next steps: …
""")

nb["cells"] = C
nb["metadata"]["kernelspec"] = {"name": "python3", "display_name": "Python 3", "language": "python"}
nbf.write(nb, "evaluation.ipynb")
print("evaluation.ipynb written")
