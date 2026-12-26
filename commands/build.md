---
description: Lean 3-role Orch workflow (plan -> optional 1-pass audit -> execute -> phase audit)
agent: maestro
---

Run the lean 3-role workflow for this request:

$ARGUMENTS

Start at Step 0 Adaptive Triage (`FAST-TRACK` vs `FULL-2-GATE`):
- If `.opencode/work/<slug>/00-spec.md` already exists from `/brainstorm`, ingest its Goal, Non-Goals, Deliverable Root, Key Decisions, and Acceptance Criteria before scanning.
- Research directly with `read`/`grep`/`glob` and write capped `.opencode/work/<slug>/01-plan.md` (`<= 150` lines) + `STATE.md` + `checkpoint.v1.json` (when initialized), with an explicit **`Acceptance Checks`** block of executable commands per phase (including `node "$HOME/.config/opencode/workflow/browser-qa.mjs"` for web UI phases).
- `FAST-TRACK` stays fast with zero extra approval pauses.
- For `FULL-2-GATE`, use `grilling` (2–4 focused questions with defaults) when decisions are open, show a concise plan summary in chat, run 1 `auditor` `PLAN_AUDIT` (`02-plan-audit.md`), incorporate fixes into `01-plan.md`, display **3–6 clear lines** summarizing `auditor` notes & plan updates, and pause for user approval before launching `executor` *(unless the user explicitly wrote `"نفّذ على طول"` or `auto`)*.
- For each phase, delegate to `executor` (runs all phase `Acceptance Checks` before writing `phase-N-report.md`), then `auditor` `PHASE_AUDIT` (independently re-runs `Acceptance Checks`, inspects `git diff`, rejects fake/literal-only assertions -> `phase-N-audit.md`). After each `PHASE_AUDIT`, show a **Transparency Card** (modified files + `PASS`/`FIX` + what was fixed) plus the code-generated footer from `lib/status-footer.js`. Max 1 fix round per phase before escalating to the user. Update `STATE.md` / `checkpoint.v1.json` strictly distinguishing `executor_done_unaudited` from `auditor_passed`.
- Call `prune` after each passing phase and report verified progress strictly from `checkpoint.v1.json` + `telemetry/events.jsonl` via `lib/status-footer.js` (zero invented percentages or savings).

If a model drops, `/resume` continues from `STATE.md` and the highest artifact — never restart from zero.
