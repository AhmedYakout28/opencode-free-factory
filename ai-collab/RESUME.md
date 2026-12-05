# Resume Checkpoint — Model-Agnostic GitHub Handoff

> **For Any Incoming Model (Claude Sonnet, Gemini Carbon/Neon/Flash, ChatGPT, or Codex):**
> Read files in this exact order before taking action:
> 1. `ai-collab/RESUME.md` (this file)
> 2. `ai-collab/STATE.md`
> 3. `ai-collab/rounds/001/decision.md` (latest decisions and verbatim test evidence)
>
> **Do not** re-run or re-plan completed steps below, **do not** push directly to `main`, and **do not** tag `@codex review` unless the user explicitly asks (to preserve Codex quota).

---

## 1. Active Workspace & Git Coordinates

- **Active Repository**: `https://github.com/AhmedYakout28/opencode-free-factory` (Public)
- **Local Repo Path**: `C:\AIClipAgent\opencode-free-factory`
- **Active Branch**: `ai/round-001` (base: `main` @ `79208d4`)
- **Open PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Live OpenCode Config Target**: `C:\Users\Administrator\.config\opencode`
- **Pre-Migration v1 Backup**: `C:\Users\Administrator\.config\opencode-backups\backup-20261204-211839-875`
- **Paused Repo (DO NOT TOUCH)**: `C:\AIClipAgent\AIClipAgent_pro` (`ai/round-001` / AI-Clipping PR #1)

---

## 2. Where We Are Right Now (Round 001 Status)

### Completed & Verified
- Removed all obsolete v1 competing routers and local/Ollama files (`opencode-model-router`, `free-model-router.ts`, `setup-local-models.ps1`).
- Enforced explicit [workflow/allowlist.json](../workflow/allowlist.json) (`opencode v2.4.4`, `409`-model snapshot, fail-closed Google gate behind `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`, zero-billing preset `strict-free-no-copilot`, default `free-plus-copilot`).
- Configured 5 live-verified free primaries in `agents/*.md` (`deepseek-v4.1-flash-free#high`, `nemotron-3.5-super-vl-free#high`, `iceman-free`, `flint-40b-free#high`, `hy4-flash-free`) and deterministic per-agent fallback chains in [opencode-fallback.jsonc](../opencode-fallback.jsonc).
- Accepted and resolved all **14 / 14** Gate-1 review points plus all **5 / 5** follow-up review findings from commit `ab99302`:
  1. `workflow/common.ps1` aligns `$env:HOME` unconditionally with target/canonical home (`Get-OpenCodeHomeDir` / `Initialize-OpenCodeEnv`).
  2. `workflow/common.ps1` sorts desktop CLI versions numerically/semantically (`Get-CliVersionKey`, so `2.10.0 > 2.9.9`).
  3. `workflow/common.ps1`, [opencode-fallback.jsonc](../opencode-fallback.jsonc), `health-check.ps1`, and `smoke-test.ps1` use `retry_on_errors` (replacing unknown `retryable_status_codes`) and verify status-only HTTP 400 fallback with empty `retryable_error_patterns = @()`.
  4. `workflow/deploy.ps1` and `health-check.ps1` validate all 19 managed source files strictly before backup or target mutation.
  5. `workflow/health-check.ps1` scans for GitHub OAuth `gho_` (plus `ghp_`, `ghu_`, `ghs_`, `ghr_`, `gsk_`, `nvapi-`, `AIza`, `sk-or-v1-`, `github_pat_`) across git index + untracked files.
- Hard Rules locked with User:
  - Keep `github-copilot/*` in `free-plus-copilot` fallback (Tier 3).
  - Never add `ollama/*` / local models.
  - Free cloud endpoints are **non-ZDR** — document honestly, never commit `service.json`, `auth.json`, logs, or tokens.

### Immediate Next Step (Waiting For)
- ChatGPT read-only review confirmation on PR #1 (`ai/round-001` after the 5 Codex fixes), then User approval to merge PR #1 into `main`.

---

## 3. Queued Next Round: Round 002 (`multi-provider-free-pool`)

Triggered as soon as PR #1 merges **and** User connects additional zero-card free accounts in OpenCode (`opencode auth login` / developer keys stored locally in OpenCode auth, never committed):

1. **Problem Observed During Real Test (`marketing-agency-egypt`)**:
   - All 5 primary agents used `opencode/*` models, and `openrouter/*:free` hit its 50/day cap; when `opencode/*` reached its daily `Free usage limit reached` window at `21:17Z`, fallback candidates in Tier 1 (`opencode/*`) were also exhausted simultaneously. (Note: OpenCode's free quota resets daily at `00:00 UTC` = `02:00 AM` Cairo time.)
2. **Round 002 Goal**:
   - Add newly authenticated zero-card providers (`nvidia` NIM for `moonshotai/kimi-k3.1-pro`, `z-ai/glm-5.3-flash`, `minimaxai/minimax-m3.1-flash`, `deepseek`; `groq`; `cerebras`; `zai`; `qwen` OAuth; confirmed free `google`; and/or activated `github-copilot` Free tier) into `workflow/allowlist.json` (`zero_billing` / `free_account_quota`).
   - Change `Build-ChainForPool` in `workflow/common.ps1` from same-provider-first (`Tier 1 x4 -> Tier 2 x2 -> Tier 3 x2`) to **provider-interleaved round-robin** so if `opencode/*` hits a quota error, the very next fallback step jumps immediately to a **different provider** (`nvidia/*` -> `openrouter/*:free` -> `groq/*` -> `zai/*` -> `github-copilot/*`) without burning attempts on exhausted same-provider siblings.
   - Start **Round 002** on a fresh branch `ai/round-002` from `main` using `ai-collab/PROTOCOL.md`.

---

## 4. Saved OpenCode Work Checkpoints on Host

- An interrupted OpenCode test task exists locally at `C:\Users\Administrator\.opencode\work\marketing-agency-egypt\` with completed `00-brief.md` through `05-verdict.md` and `STATE.md` — resume inside OpenCode anytime with `/resume marketing-agency-egypt`.

---

## 5. Quick Handoff Prompt (Copy-Paste When Switching Models)

> Read `ai-collab/RESUME.md`, `ai-collab/STATE.md`, and `ai-collab/rounds/001/decision.md` in `AhmedYakout28/opencode-free-factory` (branch `ai/round-001`, PR #1). Continue strictly from the current state without redoing verified steps, reply in Arabic, and do not trigger `@codex review`.
