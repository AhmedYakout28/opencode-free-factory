# Resume Checkpoint — Model-Agnostic GitHub Handoff

> **For Any Incoming Model (Claude Sonnet, Gemini Carbon/Neon/Flash, ChatGPT, or Codex):**
> Read files in this exact order before taking action:
> 1. `ai-collab/RESUME.md` (this file)
> 2. `ai-collab/STATE.md`
> 3. `ai-collab/rounds/002/decision.md` (latest decisions and verbatim test evidence)
>
> **Do not** re-run or re-plan completed steps below, **do not** push directly to `main`, and **do not** tag `@codex review` unless the user explicitly asks (to preserve Codex quota).

---

## 1. Active Workspace & Git Coordinates

- **Active Repository**: `https://github.com/AhmedYakout28/opencode-free-factory` (Public)
- **Local Repo Path**: `C:\AIClipAgent\opencode-free-factory`
- **Active Branch**: `ai/round-001` (base: `main` @ `79208d4`)
- **Open PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Live OpenCode Config Target**: `C:\Users\Administrator\.config\opencode`
- **Pre-v2 Backup**: `C:\Users\Administrator\.config\opencode-backups\backup-20261204-211839-875`
- **Latest v2->v2.1 Backup**: `C:\Users\Administrator\.config\opencode-backups\backup-20261205-030329-419`
- **Paused Repo (DO NOT TOUCH)**: `C:\AIClipAgent\AIClipAgent_pro` (`ai/round-001` / AI-Clipping PR #1)

---

## 2. Where We Are Right Now (v2.1 Implemented & Verified)

### Completed & Verified
- **Round 001 + Patch 2**: Removed v1 routers/Ollama, enforced `workflow/allowlist.json` + fail-closed Google gate + `strict-free-no-copilot`, fixed all 14 Gate-1 points + 5 follow-up Codex findings (`retry_on_errors`, `HOME` alignment, semantic CLI version sort, preflight check on all managed files, `gho_` secret scan).
- **Round 002 (Lean 3-Role Orch + `opencode-dcp` + 3 Golden Rules)**:
  - Consolidated 5 agents into **3 roles**: `maestro` (`deepseek-v4.1-flash-free#high`), `executor` (`flint-40b-free#high`), `auditor` (`iceman-free`), retiring `planner.md`, `critic.md`, and `verifier.md`.
  - Installed and verified **`opencode-dcp@2.0.6`** alongside **`opencode-runtime-fallback@0.3.1`** (`allowSubAgents: true`, `maxContextLimit: "65%"`, protecting `.opencode/work/**`).
  - Added Step 0 Adaptive Triage (`FAST-TRACK` vs `FULL-2-GATE`), 150-line plan cap, 1-strike fix cap, cross-family enforcement, and **provider-interleaved round-robin** fallback chains (`Build-ChainForPool`).
  - Passed `health-check.ps1` (`12 PASS / 1 WARN upstream drift / 0 FAIL`), `test-deploy.ps1`, cross-family duplicate guard, preset round-trip, `deploy.ps1 -ReloadService`, and `smoke-test.ps1` (`cost=0`).

### Immediate Next Step (Waiting For)
- ChatGPT read-only review on PR #1 (`ai/round-001`), then User approval to merge PR #1 into `main`.

---

## 3. Queued Next Round: Round 003 (`multi-provider-free-pool`)

Triggered after PR #1 merges **and** User connects zero-card free accounts in OpenCode (`opencode-cli.exe auth login` / `/connect` — never commit credentials):
1. Add verified zero-card free models from **`NVIDIA NIM`** (`moonshotai/kimi-k3.1-pro`, `z-ai/glm-5.3-flash`, `minimaxai/minimax-m3.1-flash`, `mistralai/mistral-large-4-1t-a52b`, `nvidia/nemotron-3-ultra-550b-a55b`), **`Qwen OAuth`** (`opencode-qwen-auth`), **`Groq`**, **`Cerebras`**, **`Z.AI`** (`glm-4.7-flash`), and optional **`Kilo`** / **`GitHub Copilot Free`** into `workflow/allowlist.json`.
2. Assign role-specialized primaries + let `Build-ChainForPool`'s round-robin provider interleaving jump immediately across 6+ providers when any single provider hits `429`/quota limits.

---

## 4. Saved OpenCode Work Checkpoints on Host

- Interrupted earlier test task at `C:\Users\Administrator\.opencode\work\marketing-agency-egypt\` (has `00-brief.md` through `05-verdict.md` and `STATE.md`).

---

## 5. Quick Handoff Prompt (Copy-Paste When Switching Models)

> Read `ai-collab/RESUME.md`, `ai-collab/STATE.md`, and `ai-collab/rounds/002/decision.md` in `AhmedYakout28/opencode-free-factory` (branch `ai/round-001`, PR #1). Continue strictly from the current state without redoing verified steps, reply in Arabic, and do not trigger `@codex review`.
