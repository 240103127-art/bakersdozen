"""Builds slides/bakers_dozen_canva.pptx: the same 10 slides and numbers as make_slides.py,
restyled after the cherry presentation template (rounded cards, arch frames, scalloped edges)
in the site's own palette, with the site logo and the Dozen girls.
Every element is a plain shape, text box or picture, so Canva imports it as editable layers.
Run from the project root:  backend\\.venv\\Scripts\\python.exe eval\\make_slides_canva.py
"""
import math
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE

C = lambda h: RGBColor.from_string(h)
INK, PANEL, RED, DARK, YEL, CREAM, TINT, MUTED = (C(x) for x in ("070707", "181818", "E10600", "8D0801", "FFD60A", "F4F1EA", "F6D5CF", "6E6A66"))
HEAD, BODY = "Barlow Condensed", "Barlow"
A = "frontend/assets/"
W, H = 13.333, 7.5

prs = Presentation(); prs.slide_width, prs.slide_height = Inches(W), Inches(H)
BLANK = prs.slide_layouts[6]
warnings = []


def fit(label, t, size, w, h, factor):
    lines = sum(max(1, math.ceil(len(p) * size * factor / 72 / w)) for p in t)
    need = lines * size * 1.25 / 72 + (len(t) - 1) * 8 / 72
    if need > h + 0.02:
        warnings.append(f"{label!r}: needs ~{need:.2f}in, box {h}in")


def bg(s, color):
    f = s.background.fill; f.solid(); f.fore_color.rgb = color


def text(s, x, y, w, h, t, size=16, color=INK, bold=False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, font=BODY, name="text", gap=8):
    tb = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h)); tb.name = name
    tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    paras = t if isinstance(t, list) else [t]
    fit(name + ":" + paras[0][:24], paras, size, w, h, 0.46 if font == HEAD else 0.52)
    for i, p in enumerate(paras):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = align; para.space_after = Pt(gap)
        r = para.add_run(); r.text = p; r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = color; r.font.name = font
    return tb


def shape(s, kind, x, y, w, h, fill, adj=None, name="shape"):
    sh = s.shapes.add_shape(kind, Inches(x), Inches(y), Inches(w), Inches(h)); sh.name = name
    if adj is not None: sh.adjustments[0] = adj
    sh.fill.solid(); sh.fill.fore_color.rgb = fill; sh.line.fill.background(); sh.shadow.inherit = False
    return sh


def card(s, x, y, w, h, fill=RED, adj=0.08, name="card"):
    return shape(s, MSO_SHAPE.ROUNDED_RECTANGLE, x, y, w, h, fill, adj, name)


def pill(s, x, y, w, h, fill, name="pill"):
    return shape(s, MSO_SHAPE.ROUNDED_RECTANGLE, x, y, w, h, fill, 0.5, name)


def circle(s, x, y, d, fill, label=None, size=18, color=CREAM, name="circle", font=HEAD):
    c = shape(s, MSO_SHAPE.OVAL, x, y, d, d, fill, name=name)
    if label:
        tf = c.text_frame; tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
        r = p.add_run(); r.text = label; r.font.size = Pt(size); r.font.bold = True; r.font.color.rgb = color; r.font.name = font
    return c


def arch(s, x, y, w, h, fill, name="arch"):
    return shape(s, MSO_SHAPE.ROUND_2_SAME_RECTANGLE, x, y, w, h, fill, 0.5, name)


def scallop(s, y_top, fill, r=0.25, name="scallop"):
    """Band from y_top to the slide bottom with a row of half circles on its top edge."""
    shape(s, MSO_SHAPE.RECTANGLE, 0, y_top, W, H - y_top, fill, name=name + " band")
    n = int(W / (2 * r * 0.92)) + 2
    for i in range(n):
        shape(s, MSO_SHAPE.OVAL, i * 2 * r * 0.92 - r, y_top - r, 2 * r, 2 * r, fill, name=name + " bump")


def pic(s, f, x, y, w=None, h=None, name="picture"):
    p = s.shapes.add_picture(A + f, Inches(x), Inches(y), Inches(w) if w else None, Inches(h) if h else None); p.name = name
    return p


def badge(s, dark=False):
    """The site logo on a black disc, top right of every content slide."""
    if not dark: circle(s, 11.95, 0.4, 0.95, INK, name="logo disc")
    pic(s, "logo.png", 11.98 if not dark else 11.9, 0.43 if not dark else 0.4, w=0.89 if not dark else 1.0, name="logo")


def title(s, t, color=DARK, x=0.7, y=0.3, w=10.9, h=1.45, size=44):
    text(s, x, y, w, h, t, size=size, color=color, bold=True, anchor=MSO_ANCHOR.MIDDLE, font=HEAD, name="Title")


def notes(s, t): s.notes_slide.notes_text_frame.text = t


# ---------------------------------------------------------------- 1 title
s = prs.slides.add_slide(BLANK); bg(s, INK)
card(s, 7.6, 0.55, 5.1, 5.6, PANEL, 0.06, "logo panel")
pic(s, "logo.png", 7.75, 0.62, w=4.8, name="logo")
text(s, 0.8, 1.45, 6.7, 2.7, ["Baker's Dozen", "assistant"], size=68, color=CREAM, bold=True, font=HEAD, name="Title", gap=0)
text(s, 0.8, 4.3, 6.4, 1.2, "A RAG + tool-using agent for an SDU dance club, tested on 39 questions and 22 tasks", size=22, color=YEL, name="Subtitle")
scallop(s, 6.55, RED)
pill(s, 0.8, 6.82, 6.2, 0.5, CREAM, "course pill")
text(s, 0.8, 6.82, 6.2, 0.5, "INF 376 NLP final project  |  Track E (RAG) and F (agent)", size=14, color=INK, bold=True, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, name="Course")
notes(s, "Say what it is in one sentence: a website for our dance club with a chat assistant that answers from our own documents and from the club database.")

# ---------------------------------------------------------------- 2 task
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
title(s, "The task", w=7.4)
text(s, 0.7, 1.7, 7.2, 1.45, "Answer club members from our own data, in plain language: rehearsal times, performances, attendance, formations, music and club rules. In English, Russian or Kazakh.", size=18, color=INK, name="intro")
rows = [("1", "9 tools", "8 ours (documents, events, attendance, formations, tasks, rehearsals, performances, members) and 1 external: Spotify"),
        ("2", "A graph with a loop", "agent, tools, agent again, plus a self-check node that can send the answer back"),
        ("3", "Tool errors handled", "every tool returns an ERROR text instead of crashing")]
for i, (n, h, d) in enumerate(rows):
    y = 3.3 + i * 1.28
    pill(s, 0.7, y, 7.2, 1.12, TINT, "row")
    circle(s, 0.82, y + 0.14, 0.84, RED, n, 26, name="row number")
    text(s, 1.85, y + 0.1, 5.9, 0.4, h, size=22, color=DARK, bold=True, font=HEAD, name="row title", gap=0)
    text(s, 1.85, y + 0.5, 5.9, 0.6, d, size=13, color=INK, name="row text")
arch(s, 8.55, 1.75, 4.1, 5.0, RED, "arch panel")
pic(s, "girls-wave.png", 8.7, 3.0, w=3.8, name="Dozen girls")
text(s, 8.55, 2.0, 4.1, 0.9, "The Dozen girls", size=32, color=YEL, bold=True, align=PP_ALIGN.CENTER, font=HEAD, name="mascot label")
badge(s)
notes(s, "Both tracks use one system. RAG is the search_club_docs tool; the agent decides when to call it and when to use the database tools.")

# ---------------------------------------------------------------- 3 data
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
text(s, 0.7, 1.2, 4.9, 2.6, ["Data: written by us,", "tested once"], size=46, color=DARK, bold=True, font=HEAD, name="Title", gap=0)
text(s, 0.7, 3.95, 4.9, 2.6, ["Test-set rule: the questions and tasks were written before the first run and used once. No prompt was tuned on them.",
                              "Baselines: the same LLM without retrieval (RAG) and without tools (agent). Model: GPT-4o mini."], size=16, color=INK, name="data notes")
items = [("60", "club documents", "about 130 words each: rules, styles, formations, music, history"),
         ("39", "RAG test questions", "each with a reference answer and its source document"),
         ("22", "agent tasks", "11 of them need two or more tools"),
         ("13", "members in a frozen database", "3 events, 8 rehearsals, date fixed to 10 March 2027")]
for i, (n, h, d) in enumerate(items):
    y = 1.5 + i * 1.22
    pill(s, 6.0, y, 6.65, 1.06, TINT, "row")
    circle(s, 6.1, y + 0.1, 0.86, RED, n, 24, name="row number")
    text(s, 7.2, y + 0.1, 5.3, 0.4, h, size=21, color=DARK, bold=True, font=HEAD, name="row title", gap=0)
    text(s, 7.2, y + 0.52, 5.3, 0.5, d, size=13, color=INK, name="row text")
scallop(s, 6.75, RED)
badge(s)
notes(s, "Be honest that we wrote the questions ourselves and that the collection is small, so one question moves a score by 2.5 points.")

# ---------------------------------------------------------------- 4 retrieval
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
title(s, "Keyword search found the right document most often", size=40)
res = [("TF-IDF", "0.97", "hit@1 0.87 | hit@5 0.97"), ("BM25", "0.97", "hit@1 0.87 | hit@5 0.97"),
       ("Hybrid", "0.92", "hit@1 0.82 | hit@5 0.97"), ("Embeddings", "0.85", "hit@1 0.77 | hit@5 0.90")]
for i, (n, v, d) in enumerate(res):
    x = 0.7 + i * 3.02
    card(s, x, 1.95, 2.8, 3.25, RED if n != "Embeddings" else DARK, 0.1, "result card")
    circle(s, x + 0.9, 2.2, 1.0, CREAM, "@3", 24, RED, name="result badge")
    text(s, x, 3.3, 2.8, 1.0, v, size=56, color=CREAM, bold=True, align=PP_ALIGN.CENTER, font=HEAD, name="result value", gap=0)
    text(s, x, 4.2, 2.8, 0.4, n, size=22, color=YEL, bold=True, align=PP_ALIGN.CENTER, font=HEAD, name="result name", gap=0)
    text(s, x + 0.15, 4.65, 2.5, 0.4, d, size=12, color=CREAM, align=PP_ALIGN.CENTER, name="result detail")
pill(s, 0.7, 5.55, 11.9, 1.0, TINT, "note")
text(s, 1.0, 5.55, 11.3, 1.0, "Embeddings did not beat BM25: our questions reuse words from the documents. They were also far slower (75 s against under 1 s for 39 queries).", size=16, color=INK, anchor=MSO_ANCHOR.MIDDLE, name="retrieval note")
scallop(s, 6.95, RED, 0.2)
badge(s)
notes(s, "This is the baseline comparison the course asks for: TF-IDF, BM25 and embeddings. The surprise is that the dense model lost; we say why but we do not claim it is worse in general. Big number is hit@3 on 39 questions.")

# ---------------------------------------------------------------- 5 rag vs llm
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
text(s, 0.7, 0.9, 5.2, 3.0, ["Retrieval lifts", "correctness from", "0.37 to 0.96"], size=50, color=DARK, bold=True, font=HEAD, name="Title", gap=0)
text(s, 0.7, 4.1, 5.0, 2.4, ["Alone, the LLM invents club facts: a board with a President and a Treasurer, a founding year of 2010.",
                               "With retrieval the same model cites the right document. BM25 vs embeddings (0.96 vs 0.90) is 2.5 questions: too close to rank."], size=16, color=INK, name="qa notes")
card(s, 6.2, 1.2, 6.45, 5.0, RED, 0.06, "chart card")
bars = [("LLM alone", 0.372, "0.37"), ("RAG + embeddings", 0.897, "0.90"), ("RAG + BM25", 0.962, "0.96")]
for i, (n, v, lab) in enumerate(bars):
    y = 1.55 + i * 1.5
    text(s, 6.6, y, 5.6, 0.4, n, size=22, color=CREAM, bold=True, font=HEAD, name="bar label", gap=0)
    pill(s, 6.6, y + 0.5, 5.65, 0.5, DARK, "bar track")
    pill(s, 6.6, y + 0.5, 5.65 * v, 0.5, YEL if i == 2 else CREAM, "bar")
    text(s, 6.6, y + 0.5, 5.4, 0.5, lab, size=20, color=INK, bold=True, align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE, font=HEAD, name="bar value", gap=0)
text(s, 6.2, 6.4, 6.45, 0.6, "Score: 1 correct, 0.5 partly, 0 wrong, 39 questions. Graded by Claude against the references; the team should spot-check.", size=12, color=MUTED, name="grading note")
badge(s)
notes(s, "Correctness was checked by reading each answer against the reference. 117 answers. Be upfront that the grader was an AI assistant and that a human spot-check is still needed.")

# ---------------------------------------------------------------- 6 agent
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
title(s, "Agent: 17 of 22 solved; self-check adds cost, not accuracy", size=40)
setups = [("No tools", "4", "auto check 1 / 22", "1.00 steps | 1.00 LLM calls", PANEL),
          ("No self-check", "18", "auto check 14 / 22", "3.00 steps | 2.00 LLM calls", RED),
          ("Full agent", "17", "auto check 13 / 22", "4.55 steps | 3.36 LLM calls", DARK)]
for i, (n, v, a, d, col) in enumerate(setups):
    x = 0.7 + i * 4.03
    card(s, x, 1.85, 3.85, 3.55, col, 0.08, "setup card")
    text(s, x, 2.05, 3.85, 0.5, n, size=26, color=YEL, bold=True, align=PP_ALIGN.CENTER, font=HEAD, name="setup name", gap=0)
    text(s, x, 2.6, 3.85, 1.2, v + " / 22", size=64, color=CREAM, bold=True, align=PP_ALIGN.CENTER, font=HEAD, name="setup value", gap=0)
    text(s, x, 3.85, 3.85, 0.4, "solved by hand", size=14, color=CREAM, align=PP_ALIGN.CENTER, name="setup label")
    text(s, x, 4.5, 3.85, 0.35, a, size=13, color=CREAM, align=PP_ALIGN.CENTER, name="setup auto")
    text(s, x, 4.85, 3.85, 0.35, d, size=13, color=CREAM, align=PP_ALIGN.CENTER, name="setup cost")
pill(s, 0.7, 5.7, 11.9, 1.0, TINT, "note")
text(s, 1.0, 5.7, 11.3, 1.0, "Tools are what matter: 4 vs 17-18 solved. The self-check fixed no task and broke one (t13), at 1.4 extra LLM calls per task: no evidence it helps.", size=16, color=INK, anchor=MSO_ANCHOR.MIDDLE, name="agent note")
badge(s)
notes(s, "Three setups, same LLM, same 22 tasks. The no-tools baseline mostly refuses because our prompt keeps it in the club's scope, so it is a harsh baseline. The auto check and the hand verdict differ on 4 tasks.")

# ---------------------------------------------------------------- 7 failed trace
s = prs.slides.add_slide(BLANK); bg(s, INK)
title(s, "Failed trace: a false critique overwrote a correct answer", color=CREAM, size=38)
text(s, 0.7, 1.75, 11.0, 0.4, "Task t13: \"Who is NOT performing at the Phonk Intro, and what are their attendance rates?\"", size=15, color=YEL, name="task")
steps = [("1  Tools", "get_upcoming_events + get_attendance", "Right data: Inkar 0%, Madina 80%, Meruyert 100%", PANEL),
         ("2  Answer", "All three people with correct rates", "Correct. The no-check agent stops here", PANEL),
         ("3  Self-check", "Says Madina's rate is wrong", "False alarm: the tool output shows 80%", RED),
         ("4  Rewrite", "\"You're right!\" Only Inkar is left", "2 of 3 people lost; 7 LLM calls instead of 3", DARK)]
for i, (h, d, r, col) in enumerate(steps):
    x = 0.7 + i * 3.02
    card(s, x, 2.3, 2.8, 3.0, col, 0.08, "step card")
    text(s, x + 0.22, 2.5, 2.4, 0.5, h, size=26, color=YEL, bold=True, font=HEAD, name="step title", gap=0)
    text(s, x + 0.22, 3.1, 2.4, 1.0, d, size=15, color=CREAM, bold=True, name="step text")
    text(s, x + 0.22, 4.15, 2.4, 1.1, r, size=13, color=CREAM, name="step result")
pill(s, 0.7, 5.6, 11.9, 1.25, TINT, "why")
text(s, 1.05, 5.6, 11.2, 1.25, "The critic went wrong, not the tools: it sees the same tool text and can be confidently wrong. Fix: accept a critique only if it quotes a tool line that really supports it.", size=15, color=INK, anchor=MSO_ANCHOR.MIDDLE, name="why text")
badge(s, dark=True)
notes(s, "Full traces for three tasks (two solved, this one failed) are in section 5 of the notebook, and the explanation is repeated there.")

# ---------------------------------------------------------------- 8 errors
s = prs.slides.add_slide(BLANK); bg(s, CREAM)
title(s, "Main errors: 53 listed, in 11 groups", w=10.9)
groups = [("33", "LLM alone guesses", "16 invented facts, 17 right idea with wrong details"),
          ("11", "RAG: wrong or missing retrieval", "3 misses at hit@3, 3 embedding answers of \"I don't know\", 2 nearby document, 3 BM25 with a detail off"),
          ("5", "Agent: real mistakes", "gave up on an empty result, skipped the documents (2), misread a tool output, wrong critic"),
          ("4", "Auto-check too strict", "answer fine for the user, but an expected tool was not called")]
for i, (n, h, d) in enumerate(groups):
    y = 1.75 + i * 1.18
    pill(s, 0.7, y, 11.9, 1.02, TINT, "row")
    circle(s, 0.8, y + 0.08, 0.86, RED, n, 28, name="count")
    text(s, 1.95, y + 0.08, 10.4, 0.4, h, size=22, color=DARK, bold=True, font=HEAD, name="group title", gap=0)
    text(s, 1.95, y + 0.5, 10.4, 0.5, d, size=13, color=INK, name="group text")
text(s, 0.7, 6.6, 11.9, 0.4, "The best system (RAG with BM25) made only 4 errors, so the list adds the weaker setups, each labelled by its source.", size=12, color=MUTED, name="honesty note")
scallop(s, 7.05, RED, 0.2)
badge(s)
notes(s, "The course asks for at least 20 errors of the best system. The best system has fewer than that, so we say so and add the other setups' errors, labelled. Examples per group are in section 6 of the notebook.")

# ---------------------------------------------------------------- 9 conclusions
s = prs.slides.add_slide(BLANK); bg(s, DARK)
text(s, 0.7, 0.8, 5.0, 1.2, "Conclusions", size=60, color=CREAM, bold=True, font=HEAD, name="Title", gap=0)
text(s, 0.7, 2.3, 4.9, 3.6, ["Limits: small test sets (one item = 2.5 to 4.5 points), questions written by us, one run, AI-graded correctness, a harsh no-tools baseline, and the tool-error path was not exercised.",
                              "Next: critic must quote the tool line; search documents for permission questions; BM25 first, embeddings to re-rank."], size=15, color=CREAM, name="limits")
pts = [("Retrieval beats memory", "RAG 0.96 vs 0.37 for the LLM alone on club facts"),
       ("Simple retrieval was enough", "BM25 hit@3 0.974; embeddings 0.846 on our questions"),
       ("Tools make the agent", "17-18 of 22 solved with tools, 1-4 without"),
       ("The self-check did not pay off", "No task fixed, one broken, +1.4 LLM calls per task")]
for i, (h, d) in enumerate(pts):
    y = 0.8 + i * 1.4
    pill(s, 6.1, y, 6.55, 1.2, TINT, "row")
    circle(s, 6.22, y + 0.15, 0.9, RED, "\u2713", 28, CREAM, name="check", font="Arial")
    text(s, 7.3, y + 0.15, 5.2, 0.45, h, size=22, color=DARK, bold=True, font=HEAD, name="point title", gap=0)
    text(s, 7.3, y + 0.62, 5.2, 0.5, d, size=13, color=INK, name="point text")
scallop(s, 6.75, TINT)
circle(s, 0.7, 6.82, 0.6, INK, name="logo disc")
pic(s, "logo.png", 0.72, 6.84, w=0.56, name="logo")
notes(s, "Every claim here has a number on a previous slide. Lead with what did not work (embeddings, self-check): it is the more interesting finding.")

# ---------------------------------------------------------------- 10 demo
s = prs.slides.add_slide(BLANK); bg(s, INK)
card(s, 0.7, 0.7, 11.9, 6.1, RED, 0.06, "demo card")
text(s, 1.1, 1.0, 7.4, 0.9, "Live demo: three inputs", size=48, color=CREAM, bold=True, font=HEAD, name="Title", gap=0)
demo = [("\"When is our next performance and where?\"", "get_upcoming_events: Nauryz Savage Set, 21 March 17:00, SDU Main Hall"),
        ("\"Why is the club called Baker's Dozen?\"", "search_club_docs: 13 loaves, medieval bakers, one more than expected"),
        ("\"What arrangement can we do for 13 people? Show it.\"", "suggest_formation: a drawn formation, a spot for each of the 13")]
for i, (q, a) in enumerate(demo):
    y = 2.1 + i * 1.3
    pill(s, 1.1, y, 7.6, 1.1, CREAM, "demo row")
    text(s, 1.4, y + 0.12, 7.1, 0.4, q, size=18, color=DARK, bold=True, font=HEAD, name="demo input", gap=0)
    text(s, 1.4, y + 0.55, 7.1, 0.5, a, size=12, color=INK, name="demo output")
pic(s, "girls-wink.png", 8.95, 2.2, w=3.5, name="Dozen girls")
text(s, 8.95, 5.55, 3.5, 0.9, "Thank you!", size=40, color=YEL, bold=True, align=PP_ALIGN.CENTER, font=HEAD, name="Thanks")
text(s, 1.1, 6.05, 7.6, 0.5, "Also in Russian and Kazakh: the assistant answers in the language of the site.", size=13, color=CREAM, name="languages")
notes(s, "Run these on the site at localhost:8000 (log in first). The third input shows the formation drawn on the canvas.")

prs.save("eval/slides/bakers_dozen_canva.pptx")
print("saved", len(prs.slides._sldIdLst), "slides")
for w in warnings: print("FIT WARNING", w)
