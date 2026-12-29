---
description: Read-only in-OpenCode operational status, Checkpoint 2.0 progress, cooldowns, lease, and diagnostics
agent: maestro
---

Inspect and report the current OpenCode Free Factory status directly inside chat (STRICTLY READ-ONLY — modify ZERO files):

1. Run the allowlisted read-only status helper in a single shell call (NO chaining, NO redirection, and NEVER try to read files under `~/.config/opencode/` directly — workspace containment intentionally blocks direct reads outside the active project root):
   ```powershell
   node "$HOME/.config/opencode/lib/status-footer.js" --full --config-root "$HOME/.config/opencode" --project-dir .
   ```
   - Optional flags when the user asks for a specific session or model: `--session <id>` or `--model <provider/model>`.
   - You may also inspect `.opencode/work/` inside the current project if detailed phase artifacts are needed.
2. Present the exact numbers returned by the helper in a compact table in the user's language (NEVER invent numbers; keep `n/a` when telemetry is missing or corrupt):
   - Active preset, chain lengths & billing-gate status (keep local DB cost separate from external provider billing)
   - Active workflow stage, verified (`auditor_passed`) vs unaudited (`executor_done_unaudited`) phases, and blockers (NEVER invent progress percentages or ETAs)
   - Active cooldowns, executor lock state, latest route decision (`LastRoute`), watchdog alerts, and recent errors with actionable next steps
   - Output compression savings (`Compression`: `tokens_saved_estimate`, `compression_ratio`; estimates only)
   - Daily quota visibility (`DailyQuota`: today's UTC approximate requests and estimated tokens vs documented limits; verify authoritative quotas on provider consoles)
   - **Session Token Breakdown & Paid-Equivalent USD Estimate** (`SessionTok` & `PaidEquiv`: root session + transitive child subagents rolled up by **Planner** (`maestro`), **Coder** (`executor`), **Reviewer** (`auditor`), `other`, grand total, plus estimated paid-API USD saved alongside `$0.0000` actual DB cost)
   - **Active Model & Provider Remaining Quota** (`ActiveQuota`: active model/provider, remaining daily requests/tokens against documented limits, and active cooldown remaining time if any)
   - Note that the user can also run `.\workflow\factory-status.ps1 -Json` (or `-SessionId <id>` / `-Model <provider/model>`) outside chat for deterministic CLI/JSON diagnostics.
