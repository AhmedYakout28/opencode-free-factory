---
description: Resume the lean 3-role workflow from Checkpoint 2.0 (checkpoint.v1.json) and STATE.md
agent: maestro
---

Resume the existing workflow safely without repeating verified work:

1. Find the target directory under `.opencode/work/` (use `$ARGUMENTS` if named, otherwise the most recently updated workflow directory).
2. Read `checkpoint.v1.json` (falling back to `checkpoint.v1.json.bak` or conservative markdown reconstruction of `STATE.md`, `01-plan.md`, `02-plan-audit.md`, `phase-N-report.md`, `phase-N-audit.md`).
3. Verify recorded artifacts exist and check whether a duplicate `/resume` lock (`checkpoint.resume.lock`) is held by an active process:
   - Only `auditor_passed` phases with verified `phase-N-audit.md` (latest `Verdict: PASS`) may be skipped.
   - An `executor_done_unaudited` phase (`phase-N-report.md` without `phase-N-audit.md` `PASS`) MUST resume at `auditor` (`PHASE_AUDIT`), NEVER be treated as DONE.
   - The latest structured `Verdict:` in `02-plan-audit.md` or `phase-N-audit.md` governs resume; any `DEADLOCK` stays `blocked` until the user decides.
4. Report in 3-5 concise lines: workflow slug, verified vs unaudited vs `DEADLOCK` phases, Git HEAD drift warnings (if any), and the exact step resuming (`plan` / `plan-audit` / `execute` / `phase-audit` / `blocked`).
5. Continue strictly from that exact step (`REVISE` / `1-rebuttal` debate / `1-Strike FIX` caps still apply).
