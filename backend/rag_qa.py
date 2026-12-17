"""Plain RAG question answering (track E setups): LLM alone vs retrieval + LLM."""
from langchain_core.messages import HumanMessage, SystemMessage

from rag import Retriever

SYS_RAG = ("You answer questions for the Baker's Dozen dance club using ONLY the passages given. "
           "If the passages do not contain the answer, say you don't know. Answer in 1-3 sentences "
           "and end with the source ids in brackets, e.g. [stage_directions].")
SYS_LLM = "You answer questions for the Baker's Dozen dance club at SDU. Answer in 1-3 sentences."


def answer(question: str, llm, retriever: Retriever | None = None, mode: str = "llm_only", k: int = 3) -> dict:
    if mode == "llm_only" or retriever is None:
        resp = llm.invoke([SystemMessage(SYS_LLM), HumanMessage(question)])
        return {"answer": resp.content, "retrieved": []}
    hits = retriever.search(question, k=k, mode=mode)
    ctx = "\n\n".join(f"[{h['doc_id']}] {h['text']}" for h in hits) or "(no passages found)"
    resp = llm.invoke([SystemMessage(SYS_RAG), HumanMessage(f"Passages:\n{ctx}\n\nQuestion: {question}")])
    return {"answer": resp.content, "retrieved": [h["doc_id"] for h in hits]}
