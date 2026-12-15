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
- **Current `main` Baseline**: `v2.4` Phase 2 @ `39d27d1` (`35/35` PS 5.1 & PS 7 suites passing)
- **Active Branch**: `feat/v2.4-phase3-brainstorm-task-graph` (`v2.4` Phase 3 implementation)
- **Live OpenCode Config Target**: `<user-home>/.config/opencode`
- **Core Regression Gate**: `.\workflow\health-check.ps1` + `.\workflow\test-deploy.ps1` on both Windows PowerShell 5.1 and PowerShell 7
- **Hard Rules**: Never push directly to `main`; never merge PRs without explicit Human approval; keep repo `opencode-fallback.jsonc` on `strict-free-no-copilot`; never implement a Web Dashboard or multi-writer code parallelism without changing [`decision.md`](./rounds/007/decision.md); qualify local `db_cost = $0.0000` vs `UNVERIFIED_EXTERNAL_BILLING`.

## Current Checkpoint

- **Completed**:
  - Merged `PR #15` (Gate-1 `v2.4` plan), `PR #16` (Phase 1 @ `35320ba`), and `PR #17` (Phase 2 @ `39d27d1` with Debate Review fixes) to `main` and deployed live to `~/.config/opencode`.
  - Delivered `lib/telemetry.js`, `lib/checkpoint.js`, `lib/watchdog.js`, `lib/skill-router.js`, `/factory-status`, `workflow/factory-status.ps1`, and 18 categorized community skills.
- **Next**:
  1. Finalize **Phase 3 (`PR-3`)**: `/brainstorm`, `lib/task-graph.js` read-only DAG validator & executor, router read-only concurrency guard & cancellation propagation, and Suite 36 regression coverage.
  2. Begin **Phase 4 (`PR-4`)**: Controlled A/B benchmarks for Adaptive Ranking (`OPENCODE_ADAPTIVE_RANKING`) and `opencode-dcp` threshold (`65%` baseline).
