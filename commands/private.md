---
description: Toggle per-session privacy mode (restricts routing strictly to trains_on_data=false free providers)
---

# `/private` — Per-Session Privacy Mode

Mode request: $ARGUMENTS

By default, **OpenCode Free Factory** routes across **all admitted `$0` free providers** for maximum resilience and quota headroom.

## Execution & Truthfulness Rule (Mandatory)
- Before reporting privacy status to the user (on `/private status`, `/private`, `/private on`, or `/private off`), run the allowlisted read-only status helper in a single standalone shell call (NO chaining, NO redirection, NEVER read `factory-privacy.state.json` directly):
  ```powershell
  node "$HOME/.config/opencode/lib/status-footer.js" --full --config-root "$HOME/.config/opencode" --project-dir .
  ```
- Report the exact `Privacy` line returned by the helper (`PRIVATE`, `NORMAL`, or `FAIL_CLOSED`) — **NEVER guess or contradict the helper output**.

Use `/private` whenever you are working on sensitive or confidential code and want **strict provider privacy for this session only**:

- `/private` or `/private on` — enable privacy mode for this session (`trains_on_data: false` providers only, fail-closed; sibling sessions stay normal).
- `/private <task>` — enable privacy mode for this session and run `<task>`.
- `/private off` — return this session to normal mode (all admitted `$0` free providers).
- `/private status` — report whether this session is currently in private or normal mode (leaves current state unchanged).

## Contract
- **Per-session scope:** `factory-auto-router` tracks `/private` per `sessionID` and enforces `trains_on_data: false` across `prompt`, `model.request`, `compaction`, fallback dispatch, and `subagent` calls for that session.
- **Fail-closed:** if no admitted `trains_on_data: false` provider is healthy/available, the request stops with `PRIVACY_MODE_BLOCKED` rather than silently leaking to an `unknown` or `true` provider.
- **Optional global override:** setting `OPENCODE_PRIVACY_MODE=true` in the environment still enforces privacy mode across all sessions.
