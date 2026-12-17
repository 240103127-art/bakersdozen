r"""LangGraph agent for the Baker's Dozen assistant (the two AI girls).

Graph:   START -> agent --(tool calls)--> tools --> agent  (loop)
                       \--(final answer)--> self_check --(ok / retries used)--> END
                                                       \--(problem found)--> agent (retry with feedback)

Three setups are available for evaluation:
  mode="no_tools"  baseline: the same LLM, no tools
  mode="no_check"  agent with tools, no self-check branch
  mode="full"      agent with tools and self-check loop
"""
from __future__ import annotations

import json
import os
from typing import Annotated, TypedDict

from langchain_core.messages import (AIMessage, AnyMessage, HumanMessage, SystemMessage,
                                     ToolMessage)
from langgraph.errors import GraphRecursionError
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode

import club
from agent.tools import ALL_TOOLS

MAX_CHECK_RETRIES = int(os.getenv("MAX_CHECK_RETRIES", "1"))


def get_llm():
    from langchain_openai import ChatOpenAI
    key = os.getenv("LLM_API_KEY")
    if not key:
        raise RuntimeError("LLM_API_KEY is not set. Add it to backend/.env (see .env.example).")
    return ChatOpenAI(
        api_key=key,
        base_url=os.getenv("LLM_BASE_URL", "https://api.groq.com/openai/v1"),
        model=os.getenv("LLM_MODEL", "llama-3.3-70b-versatile"),
        temperature=float(os.getenv("LLM_TEMPERATURE", "0.2")),
        timeout=60,
        max_retries=2,
    )


def system_prompt(with_tools: bool = True) -> str:
    t = club.today()
    ws, we = club.week_bounds()
    base = (
        "You are the two AI girls of Baker's Dozen, a dance club at SDU (Suleyman Demirel University). "
        "You talk as 'we', friendly, confident, a bit savage like the club vibe, short and clear. "
        "Answer in the language the user writes in (Kazakh, Russian or English).\n"
        f"Today is {t.isoformat()} ({t.strftime('%A')}). This week is {ws} to {we}. "
        "Club government = Head (adds members and events), Vice Head (sets the rehearsal schedule and makes the "
        "arrangements/formations), Coordinator (finds TikTok choreographies and gives them to members as tasks "
        "with deadlines). All three add performances.\n"
    )
    base += (
        "\nTalk scope:\n"
        "- Light friendly chat is welcome: mood, motivation, nerves before a show, dance tips, small talk about "
        "the club. Be warm and short. For these messages call NO tools at all: never mention events, rehearsals "
        "or the schedule unless the person asks about them (e.g. 'I'm nervous' or 'I feel unmotivated' -> "
        "just encourage them, nothing about the calendar).\n"
        "- Politely decline (one friendly sentence, then offer club help) homework, school or coding tasks, "
        "general facts and trivia, news, medical, legal, money or relationship advice, and anything harmful.\n"
        "- If someone sounds truly upset, hopeless or unsafe, answer with care, don't try to fix it yourself, "
        "and gently suggest talking to someone they trust, a friend, family or the SDU counselling service; "
        "no jokes, no club promotion.\n"
    )
    if not with_tools:
        return base + "Answer from your own knowledge."
    return base + (
        "Rules:\n"
        "- For live club facts (rehearsal schedule, events, attendance, performances) ALWAYS call a tool; "
        "the rehearsal schedule (day, time, place, what we work on) comes from get_rehearsals, a performance's "
        "video, song and formation from get_performances, and who is in the club and who holds which role "
        "(Head, Vice Head, Coordinator) from get_members; "
        "never guess dates, times, places or names.\n"
        "- For club knowledge, rules, history, dance styles and formation advice, call search_club_docs "
        "and base the answer on what it returns.\n"
        "- When someone asks for an arrangement/formation for N dancers, call suggest_formation "
        "(you may call it for 2-3 shapes) and explain where people stand. The website draws the stage for them.\n"
        "- For music examples of a genre, call search_music.\n"
        "- For dance tasks / TikToks to learn and deadlines, call get_tasks (use the asking member's name for 'my tasks').\n"
        "- If a tool returns ERROR or nothing, say so honestly, maybe try once with fixed input. "
        "If information is missing, say the government (Head, Vice Head, Coordinator) can add it on the site.\n"
        "- Keep answers under 150 words unless a list is needed."
    )


class AgentState(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
    llm_calls: int
    steps: int
    checks: int


CHECK_PROMPT = """You check an assistant's answer for a dance club. Look at the user's question,
the tool results and the draft answer. The answer is OK if it addresses the question and every
concrete fact in it (dates, times, places, names, numbers) is supported by the tool results.
If the question needs live club data (rehearsals, events, attendance) and no tool was called, it is NOT OK.
Friendly chat (mood, motivation, nerves, dance tips) needs no tool: do not ask for one, and an answer that
brings up the schedule or events nobody asked about is NOT OK. A polite refusal of homework or general
facts is OK as it is.
Reply only with JSON: {"ok": true} or {"ok": false, "feedback": "what to fix, which tool to call"}"""


def build_graph(mode: str = "full", llm=None):
    llm = llm or get_llm()
    use_tools = mode != "no_tools"
    model = llm.bind_tools(ALL_TOOLS) if use_tools else llm
    sys_msg = SystemMessage(system_prompt(use_tools))

    def agent_node(state: AgentState):
        resp = model.invoke([sys_msg] + state["messages"])
        return {"messages": [resp], "llm_calls": state.get("llm_calls", 0) + 1,
                "steps": state.get("steps", 0) + 1}

    def self_check(state: AgentState):
        msgs = state["messages"]
        last_human = max(i for i, m in enumerate(msgs) if isinstance(m, HumanMessage)
                         and not str(m.content).startswith("[self-check]"))
        question = msgs[last_human].content
        tool_out = "\n".join(f"{m.name}: {str(m.content)[:1500]}" for m in msgs[last_human:]
                             if isinstance(m, ToolMessage)) or "(no tools called)"
        draft = msgs[-1].content
        verdict = llm.invoke([SystemMessage(CHECK_PROMPT), HumanMessage(
            f"Question: {question}\n\nTool results:\n{tool_out}\n\nDraft answer:\n{draft}")])
        update = {"llm_calls": state.get("llm_calls", 0) + 1, "steps": state.get("steps", 0) + 1,
                  "checks": state.get("checks", 0) + 1}
        try:
            txt = str(verdict.content)
            data = json.loads(txt[txt.find("{"): txt.rfind("}") + 1])
        except Exception:
            data = {"ok": True}
        if not data.get("ok", True) and state.get("checks", 0) < MAX_CHECK_RETRIES:
            update["messages"] = [HumanMessage(
                f"[self-check] Your previous answer has a problem: {data.get('feedback', 'unsupported facts')}. "
                "Fix it (call tools if needed) and give the corrected final answer.")]
        return update

    def route_agent(state: AgentState):
        last = state["messages"][-1]
        if use_tools and isinstance(last, AIMessage) and last.tool_calls:
            return "tools"
        return "self_check" if mode == "full" else END

    def route_check(state: AgentState):
        last = state["messages"][-1]
        return "agent" if isinstance(last, HumanMessage) and str(last.content).startswith("[self-check]") else END

    g = StateGraph(AgentState)
    g.add_node("agent", agent_node)
    if use_tools:
        tool_node = ToolNode(ALL_TOOLS, handle_tool_errors=True)

        def tools_node(state: AgentState):
            out = tool_node.invoke(state)
            return {**out, "steps": state.get("steps", 0) + 1}
        g.add_node("tools", tools_node)
        g.add_edge("tools", "agent")
    if mode == "full":
        g.add_node("self_check", self_check)
        g.add_conditional_edges("self_check", route_check, ["agent", END])
    g.add_edge(START, "agent")
    targets = (["tools"] if use_tools else []) + (["self_check"] if mode == "full" else []) + [END]
    g.add_conditional_edges("agent", route_agent, targets)
    return g.compile()


_graphs: dict[str, object] = {}


def run(history: list[dict], mode: str = "full", graph=None) -> dict:
    """history: [{"role": "user"|"assistant", "content": str}, ...] ending with the user message."""
    if graph is None:
        if mode not in _graphs:
            _graphs[mode] = build_graph(mode)
        graph = _graphs[mode]
    msgs: list[AnyMessage] = []
    for h in history[-12:]:
        if h.get("role") == "user":
            msgs.append(HumanMessage(h["content"]))
        elif h.get("role") == "assistant" and h.get("content"):
            msgs.append(AIMessage(h["content"]))
    start = len(msgs)
    try:
        state = graph.invoke({"messages": msgs, "llm_calls": 0, "steps": 0, "checks": 0},
                             config={"recursion_limit": 16})
    except GraphRecursionError:
        return {"answer": "We got stuck going in circles on that one. Try asking it a bit differently?",
                "trace": [], "attachments": [], "llm_calls": None, "steps": None, "error": "recursion_limit"}
    new = state["messages"][start:]
    trace, attachments = [], []
    for m in new:
        if isinstance(m, AIMessage) and m.tool_calls:
            for tc in m.tool_calls:
                trace.append({"type": "call", "tool": tc["name"], "args": tc["args"]})
        elif isinstance(m, ToolMessage):
            trace.append({"type": "result", "tool": m.name, "content": str(m.content)[:2000]})
            if getattr(m, "artifact", None):
                attachments.append(m.artifact)
        elif isinstance(m, HumanMessage) and str(m.content).startswith("[self-check]"):
            trace.append({"type": "self_check", "content": m.content})
    final = next((m for m in reversed(new) if isinstance(m, AIMessage) and not m.tool_calls), None)
    return {
        "answer": final.content if final else "Hmm, we have no answer for that.",
        "trace": trace,
        "attachments": attachments,
        "llm_calls": state.get("llm_calls"),
        "steps": state.get("steps"),
    }
