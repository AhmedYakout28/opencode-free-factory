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
- **Current `main` Baseline**: `v2.4.0` (`37/37` PS 5.1 & PS 7 suites passing across `46` managed files)
- **Live OpenCode Config Target**: `<user-home>/.config/opencode`
- **Core Regression Gate**: `.\workflow\health-check.ps1` + `.\workflow\test-deploy.ps1` on both Windows PowerShell 5.1 and PowerShell 7
- **Hard Rules**: Never push directly to `main`; never merge PRs without explicit Human approval; keep repo `opencode-fallback.jsonc` on `strict-free-no-copilot`; keep `OPENCODE_ADAPTIVE_RANKING` opt-in and `maxContextLimit: "65%"` unless A/B thresholds pass; never implement a Web Dashboard or multi-writer code parallelism without changing [`decision.md`](./rounds/007/decision.md); qualify local `db_cost = $0.0000` vs `UNVERIFIED_EXTERNAL_BILLING`.

## Current Checkpoint

- **Completed**:
  - Merged `PR #15` (Gate-1 `v2.4` plan), `PR #16` (Phase 1 @ `35320ba`), `PR #17` (Phase 2 @ `39d27d1`), `PR #18` (Phase 3 @ `fda3dfb`), and `PR #19` (Phase 4 @ `d42f234`) into `main`.
  - Delivered complete `v2.4` suite (`lib/telemetry.js`, `lib/checkpoint.js`, `lib/watchdog.js`, `lib/skill-router.js`, `lib/task-graph.js`, `lib/adaptive-ranking.js`, `/factory-status`, `/brainstorm`, `18` community skill packs, and `37/37` regression suites).
- **Next**:
  1. Merge release documentation PR, publish tag `v2.4.0`, and deploy final tree live.
