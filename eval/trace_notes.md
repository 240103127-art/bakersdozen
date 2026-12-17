**Reading the three traces.** `full|t04` (worst attendance) and `full|t10` (next week's rehearsal and performance) are solved: the agent picks the right tool, reads its result and answers in one pass; the self-check accepts the answer (3 LLM calls). They show the normal path.

`full|t13` ("Who is NOT performing at the Phonk Intro, and what are their attendance rates?") is the **failed** one, and it is worth reading closely:

1. The agent calls `get_upcoming_events` and `get_attendance` and writes a correct answer: Inkar Talgat (0%), Madina Tulegen (80%) and Meruyert Sapar (100%) are not in the Phonk Intro. The same first answer, without the self-check, is exactly what the *no_check* agent returns, and it is correct.
2. The self-check node (a second LLM call) says the answer "has a problem": it claims Madina's rate is wrong and that "only Inkar" is missing. The critic is wrong: the tool output shows Madina at 80%.
3. The agent takes the critique at face value ("You're right!"), calls `get_upcoming_events` again, and rewrites the answer with only Inkar Talgat. Two of the three people are lost. The run ends with 7 LLM calls and 10 steps instead of 3 and 5.

**Where it went wrong:** not in tool use (the tool results were right both times) but in the critic. The self-check has no ground truth other than the same tool text, and a small LLM can be confidently wrong; the agent has no way to tell a true objection from a false one, so a correct answer was replaced by a worse one. Possible fixes: let the critic quote the tool line it relies on and accept the critique only if the quote really appears in the tool output; or run the critic only on answers that contain numbers not found in tool results.
