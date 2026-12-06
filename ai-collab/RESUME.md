# Resume Checkpoint — Model-Agnostic GitHub Handoff

Any new agent session (Claude, GPT/Codex, Gemini, OpenCode) taking over this repository MUST read files in this exact order before making changes:

1. [`ai-collab/PROTOCOL.md`](./PROTOCOL.md)
2. [`ai-collab/ROLES.md`](./ROLES.md)
3. [`ai-collab/STATE.md`](./STATE.md)
4. [`ai-collab/rounds/004/codex-review.md`](./rounds/004/codex-review.md)
5. [`ai-collab/rounds/004/codex-review-brief.md`](./rounds/004/codex-review-brief.md)
6. [`ai-collab/rounds/004/decision.md`](./rounds/004/decision.md)

## Quick Facts

- **Active Repository**: `https://github.com/AhmedYakout28/opencode-free-factory` (Public, MIT)
- **Local Repo Path**: `<workspace-root>/opencode-free-factory`
- **Gate-1 Co-Design Branch / PR**: `ai/round-004` / PR `#2` (`OPEN`, base: `main` @ `a7e03ef`)
- **PR-A Implementation Branch**: `ai/v2.3-pr-a-p0-runtime` (P0 Runtime Fixes: Cooldown/Fallback Consolidation, Workspace Containment, Single-Executor Concurrency & Cleanup)
- **Live OpenCode Config Target**: `<user-home>/.config/opencode`
- **Core Regression Gate**: `.\workflow\health-check.ps1` + `.\workflow\test-deploy.ps1` on both Windows PowerShell 5.1 and PowerShell 7
- **Rules**: Never push directly to `main`, never merge PR `#2`, keep `v2.3` strictly scoped to **Stability, Reliability, and Measurable Performance** (no feature creep), never edit external npm caches, and qualify `db_cost = $0.0000` vs `UNVERIFIED` external billing.

## Current Checkpoint

- **Gate 1 Corrections Finalized**:
  - Updated [`codex-review.md`](./rounds/004/codex-review.md), [`codex-review-brief.md`](./rounds/004/codex-review-brief.md), and [`decision.md`](./rounds/004/decision.md) with v2 SQLite queries, JSON-parsed time-window log extraction, DB-cost qualification, and **Option C** resolution for `opencode-runtime-fallback@0.3.1` ping-pong.
- **Next**: Implement PR-A on `ai/v2.3-pr-a-p0-runtime`, verify PS 5.1 & PS 7 suites pass, and open PR-A for `@codex review`.
