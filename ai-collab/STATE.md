# Workflow State

- **Current Round**: `003` (Post-stress-test hardening + Codex brief on `ai/round-001` / PR #1)
- **Current Feature**: `opencode-free-factory-v2.1` (Lean 3-Role Orch + `opencode-dcp` + Fail-Closed Billing Gates + `opencode/auto` + 4 Tier-S Skills)
- **Active Branch**: `ai/round-001` (branched from `main` @ `79208d4`)
- **Base Branch**: `main`
- **Remote / PR Status**: `OPEN` — `https://github.com/AhmedYakout28/opencode-free-factory`, PR #1: `https://github.com/AhmedYakout28/opencode-free-factory/pull/1`
- **Status**: `ROUND_003_STRESS_TEST_HARDENING_AND_CODEX_BRIEF_READY`
- **Last Completed Action (Round 003, 2026-12-06)**:
  - Conducted forensic audit of real `$0.00` stress test ("مداد" / `midad-agency`: `31` sessions, `~109.3M` tokens, `76` files, `132` model switches, `0` exhaustions, plus `opencode.log` & `opencode-runtime-fallback@0.3.1`) and fixed all **8** discovered bottlenecks:
    1. Added `parseCooldownFromError` (extracts real `retryAfterMs` clamped `3m..12h`, bridging upstream `isProviderWideRateLimitError()` for `provider.free-limit`, `free-models-per-day`, and `tenant quota exceeded`), disk cooldown persistence (`factory-auto-cooldown.state.json`), and subagent + compaction child cooldown pre-emption (`isCooledPreempt` skipping `enabled: false` probes) in `plugins/factory-auto-router.js`.
    2. Added `'quota exceeded'` and `'tenant'` patterns to `workflow/common.ps1`; adjusted `inferx/Qwen3-Coder-Next-FP8` executor weight (`94 -> 89`) in `allowlist.json` & `sync-providers.ps1` so `kilo/recursive/flint-v1.1:free` (`93`) & `tokenharbor/deepseek-v4.1-flash:free` (`92`) lead executor fallback.
    3. Added `skills/arabic-web-design-media/SKILL.md` (4th Tier-S bundled skill, `27` managed files), mandatory skill loading & `prune`/shell-batching in `agents/*.md`, `Step 0.5` Workspace & Ambiguity Guard + subagent/manual-override/duplicate-executor bans in `agents/maestro.md`, and Semantic Accuracy rules in `agents/auditor.md`.
    4. Extended `workflow/test-deploy.ps1` to **20** regression groups (Tests 19 & 20) and wrote [`ai-collab/rounds/003/codex-review-brief.md`](./rounds/003/codex-review-brief.md).
- **Next Action**:
  1. Hand [`ai-collab/rounds/003/codex-review-brief.md`](./rounds/003/codex-review-brief.md) on PR #1 (`ai/round-001`) to Codex for final architectural review & merge approval into `main`.
