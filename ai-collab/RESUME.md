# Resume Checkpoint — Model-Agnostic GitHub Handoff

Any new agent session (Claude, GPT/Codex, Gemini, OpenCode) taking over this repository MUST read files in this exact order before making changes:

1. [`ai-collab/PROTOCOL.md`](./PROTOCOL.md)
2. [`ai-collab/ROLES.md`](./ROLES.md)
3. [`ai-collab/STATE.md`](./STATE.md)
4. [`ai-collab/rounds/007/plan.md`](./rounds/007/plan.md)
5. [`ai-collab/rounds/007/decision.md`](./rounds/007/decision.md)

## Quick Facts

- **Active Repository**: `https://github.com/AhmedYakout28/opencode-free-factory` (Public, MIT)
- **Local Repo Path**: `<workspace-root>/opencode-free-factory`
- **Current `main` Baseline**: `v2.3.7` @ `05a147f` (`33/33` PS 5.1 & PS 7 suites passing)
- **Active Planning Branch**: `ai/round-007` (`v2.4` Gate-1 architecture & roadmap — docs only)
- **Live OpenCode Config Target**: `<user-home>/.config/opencode`
- **Core Regression Gate**: `.\workflow\health-check.ps1` + `.\workflow\test-deploy.ps1` on both Windows PowerShell 5.1 and PowerShell 7
- **Hard Rules**: Never push directly to `main`; never merge PRs without explicit Human approval; keep repo `opencode-fallback.jsonc` on `strict-free-no-copilot`; never implement a Web Dashboard or multi-writer code parallelism without changing [`decision.md`](./rounds/007/decision.md); qualify local `db_cost = $0.0000` vs `UNVERIFIED_EXTERNAL_BILLING`.

## Current Checkpoint

- **Completed**:
  - Merged `PR #14` (`v2.3.7` @ `05a147f`) to `main` and deployed live to `~/.config/opencode`.
  - Authored full `v2.4` Gate-1 reconnaissance, 12-deliverable architecture plan ([`rounds/007/plan.md`](./rounds/007/plan.md)), Role × Skill matrix, and decision log ([`rounds/007/decision.md`](./rounds/007/decision.md)).
- **Next**:
  1. Wait for Gate-1 review/approval on the `ai/round-007` PR.
  2. Start Gate 2 **Phase 1 (`PR-1`)** on a clean implementation branch from `main` after Gate-1 sign-off.
