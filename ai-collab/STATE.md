# Workflow State

- **Current Round**: `007` (`v2.4` Feature Expansion, Intelligence & UX Upgrade)
- **Shipped Baseline on `main`**: `v2.4` Phase 1 (`PR #16` @ `35320ba`) & Phase 2 (`PR #17` @ `39d27d1`) merged and deployed live (`35/35` PS 5.1 & PS 7 CI green)
- **Live Target Deployment**: `~/.config/opencode` updated to `v2.4` Phase 2 (`free-plus-google` opt-in active on live host; repo remains strictly `strict-free-no-copilot`)
- **Active Branch**: `feat/v2.4-phase3-brainstorm-task-graph` (`v2.4` Phase 3 — `/brainstorm` + Read-Only Task DAG `lib/task-graph.js` + router guard)
- **Base Branch**: `main` (`39d27d1`)
- **Status**: `ROUND_007_PHASE_3_IN_PROGRESS`
- **Locked Scope & Constraints**:
  - **In-OpenCode Visibility Only**: `/factory-status` + CLI Doctor + telemetry-backed progress (`Feature F` Web Dashboard rejected).
  - **Quality-First Orchestration**: Read-only DAG parallelism allowed (`maxReadOnlyConcurrency = 2`); `parallel_writers` code editing postponed (Single-Writer Executor preserved).
  - **Role-Mapped Skills (`1–3`/task)**: Categorized 18-skill community/GitHub packs + compact baseline rules + runtime `lib/skill-router.js` (`gsd`/`bmad`/`addy`/`ecc` excluded).
  - **4 Phased Implementation PRs (`Phase 1..4`)** per approved Gate-1 plan.
- **Next Action**:
  1. Complete **Phase 3 (`PR-3`)** verification (`health-check.ps1` + `36/36` `test-deploy.ps1` on PS 5.1 & PS 7 + CI).
  2. Proceed to **Phase 4 (`PR-4`)** controlled A/B experiments (`OPENCODE_ADAPTIVE_RANKING` & DCP threshold) after Phase 3 sign-off.
