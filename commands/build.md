---
description: Lean 3-role Orch workflow (plan -> optional 1-pass audit -> execute -> phase audit)
agent: maestro
---

Run the lean 3-role workflow for this request:

$ARGUMENTS

Start at Step 0 Adaptive Triage (`FAST-TRACK` vs `FULL-2-GATE`):
- Research directly with `read`/`grep`/`glob` and write capped `.opencode/work/<slug>/01-plan.md` (`<= 150` lines) + `STATE.md`.
- For `FULL-2-GATE`, run 1 `auditor` `PLAN_AUDIT` (`02-plan-audit.md`), incorporate fixes directly into `01-plan.md`, and proceed.
- For each phase, delegate to `executor` (`phase-N-report.md`), then `auditor` `PHASE_AUDIT` (`phase-N-audit.md`). Max 1 fix round per phase before escalating to the user.
- Call `prune` after each passing phase and report in 3-5 concise lines.

If a model drops, `/resume` continues from `STATE.md` and the highest artifact — never restart from zero.
