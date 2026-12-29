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
- For `FULL-2-GATE`, use `grilling` (2–4 focused questions with defaults) when decisions are open, show a concise plan summary in chat, run 1 `auditor` `PLAN_AUDIT` (`02-plan-audit.md`), optionally run at most **1** capped Planner↔Reviewer rebuttal (`Mode: PLAN_REBUTTAL` via `02-plan-rebuttal.md`; `DEADLOCK` escalates to the user, Coder excluded), incorporate fixes into `01-plan.md`, display **3–6 clear lines** summarizing `auditor` notes & plan updates, and pause for user approval before launching `executor` *(unless the user explicitly wrote `"نفّذ على طول"` or `auto`, except never bypass `DEADLOCK`)*.
- Before each `executor` phase, instruct creation of a safe snapshot (`node "$HOME/.config/opencode/lib/workspace-snapshot.js" create --repo-dir <deliverable-root> --work-dir .opencode/work/<slug> --phase phase-N`; rollback via `rollback --repo-dir <deliverable-root> --snapshot-dir <snapshotDir>` on unrecoverable failure).
- For each phase, delegate to `executor` (runs all phase `Acceptance Checks` before writing `phase-N-report.md`), then `auditor` `PHASE_AUDIT` (independently re-runs `Acceptance Checks`, inspects `git diff`, rejects fake/literal-only assertions -> `phase-N-audit.md`). Objective failures (non-zero exit, failed test/build/QA, dirty `git status`) go straight to `executor` under the 1-Strike Fix Cap; only contested semantic false positives may use 1 capped `Mode: PHASE_REBUTTAL` (`phase-N-rebuttal.md`; `DEADLOCK` marks `blocked` and escalates to the user). After each `PHASE_AUDIT`, generate `.opencode/work/<slug>/verification-receipt.md` via `node "$HOME/.config/opencode/lib/verification-receipt.js" --work-dir .opencode/work/<slug> --repo-dir <deliverable-root> --input-json <receipt-data.json>` and show a **Transparency Card** (modified files + `PASS`/`FIX`/`DEADLOCK` + what was fixed) plus the code-generated footer from `node "$HOME/.config/opencode/lib/status-footer.js" --work-dir .opencode/work/<slug> --config-root "$HOME/.config/opencode" --model <active-model> --skills <n>`. Max 1 fix round per phase before escalating to the user. Update `STATE.md` / `checkpoint.v1.json` strictly distinguishing `executor_done_unaudited` from `auditor_passed`.
- Call `prune` after each passing phase and report verified progress strictly from `checkpoint.v1.json` + `telemetry/events.jsonl` via `node "$HOME/.config/opencode/lib/status-footer.js" --work-dir .opencode/work/<slug> --config-root "$HOME/.config/opencode" --model <active-model> --skills <n>` (`n/a` when telemetry is missing — zero invented percentages or savings).

If a model drops, `/resume` continues from `STATE.md` and the highest artifact — never restart from zero.
For confidential work, run `/private` in that session to restrict routing to `trains_on_data: false` free providers only (normal sessions use all admitted `$0` providers).
