# Resume Checkpoint — Model-Agnostic GitHub Handoff

> **For Any Incoming Model (Claude Sonnet, Gemini Carbon/Neon/Flash, ChatGPT, or Codex):**
> Read files in this exact order before taking action:
> 1. `ai-collab/RESUME.md` (this file)
> 2. `ai-collab/STATE.md`
> 3. `ai-collab/rounds/004/codex-review-brief.md` (Round 004 Seera Coffee forensic telemetry & `v2.3` co-design brief)
>
> **Do not** re-run or re-plan completed `v2.2` steps on `main`, and **do not** implement `v2.3` runtime changes on `ai/round-004` until Codex Gate-1 feedback is reviewed.

---

## 1. Active Workspace & Git Coordinates

- **Active Repository**: `https://github.com/AhmedYakout28/opencode-free-factory` (Public, MIT)
- **Local Repo Path**: `<workspace-root>/opencode-free-factory`
- **Active Branch**: `ai/round-004` (base: `main` @ `a7e03ef`)
- **Live OpenCode Config Target**: `<user-home>/.config/opencode`

---

## 2. Where We Are Right Now (`v2.2` Shipped -> `v2.3` Co-Design Gate 1)

- **Shipped on `main` (`a7e03ef`)**:
  - Lean 3-role cross-family crew (`maestro`, `executor`, `auditor`), `opencode-runtime-fallback@0.3.1`, `opencode-dcp@2.0.6`, `plugins/factory-auto-router.js` (`opencode/auto`, persisted `retryAfterMs` cooldowns, Turn-0 `cooldown_preempt`, fail-closed `NoHealthyRouteError`).
  - Dynamic Skill Auto-Discovery in `workflow/deploy.ps1` + optional 10-skill community installer (`workflow/install-community-skills.ps1`) + cross-edition Windows PowerShell 5.1 & PowerShell 7 CI (`PASS=13 WARN=0 FAIL=0`, `23/23` regression groups).
- **Round 004 Brief**: [`ai-collab/rounds/004/codex-review-brief.md`](./rounds/004/codex-review-brief.md) — documents live `seera-coffee` telemetry (`11` sessions, `34.73M` tokens, `$0.0000`, `2` quota errors in `619` msgs, `32` skill loads, `199.2m` runtime breakdown) and proposes 6 `v2.3` levers (`executor` adaptive effort, phase pre-audit contract checks, unified browser QA harness, tighter DCP pruning, `/brainstorm` command, selective community skill routing).

---

## 3. Quick Handoff Prompt (Copy-Paste When Switching Models)

> Read `ai-collab/RESUME.md`, `ai-collab/STATE.md`, and `ai-collab/rounds/004/codex-review-brief.md` in `AhmedYakout28/opencode-free-factory` (branch `ai/round-004`). Continue strictly from the Gate-1 Codex review state without redoing shipped `v2.2` work, and reply concisely in Arabic.
