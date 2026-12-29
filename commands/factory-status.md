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
   - **Session Token Breakdown & Paid-Equivalent USD Estimate**: current/latest root session + transitive child subagents rolled up (`maestro`, `executor`, `auditor`, `other`, grand total), plus estimated paid-API USD equivalent saved (`frontier_sonnet_reference`, explicitly labeled as an estimate alongside `$0.00` actual DB cost; report `n/a` when zero numeric token events exist)
   - **Active Model & Provider Remaining Quota**: active model, active provider, remaining daily requests/tokens against documented limits (explicitly labeled client-side UTC estimate vs provider console), and active cooldown remaining time if any
   - Note that the user can also run `.\workflow\factory-status.ps1 -Json` (or `-SessionId <id>` / `-Model <provider/model>`) outside chat for deterministic code-computed CLI/JSON diagnostics.
