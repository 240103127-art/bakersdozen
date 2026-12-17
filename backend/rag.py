"""Retrieval over the club knowledge base.

Documents = markdown files in knowledge_base/ plus live club content from the database
(history entries, style briefs, events). Each document is split into passages; retrieval
returns passages with their source document id, so hit@k can be measured per document.

Retrieval modes (for the evaluation table):
  tfidf  - TF-IDF cosine similarity
  bm25   - Okapi BM25 (rank_bm25)
  embed  - dense embeddings (sentence-transformers, multilingual model)
  hybrid - reciprocal-rank fusion of bm25 + embed
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np

KB_DIR = Path(os.getenv("KB_DIR", Path(__file__).parent / "knowledge_base"))
EMBED_MODEL = os.getenv("EMBED_MODEL", "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2")

STOP = set("""a an the and or of to in on at for is are was were be been it this that with as by from
what which who whom how when where why do does did can could should would will we our you your i me my
они это что как где когда и в на с по для из у о не""".split())


def tokenize(text: str) -> list[str]:
    return [t for t in re.findall(r"[\w']+", text.lower()) if t not in STOP and len(t) > 1]


@dataclass
class Passage:
    doc_id: str
    title: str
    text: str


def split_passages(doc_id: str, title: str, body: str, max_words: int = 140) -> list[Passage]:
    paras = [p.strip() for p in re.split(r"\n\s*\n", body) if p.strip() and not p.startswith("# ")]
    out, buf = [], []
    for p in paras:
        words = p.split()
        while words:
            room = max_words - len(buf)
            buf += words[:room]
            words = words[room:]
            if len(buf) >= max_words:
                out.append(Passage(doc_id, title, " ".join(buf)))
                buf = []
    if buf:
        out.append(Passage(doc_id, title, " ".join(buf)))
    return out


def load_kb_documents(kb_dir: Path = KB_DIR) -> list[tuple[str, str, str]]:
    docs = []
    for f in sorted(kb_dir.glob("*.md")):
        text = f.read_text(encoding="utf-8")
        m = re.match(r"#\s*(.+)", text)
        docs.append((f.stem, m.group(1).strip() if m else f.stem, text))
    return docs


def load_db_documents() -> list[tuple[str, str, str]]:
    """Live club content, so the assistant can answer about history and briefs written on the site."""
    try:
        import club
    except Exception:
        return []
    docs = []
    for h in club.history_entries():
        docs.append((f"history_{h['id']}", f"Club history: {h['title']}",
                     f"Club history ({h['year']}): {h['title']}.\n\n{h['body']}"))
    for s in club.style_briefs():
        tracks = "; ".join(f"{t.get('name')} by {t.get('artists')}" for t in s["tracks"]) or "none chosen yet"
        docs.append((f"style_brief_{s['id']}", f"Style brief: {s['title']}",
                     f"Style brief '{s['title']}' for performance {s.get('event_performance') or 'not linked'}. "
                     f"Style: {s['style']}. Genre: {s.get('genre') or '-'}.\n\n{s.get('description') or ''}\n\n"
                     f"Chosen tracks: {tracks}"))
    return docs


class Retriever:
    def __init__(self, documents: list[tuple[str, str, str]], mode: str = "auto"):
        self.passages: list[Passage] = []
        for doc_id, title, body in documents:
            self.passages += split_passages(doc_id, title, body)
        self.titles = {d[0]: d[1] for d in documents}
        self.tokens = [tokenize(p.title + " " + p.text) for p in self.passages]
        self._bm25 = self._tfidf = self._emb = None
        self._embedder = None
        if mode == "auto":
            mode = "hybrid" if embeddings_available() else "bm25"
        self.mode = mode

    # ---- individual scorers ----
    def _scores_bm25(self, query: str) -> np.ndarray:
        if self._bm25 is None:
            from rank_bm25 import BM25Okapi
            self._bm25 = BM25Okapi(self.tokens)
        return np.asarray(self._bm25.get_scores(tokenize(query)))

    def _scores_tfidf(self, query: str) -> np.ndarray:
        if self._tfidf is None:
            from sklearn.feature_extraction.text import TfidfVectorizer
            vec = TfidfVectorizer(tokenizer=tokenize, lowercase=False, token_pattern=None, sublinear_tf=True)
            mat = vec.fit_transform([p.title + " " + p.text for p in self.passages])
            self._tfidf = (vec, mat)
        vec, mat = self._tfidf
        return (mat @ vec.transform([query]).T).toarray().ravel()

    def _scores_embed(self, query: str) -> np.ndarray:
        if self._emb is None:
            self._embedder = get_embedder()
            self._emb = self._embedder.encode(
                [p.title + ". " + p.text for p in self.passages], normalize_embeddings=True,
                batch_size=32, show_progress_bar=False)
        q = self._embedder.encode([query], normalize_embeddings=True)[0]
        return self._emb @ q

    def scores(self, query: str, mode: str | None = None) -> np.ndarray:
        mode = mode or self.mode
        if mode == "bm25":
            return self._scores_bm25(query)
        if mode == "tfidf":
            return self._scores_tfidf(query)
        if mode == "embed":
            return self._scores_embed(query)
        if mode == "hybrid":  # reciprocal rank fusion
            fused = np.zeros(len(self.passages))
            for m in ("bm25", "embed"):
                ranks = np.argsort(-self.scores(query, m))
                fused[ranks] += 1.0 / (60 + np.arange(1, len(ranks) + 1))
            return fused
        raise ValueError(f"unknown mode {mode}")

    def search(self, query: str, k: int = 4, mode: str | None = None) -> list[dict]:
        if not query or not query.strip():
            return []
        s = self.scores(query, mode)
        order = np.argsort(-s)
        out, seen = [], set()
        for i in order:
            p = self.passages[i]
            if s[i] <= 0 and (mode or self.mode) in ("bm25", "tfidf"):
                break
            out.append({"doc_id": p.doc_id, "title": p.title, "text": p.text, "score": float(s[i])})
            seen.add(p.doc_id)
            if len(out) >= k:
                break
        return out

    def search_docs(self, query: str, k: int = 5, mode: str | None = None) -> list[str]:
        """Unique document ids in rank order (for hit@k)."""
        s = self.scores(query, mode)
        ids = []
        for i in np.argsort(-s):
            d = self.passages[i].doc_id
            if d not in ids:
                ids.append(d)
            if len(ids) >= k:
                break
        return ids


_embedder_cache = {}


def embeddings_available() -> bool:
    if os.getenv("DISABLE_EMBEDDINGS") == "1":
        return False
    try:
        import sentence_transformers  # noqa: F401
        return True
    except Exception:
        return False


def get_embedder():
    if EMBED_MODEL not in _embedder_cache:
        from sentence_transformers import SentenceTransformer
        _embedder_cache[EMBED_MODEL] = SentenceTransformer(EMBED_MODEL)
    return _embedder_cache[EMBED_MODEL]


_live: Retriever | None = None


def get_retriever(refresh: bool = False) -> Retriever:
    """Retriever used by the website (knowledge base + live DB content)."""
    global _live
    if _live is None or refresh:
        _live = Retriever(load_kb_documents() + load_db_documents(), mode=os.getenv("RAG_MODE", "auto"))
    return _live


def invalidate() -> None:
    global _live
    _live = None
