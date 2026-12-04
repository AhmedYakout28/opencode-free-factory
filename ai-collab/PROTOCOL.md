# Collaboration Protocol (2-Gate Loop)

## Directory Layout
```text
ai-collab/
  ROLES.md
  PROTOCOL.md
  STATE.md
  project/
    CONTEXT.md
  rounds/
    NNN/
      plan.md
      chatgpt-review.md    (or GitHub PR review comments captured here)
      decision.md
```

## Two-Gate Round Flow
1. **Gate 1 — Plan Review (Before Implementation)**:
   - Branch `ai/round-NNN` from `main`.
   - Write `ai-collab/project/CONTEXT.md` (verified host/code facts only) and `ai-collab/rounds/NNN/plan.md`.
   - Commit, push `ai/round-NNN`, open a PR against `main`, and request ChatGPT / `@codex review` on the plan **before** changing any production config or script.
2. **Gate 2 — Decision, Execution & Verification**:
   - Read ChatGPT/Codex feedback and write `ai-collab/rounds/NNN/decision.md` marking every point `ACCEPTED` or `REJECTED` with a one-line reason (escalate unresolved disagreements to the Human).
   - Executor applies accepted changes in small commits on `ai/round-NNN`, runs real verification against `opencode-cli.exe` and PowerShell scripts, pastes verbatim command outputs into `decision.md`, updates `STATE.md`, and pushes to the PR.

## Hard Rules
- **Zero secrets in repo**: Never commit API keys, tokens, or `service.json`. Keep `service.json`, `*.log`, `*.state.json`, and `.env*` in `.gitignore`.
- **Facts only**: Never invent model IDs, command outputs, or test passes. Mark unverified items `UNVERIFIED`.
- **Branch safety**: Never push directly to `main` after initial baseline; never rewrite git history.
- **Round cap**: Maximum 3 rounds per feature before asking the Human whether to continue.
