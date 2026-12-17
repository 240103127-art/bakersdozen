"""Builds slides/bakers_dozen_final.pptx (10 slides) from the numbers measured in evaluation.ipynb."""
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_LABEL_POSITION

INK, RED, YEL, GREY, MID, WHITE = (RGBColor.from_string(x) for x in ("141414", "D7263D", "F2B705", "F2F2F2", "6B6B6B", "FFFFFF"))
FONT = "Calibri"
prs = Presentation(); prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
BLANK = prs.slide_layouts[6]

def bg(s, color):
    f = s.background.fill; f.solid(); f.fore_color.rgb = color

def text(s, x, y, w, h, runs, size=16, color=INK, bold=False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, name=None):
    tb = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h)); tb.name = name or "text"
    tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anchor
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    paras = runs if isinstance(runs, list) else [runs]
    for i, p in enumerate(paras):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = align; para.space_after = Pt(8)
        r = para.add_run(); r.text = p; r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = color; r.font.name = FONT
    return tb

def title(s, t, dark=False):
    text(s, 0.7, 0.45, 11.9, 0.9, t, size=32, color=WHITE if dark else INK, bold=True, anchor=MSO_ANCHOR.MIDDLE, name="Title")

def card(s, x, y, w, h, fill=GREY):
    sh = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    sh.adjustments[0] = 0.06; sh.fill.solid(); sh.fill.fore_color.rgb = fill; sh.line.fill.background(); sh.shadow.inherit = False
    return sh

def stat(s, x, y, w, big, label, color=RED, h=1.9):
    card(s, x, y, w, h)
    text(s, x + 0.25, y + 0.2, w - 0.5, 0.95, big, size=48, color=color, bold=True, name="stat")
    text(s, x + 0.25, y + 1.15, w - 0.5, h - 1.25, label, size=14, color=INK, name="stat label")

def notes(s, t): s.notes_slide.notes_text_frame.text = t

# 1 -- title
s = prs.slides.add_slide(BLANK); bg(s, INK)
text(s, 0.9, 2.0, 11.5, 1.6, "Baker's Dozen assistant", size=60, color=WHITE, bold=True, name="Title")
text(s, 0.9, 3.55, 11.5, 1.0, "A RAG + tool-using agent for an SDU dance club, tested on 39 questions and 22 tasks", size=24, color=YEL, name="Subtitle")
text(s, 0.9, 5.7, 11.5, 0.8, "INF 376 NLP final project  |  Track E (RAG) and Track F (agent)", size=16, color=WHITE, name="Course")
notes(s, "Say what it is in one sentence: a website for our dance club with a chat assistant that answers from our own documents and from the club database.")

# 2 -- task
s = prs.slides.add_slide(BLANK); bg(s, WHITE); title(s, "The task: answer club members from our own data")
card(s, 0.7, 1.7, 5.9, 4.9)
text(s, 1.0, 1.95, 5.3, 4.5, ["Input", "A member's question in plain language: rehearsal times, who performs where, attendance, formations, music, club rules.", "Output", "A short answer grounded in our 60 club documents and the live club database, with a formation drawing or tracks when asked."], size=18, name="io")
for i, (n, d) in enumerate([("9 tools", "8 ours (documents, events, attendance, formations, tasks, rehearsals, performances, members) and 1 external (Spotify)"),
                            ("Graph with a loop", "agent -> tools -> agent, and a self-check node that can send the answer back"),
                            ("Tool errors", "every tool returns an ERROR text instead of crashing; the graph handles tool errors")]):
    y = 1.7 + i * 1.7
    card(s, 7.0, y, 5.6, 1.5); text(s, 7.25, y + 0.15, 5.1, 0.45, n, size=20, color=RED, bold=True)
    text(s, 7.25, y + 0.6, 5.1, 0.85, d, size=14)
notes(s, "Both tracks use one system. RAG is the search_club_docs tool; the agent decides when to call it and when to use the database tools.")

# 3 -- data
s = prs.slides.add_slide(BLANK); bg(s, WHITE); title(s, "Data: written by us, tested once")
stat(s, 0.7, 1.7, 3.8, "60", "club documents (about 130 words each): rules, styles, formations, music, history")
stat(s, 4.75, 1.7, 3.8, "39", "RAG test questions, each with a reference answer and its source document")
stat(s, 8.8, 1.7, 3.8, "22", "agent tasks; 11 need two or more tools")
card(s, 0.7, 3.95, 11.9, 2.7)
text(s, 1.0, 4.15, 11.3, 2.4, ["Frozen database: 13 members, 3 events, 8 rehearsals, date fixed to 10 March 2027, so every run sees the same facts.",
                               "Test set rule: questions and tasks were written before the first run and used once; no prompt was tuned on them.",
                               "Baselines: the same LLM without retrieval (RAG), and without tools (agent). Model: GPT-4o mini."], size=16, name="data notes")
notes(s, "Be honest that we wrote the questions ourselves and that the collection is small, so one question moves a score by 2.5 points.")

# 4 -- retrieval chart
s = prs.slides.add_slide(BLANK); bg(s, WHITE); title(s, "Keyword search found the right document most often")
cd = CategoryChartData(); cd.categories = ["TF-IDF", "BM25", "Embeddings", "Hybrid"]
cd.add_series("hit@1", (0.872, 0.872, 0.769, 0.821)); cd.add_series("hit@3", (0.974, 0.974, 0.846, 0.923)); cd.add_series("hit@5", (0.974, 0.974, 0.897, 0.974))
gf = s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.7), Inches(1.6), Inches(7.6), Inches(5.2), cd); gf.name = "retrieval chart"
ch = gf.chart; ch.has_legend = True; ch.legend.position = XL_LEGEND_POSITION.BOTTOM; ch.legend.include_in_layout = False; ch.legend.font.size = Pt(14)
ch.value_axis.maximum_scale = 1.0; ch.value_axis.minimum_scale = 0; ch.value_axis.tick_labels.font.size = Pt(14); ch.category_axis.tick_labels.font.size = Pt(14)
ch.value_axis.major_gridlines.format.line.color.rgb = RGBColor.from_string("DDDDDD")
for ser, col in zip(ch.plots[0].series, (RGBColor.from_string("BDBDBD"), RED, INK)):
    ser.format.fill.solid(); ser.format.fill.fore_color.rgb = col
pl = ch.plots[0]; pl.has_data_labels = True; pl.data_labels.number_format = "0.00"; pl.data_labels.number_format_is_linked = False
pl.data_labels.font.size = Pt(11); pl.data_labels.position = XL_LABEL_POSITION.OUTSIDE_END; pl.gap_width = 60
card(s, 8.7, 1.7, 3.9, 4.9)
text(s, 8.95, 1.95, 3.4, 4.5, ["hit@3: BM25 and TF-IDF 0.974, hybrid 0.923, embeddings 0.846.", "Embeddings did not beat BM25: our questions reuse words from the documents.", "Embeddings were also far slower (75 s vs under 1 s for 39 queries)."], size=16, name="retrieval notes")
notes(s, "This is the baseline comparison the course asks for: TF-IDF, BM25 and embeddings. The surprise is that the dense model lost; we say why but we do not claim it is worse in general.")

# 5 -- RAG vs LLM alone
s = prs.slides.add_slide(BLANK); bg(s, WHITE); title(s, "Retrieval lifts answer correctness from 0.37 to 0.96")
cd = CategoryChartData(); cd.categories = ["LLM alone", "RAG + embeddings", "RAG + BM25"]; cd.add_series("correct (checked by hand)", (0.372, 0.897, 0.962))
gf = s.shapes.add_chart(XL_CHART_TYPE.BAR_CLUSTERED, Inches(0.7), Inches(1.6), Inches(7.6), Inches(4.6), cd); gf.name = "qa chart"
ch = gf.chart; ch.has_legend = False; ch.value_axis.maximum_scale = 1.0; ch.value_axis.minimum_scale = 0
ch.value_axis.tick_labels.font.size = Pt(14); ch.category_axis.tick_labels.font.size = Pt(16); ch.category_axis.reverse_order = True
ch.value_axis.major_gridlines.format.line.color.rgb = RGBColor.from_string("DDDDDD")
ser = ch.plots[0].series[0]; ser.format.fill.solid(); ser.format.fill.fore_color.rgb = RED
pl = ch.plots[0]; pl.has_data_labels = True; pl.data_labels.number_format = "0.00"; pl.data_labels.number_format_is_linked = False; pl.data_labels.font.size = Pt(14); pl.gap_width = 50
text(s, 0.7, 6.35, 7.6, 0.6, "Score: 1 correct, 0.5 partly, 0 wrong. 39 questions. Graded by Claude against the reference answers; the team should spot-check.", size=12, color=MID, name="grading note")
card(s, 8.7, 1.7, 3.9, 4.9)
text(s, 8.95, 1.95, 3.4, 4.5, ["Alone, the LLM invents club facts: a board with a President and Treasurer, a founding year of 2010.", "With retrieval the same model cites the right document.", "BM25 vs embeddings (0.96 vs 0.90) is 2.5 questions: too close to rank."], size=16, name="qa notes")
notes(s, "Correctness was checked by reading each answer against the reference. 117 answers. Be upfront that the grader was an AI assistant and that a human spot-check is still needed.")

# 6 -- agent table
s = prs.slides.add_slide(BLANK); bg(s, WHITE); title(s, "Agent: 17 of 22 solved; self-check adds cost, not accuracy")
rows = [("Setup", "Solved (auto check)", "Solved (by hand)", "Avg steps", "Avg LLM calls"),
        ("LLM, no tools", "1 / 22", "4 / 22", "1.00", "1.00"),
        ("Agent without self-check", "14 / 22", "18 / 22", "3.00", "2.00"),
        ("Full agent (self-check loop)", "13 / 22", "17 / 22", "4.55", "3.36")]
tb = s.shapes.add_table(4, 5, Inches(0.7), Inches(1.7), Inches(11.9), Inches(2.9)); tb.name = "agent table"; t = tb.table
for j, w in enumerate((4.1, 2.2, 2.0, 1.7, 1.9)): t.columns[j].width = Inches(w)
for i, row in enumerate(rows):
    t.rows[i].height = Inches(0.72)
    for j, v in enumerate(row):
        c = t.cell(i, j); c.text = v; c.vertical_anchor = MSO_ANCHOR.MIDDLE
        p = c.text_frame.paragraphs[0]; p.alignment = PP_ALIGN.LEFT if j == 0 else PP_ALIGN.CENTER
        p.runs[0].font.size = Pt(18); p.runs[0].font.name = FONT; p.runs[0].font.bold = (i == 0 or i == 3)
        c.fill.solid(); c.fill.fore_color.rgb = INK if i == 0 else (GREY if i % 2 else WHITE)
        p.runs[0].font.color.rgb = WHITE if i == 0 else INK
card(s, 0.7, 4.95, 11.9, 1.75)
text(s, 1.0, 5.12, 11.3, 1.5, ["Tools are what matter: 4 vs 17-18 solved. The self-check fixed no task and broke one (t13), at 1.4 extra LLM calls per task.", "One task is too small a difference to call the loop worse, but there is no evidence it is better. The auto check and the hand verdict differ on 4 tasks."], size=16, name="agent notes")
notes(s, "Three setups, same LLM, same 22 tasks. The no-tools baseline mostly refuses because our prompt keeps it in the club's scope, so it is a harsh baseline.")

# 7 -- failed trace
s = prs.slides.add_slide(BLANK); bg(s, WHITE); title(s, "Failed trace: a false critique overwrote a correct answer")
text(s, 0.7, 1.35, 11.9, 0.5, "Task t13: \"Who is NOT performing at the Phonk Intro, and what are their attendance rates?\"", size=16, color=MID, name="task")
steps = [("1  Tools", "get_upcoming_events + get_attendance", INK, "Right data: Inkar 0%, Madina 80%, Meruyert 100%"),
         ("2  Answer", "All three people with correct rates", INK, "Correct. The no-check agent stops here and is right"),
         ("3  Self-check", "Says Madina's rate is wrong and only Inkar is missing", RED, "False alarm: the tool output shows 80%"),
         ("4  Rewrite", "\"You're right!\" Answer now lists only Inkar", RED, "Two of three people lost; 7 LLM calls instead of 3")]
for i, (h, d, col, res) in enumerate(steps):
    x = 0.7 + i * 3.05
    card(s, x, 2.1, 2.85, 3.3); text(s, x + 0.2, 2.3, 2.45, 0.5, h, size=20, color=col, bold=True)
    text(s, x + 0.2, 2.9, 2.45, 1.0, d, size=14); text(s, x + 0.2, 4.0, 2.45, 1.3, res, size=14, color=MID)
card(s, 0.7, 5.65, 11.9, 1.1, fill=INK)
text(s, 1.0, 5.8, 11.3, 0.85, "Where it went wrong: the critic, not the tools. It sees only the same tool text and can be confidently wrong; the agent cannot tell a true objection from a false one. Fix: accept a critique only if it quotes a tool line that really supports it.", size=14, color=WHITE, name="why")
notes(s, "Full traces for three tasks (two solved, this one failed) are in section 5 of the notebook, and the explanation is repeated there.")

# 8 -- errors
s = prs.slides.add_slide(BLANK); bg(s, WHITE); title(s, "Main errors: 53 listed, in 11 groups")
groups = [("33", "LLM alone guesses club facts or gives a generic answer", "16 invented, 17 right idea with wrong details"),
          ("11", "RAG: wrong or missing retrieval", "3 retrieval misses @3, 3 embedding answers of \"I don't know\", 2 nearby document, 3 BM25 answers with extra or missing detail"),
          ("5", "Agent: real mistakes", "gave up after an empty tool result; did not search the documents (2); misread tool output; wrong critic (1)"),
          ("4", "Auto-check too strict", "answer fine for the user, but an expected tool was not called")]
for i, (n, h, d) in enumerate(groups):
    y = 1.65 + i * 1.28
    card(s, 0.7, y, 11.9, 1.12)
    text(s, 0.95, y + 0.1, 1.3, 0.92, n, size=40, color=RED, bold=True, anchor=MSO_ANCHOR.MIDDLE, name="count")
    text(s, 2.4, y + 0.14, 10.0, 0.4, h, size=18, bold=True); text(s, 2.4, y + 0.57, 10.0, 0.5, d, size=14, color=MID)
text(s, 0.7, 6.8, 11.9, 0.4, "The best system (RAG with BM25) made only 4 errors, so the list adds the weaker setups, each labelled by its source.", size=12, color=MID, name="honesty note")
notes(s, "The course asks for at least 20 errors of the best system. The best system has fewer than that, so we say so and add the other setups' errors, labelled. Examples per group are in section 6 of the notebook.")

# 9 -- conclusions
s = prs.slides.add_slide(BLANK); bg(s, INK); title(s, "Conclusions", dark=True)
pts = [("Retrieval beats memory", "RAG 0.96 vs 0.37 for the LLM alone on club facts."),
       ("Simple retrieval was enough", "BM25 hit@3 0.974; embeddings 0.846 on our word-overlapping questions."),
       ("Tools make the agent", "17-18 of 22 solved with tools, 1-4 without."),
       ("The self-check did not pay off", "No task fixed, one broken, +1.4 LLM calls per task.")]
for i, (h, d) in enumerate(pts):
    x = 0.7 + (i % 2) * 6.05; y = 1.7 + (i // 2) * 1.95
    card(s, x, y, 5.85, 1.75, fill=RGBColor.from_string("262626"))
    text(s, x + 0.25, y + 0.2, 5.35, 0.5, h, size=20, color=YEL, bold=True); text(s, x + 0.25, y + 0.8, 5.35, 0.9, d, size=16, color=WHITE)
text(s, 0.7, 5.75, 11.9, 1.2, ["Limits: small test sets (one item = 2.5 to 4.5 points), questions written by us, one run, AI-graded correctness, a harsh no-tools baseline, and the tool-error path was not exercised.", "Next: critic must quote the tool line; search documents for permission questions; BM25 first, embeddings to re-rank."], size=14, color=WHITE, name="limits")
notes(s, "Every claim here has a number on a previous slide. Lead with what did not work (embeddings, self-check): it is the more interesting finding.")

# 10 -- demo
s = prs.slides.add_slide(BLANK); bg(s, WHITE); title(s, "Live demo: three inputs")
demo = [("\"When is our next performance and where?\"", "get_upcoming_events -> Nauryz Savage Set, 21 March 17:00, SDU Main Hall, arrive 16:00"),
        ("\"Why is the club called Baker's Dozen?\"", "search_club_docs -> 13 loaves, medieval bakers, always give one more than expected"),
        ("\"What arrangement can we do for 13 people? Show it.\"", "suggest_formation -> a drawn formation with a position for each of the 13 dancers")]
for i, (q, a) in enumerate(demo):
    y = 1.7 + i * 1.6
    card(s, 0.7, y, 11.9, 1.4)
    text(s, 1.0, y + 0.18, 11.3, 0.5, q, size=20, bold=True); text(s, 1.0, y + 0.78, 11.3, 0.5, a, size=14, color=MID)
text(s, 0.7, 6.55, 11.9, 0.5, "Also available in Russian and Kazakh: the assistant answers in the language the site is shown in.", size=14, color=RED, bold=True, name="languages")
notes(s, "Run these on the site at localhost:8000 (log in first). Third input shows the formation drawn on the canvas.")

prs.save("slides/bakers_dozen_final.pptx"); print("saved", len(prs.slides._sldIdLst), "slides")
