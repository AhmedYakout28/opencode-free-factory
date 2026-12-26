---
description: Read-only in-OpenCode operational status, Checkpoint 2.0 progress, cooldowns, lease, and diagnostics
agent: maestro
---

Inspect and report the current OpenCode Free Factory status directly inside chat (STRICTLY READ-ONLY — modify ZERO files):

1. Check active workflows under `.opencode/work/` in the current project (`checkpoint.v1.json`, `STATE.md`, `01-plan.md`, `phase-N-report.md`, `phase-N-audit.md`).
2. Check OpenCode factory runtime files under `~/.config/opencode/`:
   - `opencode-fallback.jsonc` (`active_preset`, active agent chains)
   - `factory-auto-cooldown.state.json` (active cooldowns and remaining time)
   - `factory-executor-lock.state.json` (active/stale executor lease)
   - `telemetry/events.jsonl` (recent events, fallback frequency, guard blocks, redacted errors — fallback to `factory-auto-router.log` if absent)
3. Summarize cleanly in a compact table:
   - Active preset & billing-gate status (keep local DB cost separate from external provider billing)
   - Active workflow stage, verified (`auditor_passed`) vs unaudited (`executor_done_unaudited`) phases, elapsed duration, and blockers (NEVER invent progress percentages or ETAs)
   - Active cooldowns, executor lock state, latest route decision explainability (`auto_route` / `cooldown_preempt` `explanation` fields), watchdog alerts (`watchdog_stall_detected`), and recent errors with actionable next steps
   - Output compression savings (`tool_output_compressed` events: `tokens_saved_estimate`, `compression_ratio`; estimates only)
   - Daily quota visibility (today's UTC approximate requests and estimated tokens per provider vs documented limits; verify authoritative quotas on provider consoles)
   - Note that the user can also run `.\workflow\factory-status.ps1` outside chat for CLI JSON/doctor diagnostics.
