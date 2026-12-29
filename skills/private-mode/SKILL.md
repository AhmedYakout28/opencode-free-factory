---
name: private-mode
description: Opt-in per-session privacy guardrail activated by /private or OPENCODE_PRIVACY_MODE=true; restricts routing strictly to trains_on_data=false free providers.
---

# Private Mode (Opt-In)

Normal sessions use **all admitted `$0` free providers**. Activate this guardrail ONLY when the user runs `/private` or sets `OPENCODE_PRIVACY_MODE=true`.

## Rules
- Route strictly to providers with explicit `trains_on_data: false` in `workflow/allowlist.json`.
- Block `trains_on_data: true` and `trains_on_data: unknown` providers fail-closed (`PRIVACY_MODE_BLOCKED`).
- Never paste secrets, API keys, `.env` values, or personal paths into prompts, telemetry, or receipts.
- Enforce the same restriction on subagents, compaction, retries, and fallback chains in the private session.
- Toggle back to normal mode only when the user explicitly runs `/private off`.
