---
description: Resume the multi-model workflow from the last saved STATE.md
agent: maestro
---

Resume the existing workflow.

1. Find the most recent directory under `.opencode/work/` (or use: $ARGUMENTS if I named one).
2. Read `STATE.md` and every artifact in it, oldest to newest.
3. Determine the exact stopping point: which phase, which step (plan / debate / execute / verify / review).
4. Continue the loop from that step. Do not redo finished steps and do not re-plan from scratch
   unless the critic's verdict was REVISE.

Report in 2-3 lines what you found and what you are resuming.
