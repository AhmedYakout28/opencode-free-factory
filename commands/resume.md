---
description: Resume the lean 3-role workflow from the last saved STATE.md
agent: maestro
---

Resume the existing workflow:

1. Find the most recent directory under `.opencode/work/` (or use: $ARGUMENTS if named).
2. Read `STATE.md` and existing artifacts (`01-plan.md`, `02-plan-audit.md`, `phase-N-report.md`, `phase-N-audit.md`).
3. Determine the exact stopping point: `plan / plan-audit / execute / phase-audit`.
4. Continue strictly from that step without repeating completed work (`REVISE` / `FIX` limits still apply).

Report in 2-3 lines what was found and what step is resuming.
