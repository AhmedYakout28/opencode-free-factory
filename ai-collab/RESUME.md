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
- **Latest Backup Snapshot**: `C:\Users\Administrator\.config\opencode-backups\backup-20261205-170853-762`
- **Paused Repo (DO NOT TOUCH)**: `C:\AIClipAgent\AIClipAgent_pro` (`ai/round-001` / AI-Clipping PR #1)

---

## 2. Where We Are Right Now (v2.1 + All Codex Final Review Findings + `opencode/auto`)

- **Default Preset**: `strict-free-no-copilot` (strictly `$0/0` zero-billing cloud routes). `free-plus-copilot` is fail-closed behind `OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true` (`$0` additional-usage stop-usage budget), and `google/*` is fail-closed behind `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`.
- **Lean 3-Role Crew + `opencode/auto`**: `maestro` (`deepseek-v4.1-flash-free#high`), `executor` (`flint-40b-free#high`), `auditor` (`iceman-free`) + `opencode-runtime-fallback@0.3.1` + `opencode-dcp@2.0.6` + `plugins/factory-auto-router.js` (`opencode/auto` smart role & thinking effort selector in OpenCode Models list).
- **Verification**:
  - `.\workflow\health-check.ps1`: `PASS=13 WARN=0 FAIL=0` (full-chain round-robin validation, strict primary `family` diversity + opaque `is_auto_router` ban, fail-closed `git` secret check, `26` required files, `retry_on_errors`).
  - `.\workflow\test-deploy.ps1`: `exit 0` across all **18** regression groups (deploy/rollback, billing gates, round-robin interleaving, `Test-ZeroCostMetadata`, unprobed `pending_unverified_candidates` isolation, atomic rollback, cross-family enforcement, and `factory-auto-router.js` Node unit tests).
  - Live probes: `opencode/auto` listed in live `opencode-cli.exe models` and verified across `--agent plan` + `--agent build` (`factory-auto-router.log` cooldown skip to `inferx/Qwen3-Coder-Next-FP8` at `cost=0`); direct Executor `read`+`edit` tool probe passed on `inferx/Qwen3-Coder-Next-FP8` (`5465ms`, `exit=0`, `cost=0`) while `opencode/*-free` hit temporary daily `429 FreeUsageLimitError` (`retryAfterMs ~34163000`). Live host runs opt-in `free-plus-google`.
- **Windows CI**: `.github/workflows/ci.yml` runs `health-check.ps1 -OfflineCatalogOnly` and `test-deploy.ps1` (all 18 groups including Node unit tests) on `windows-latest` using Windows PowerShell 5.1.
- **Dynamic Provider Expansion**: **14** free providers & gateways in `workflow/connect-free-providers.ps1` (`All` / `ExtraGateways`); `workflow/sync-providers.ps1` requires `-ProbeLive` for active admission (`allowlist.models`, **54** tracked entries with `score_provenance`), isolates unprobed discovery in `pending_unverified_candidates`, validates all nested cost fields (`Test-ZeroCostMetadata`), and rolls back atomically on failure.

---

## 3. Quick Handoff Prompt (Copy-Paste When Switching Models)

> Read `ai-collab/RESUME.md`, `ai-collab/STATE.md`, and `ai-collab/rounds/002/decision.md` in `AhmedYakout28/opencode-free-factory` (branch `ai/round-001`, PR #1). Continue strictly from the current state without redoing verified steps, reply in Arabic, and do not trigger `@codex review`.
