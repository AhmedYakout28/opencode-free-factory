# Resume Checkpoint — Model-Agnostic GitHub Handoff

> **For Any Incoming Model (Claude Sonnet, Gemini Carbon/Neon/Flash, ChatGPT, or Codex):**
> Read files in this exact order before taking action:
> 1. `ai-collab/RESUME.md` (this file)
> 2. `ai-collab/STATE.md`
> 3. `ai-collab/rounds/003/codex-review-brief.md` (Round 003 live stress-test telemetry, 6 bottlenecks fixed, & Codex review brief)
> 4. `ai-collab/rounds/002/decision.md` (prior rounds, CI & test history)
>
> **Do not** re-run or re-plan completed steps below, **do not** push directly to `main`, and **do not** tag `@codex review` unless the user explicitly asks.

---

## 1. Active Workspace & Git Coordinates

- **Active Repository**: `https://github.com/AhmedYakout28/opencode-free-factory` (Public)
- **Local Repo Path**: `C:\AIClipAgent\opencode-free-factory`
- **Active Branch**: `ai/round-001` (base: `main` @ `79208d4`)
- **Open PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Live OpenCode Config Target**: `C:\Users\Administrator\.config\opencode`
- **Latest Backup Snapshot**: `C:\Users\Administrator\.config\opencode-backups\backup-20261206-111603-905`
- **Paused Repo (DO NOT TOUCH)**: `C:\AIClipAgent\AIClipAgent_pro` (`ai/round-001` / AI-Clipping PR #1)

---

## 2. Where We Are Right Now (v2.1 + Post-Stress-Test Hardening + Round 003 Codex Brief)

- **Codex Review Brief**: [`ai-collab/rounds/003/codex-review-brief.md`](./rounds/003/codex-review-brief.md) — summarizes live `$0.00` stress test ("مداد" / `midad-agency`: `31` sessions, `~109.3M` tokens, `76` files), all **8** forensic bottlenecks fixed (including upstream `opencode-runtime-fallback@0.3.1` provider-wide gap & compaction 429 loop), and **5** review questions for Codex.
- **Default Preset**: `strict-free-no-copilot` (strictly `$0/0` zero-billing cloud routes). `free-plus-copilot` is fail-closed behind `OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true` (`$0` additional-usage stop-usage budget), and `google/*` is fail-closed behind `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`.
- **Lean 3-Role Crew + `opencode/auto` + 4 Bundled Tier-S Skills**: `maestro` (`deepseek-v4.1-flash-free#high`), `executor` (`flint-40b-free#high`), `auditor` (`iceman-free`) + `opencode-runtime-fallback@0.3.1` (`tenant` / `quota exceeded` patterns added) + `opencode-dcp@2.0.6` + `plugins/factory-auto-router.js` (`opencode/auto`, `retryAfterMs` persisted provider cooldowns `3m..12h`, subagent cooldown pre-emption) + **4** Tier-S skills (`concise-output`, `systematic-debugging`, `strict-verification`, `arabic-web-design-media`).
- **Verification**:
  - `.\workflow\health-check.ps1`: `PASS=13 WARN=0 FAIL=0` (full-chain round-robin validation, strict primary `family` diversity + opaque `is_auto_router` ban, fail-closed `git` secret check, `27` required files, `retry_on_errors`).
  - `.\workflow\test-deploy.ps1`: `exit 0` across all **20** regression groups (Tests 1–18 + Test 19 `retryAfterMs` persisted cooldown & subagent pre-emption + Test 20 4th Tier-S skill & agent guardrails).
- **Windows CI**: `.github/workflows/ci.yml` runs `health-check.ps1 -OfflineCatalogOnly` and `test-deploy.ps1` (all 20 groups including Node unit tests) on `windows-latest` using Windows PowerShell 5.1.
- **Dynamic Provider Expansion**: **14** free providers & gateways in `workflow/connect-free-providers.ps1` (`All` / `ExtraGateways`); `kilo/recursive/flint-v1.1:free` (`93`) & `tokenharbor/deepseek-v4.1-flash:free` (`92`) ranked above tight-quota `inferx/Qwen3-Coder-Next-FP8` (`89`); `workflow/sync-providers.ps1` requires `-ProbeLive` for active admission, isolates unprobed discovery in `pending_unverified_candidates`, validates all nested cost fields (`Test-ZeroCostMetadata`), and rolls back atomically on failure.

---

## 3. Quick Handoff Prompt (Copy-Paste When Switching Models)

> Read `ai-collab/RESUME.md`, `ai-collab/STATE.md`, and `ai-collab/rounds/002/decision.md` in `AhmedYakout28/opencode-free-factory` (branch `ai/round-001`, PR #1). Continue strictly from the current state without redoing verified steps, reply in Arabic, and do not trigger `@codex review`.
