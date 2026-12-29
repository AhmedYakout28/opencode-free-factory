---
description: Safely stop the running workflow, cancel active subagents, release locks, and preserve artifacts for /resume
agent: maestro
---

# `/stop` — Safe Workflow Stop

Stop request: `$ARGUMENTS`

`factory-auto-router` has already cancelled active background subagents (`auditor` / `executor`), released the single-writer executor lock (`factory-executor-lock.state.json`), stopped pending fallback timers, and preserved all `.opencode/work/<slug>/` artifacts on disk.

Follow these rules strictly:

1. **DO NOT** launch any `executor` or `auditor` subagent.
2. Locate the active workflow directory under `.opencode/work/` (use `$ARGUMENTS` if provided, otherwise the most recently updated workflow directory).
3. Update `.opencode/work/<slug>/STATE.md`:
   - Set `Stopping Point` to reflect that the workflow was stopped cleanly by `/stop`.
   - Set `Next Step` to the exact step where `/resume <slug>` should continue.
   - Keep `executor_done_unaudited` strictly separate from `auditor_passed` (never mark an unaudited phase `DONE`).
4. Reply in **at most 3 concise lines**:
   - Workflow slug & stopped phase
   - Confirmation that subagents/locks were released and artifacts preserved on disk
   - Exact resume command: `/resume <slug>`
