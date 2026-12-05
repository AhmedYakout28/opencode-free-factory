# Resume Checkpoint — Model-Agnostic GitHub Handoff

> **For Any Incoming Model (Claude Sonnet, Gemini Carbon/Neon/Flash, ChatGPT, or Codex):**
> Read files in this exact order before taking action:
> 1. `ai-collab/RESUME.md` (this file)
> 2. `ai-collab/STATE.md`
> 3. `ai-collab/rounds/002/decision.md` (latest decisions, Windows CI status, and verbatim test evidence)
>
> **Do not** re-run or re-plan completed steps below, **do not** push directly to `main`, and **do not** tag `@codex review` unless the user explicitly asks.

---

## 1. Active Workspace & Git Coordinates

- **Active Repository**: `https://github.com/AhmedYakout28/opencode-free-factory` (Public)
- **Local Repo Path**: `C:\AIClipAgent\opencode-free-factory`
- **Active Branch**: `ai/round-001` (base: `main` @ `79208d4`)
- **Open PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Live OpenCode Config Target**: `C:\Users\Administrator\.config\opencode`
- **Latest Backup Snapshot**: `C:\Users\Administrator\.config\opencode-backups\backup-20261205-145427-654`
- **Paused Repo (DO NOT TOUCH)**: `C:\AIClipAgent\AIClipAgent_pro` (`ai/round-001` / AI-Clipping PR #1)

---

## 2. Where We Are Right Now (v2.1 + All 5 Codex Findings Resolved)

- **Default Preset**: `strict-free-no-copilot` (strictly `$0/0` zero-billing cloud routes). `free-plus-copilot` is fail-closed behind `OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true` (`$0` additional-usage stop-usage budget), and `google/*` is fail-closed behind `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`.
- **Lean 3-Role Crew**: `maestro` (`deepseek-v4.1-flash-free#high`), `executor` (`flint-40b-free#high`), `auditor` (`iceman-free`) + `opencode-runtime-fallback@0.3.1` + `opencode-dcp@2.0.6`.
- **Verification**:
  - `.\workflow\health-check.ps1`: `PASS=13 WARN=0 FAIL=0` (full-chain round-robin validation, fail-closed `git` secret check, `19` required files, `retry_on_errors`).
  - `.\workflow\test-deploy.ps1`: `exit 0` across all 11 regression groups.
  - `.\workflow\smoke-test.ps1`: live primary completions, `executor` `read` tool-call, same-provider HTTP 400 fallback, live cross-provider `opencode -> openrouter/*:free` (`CROSS_OK`), and multi-hop fallback (`MULTIHOP_OK`) all passed at `cost=0`. (`github-copilot/*` & `google/*` remain `UNVERIFIED` / disabled until explicit operator opt-in.)
- **Windows CI**: `.github/workflows/ci.yml` runs `health-check.ps1 -OfflineCatalogOnly` and `test-deploy.ps1` on `windows-latest` using Windows PowerShell 5.1. **Verified green on PR #1 at head `0d03b1d`** (push run `47528879095`, pull_request run `47528883584`, both `success`; `gh pr checks 1` = 2/2 passing). Intermediate commits `3c10b03`/`76c2a3b` failed CI only because the `free-plus-dev-tiers` preset fail-closed gate was active; resolved by `21ba387`/`0d03b1d` restoring `strict-free-no-copilot`.
- **Dynamic Provider Expansion**: All **327** OpenCode v2.4.4 providers are indexed in `workflow/PROVIDERS-CATALOG.md`, and `workflow/sync-providers.ps1 -ProbeLive` automatically admits `$0/0` tool-call models from newly connected providers and rebuilds round-robin chains.

---

## 3. Quick Handoff Prompt (Copy-Paste When Switching Models)

> Read `ai-collab/RESUME.md`, `ai-collab/STATE.md`, and `ai-collab/rounds/002/decision.md` in `AhmedYakout28/opencode-free-factory` (branch `ai/round-001`, PR #1). Continue strictly from the current state without redoing verified steps, reply in Arabic, and do not trigger `@codex review`.
