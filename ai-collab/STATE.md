# Workflow State

- **Current Round**: `002` (Patch applied on `ai/round-001` / PR #1)
- **Current Feature**: `opencode-free-factory-v2.1` (Lean 3-Role Orch + `opencode-dcp` + Fail-Closed Billing Gates + Windows CI)
- **Active Branch**: `ai/round-001` (branched from `main` @ `79208d4`)
- **Base Branch**: `main`
- **Remote / PR Status**: `OPEN` — `https://github.com/AhmedYakout28/opencode-free-factory`, PR #1: `https://github.com/AhmedYakout28/opencode-free-factory/pull/1`
- **Status**: `ROUND_002_PATCH_2_VERIFIED_READY_FOR_PUSH`
- **Last Completed Action (Round 002 Patch 2, 2026-12-05)**:
  - Isolated `workflow/sync-providers.ps1 -ProbeLive` inside a temp `.opencode\opencode-fallback.jsonc` (`enabled: false`) so `opencode-runtime-fallback` cannot mask probe errors; admitted 19 new `$0/0` models (`31` total `$0/0` models across 6 live providers, 15-deep round-robin `global` chain).
  - Updated `workflow/allowlist.json` snapshot to live SHA256 (`df8aef...`, 1081 models) and recorded live probe outcomes: `google/gemini-3.5-flash-lite` (`PASS_PONG 3563ms`), `github-copilot/*` (`provider.no-route`), `groq` (`Request too large`), `aihubmix` (HTTP `404`), and `foxswat/opencode-qwen-auth` v0.3.4 (`@opencode-ai/plugin ^1.0.150` v1 SDK incompatibility).
  - Expanded `workflow/connect-free-providers.ps1` to **14** free providers with `-Group ExtraGateways` (`inferx`, `tokenharbor`, `orcarouter`, `unorouter` — all HTTP 200 verified) plus `workflow/PROVIDERS-CATALOG.md` and `workflow/SKILLS-AND-PLUGINS-GUIDE.md`.
  - Repo default remains `strict-free-no-copilot` (`health-check.ps1` `PASS=13 WARN=0 FAIL=0`, `test-deploy.ps1` all 14 groups pass); live host uses `free-plus-google` opt-in (`OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`).
- **Next Action**:
  1. Push `ai/round-001` updates to GitHub and verify Windows PowerShell 5.1 CI passes green on PR #1.
  2. Ready for Codex merge review on PR #1 into `main`.
