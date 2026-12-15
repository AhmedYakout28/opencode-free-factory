# Workflow State

- **Current Round**: `007` (`v2.4` Feature Expansion, Intelligence & UX Upgrade)
- **Shipped Baseline on `main`**: `v2.3.7` @ `05a147f` (`PR #14` merged `2026-12-15` — full `v2.3.0–v2.3.7` stability, benchmark harness, `browser-qa.mjs`, `33/33` PS 5.1 & PS 7 CI green)
- **Live Target Deployment**: `~/.config/opencode` updated to `v2.3.7` (`free-plus-google` opt-in active on live host; repo remains strictly `strict-free-no-copilot`)
- **Active Branch**: `ai/round-007` (Gate-1 Architecture Plan & Decisions PR — do not merge until reviewed)
- **Base Branch**: `main`
- **Status**: `ROUND_007_GATE_1_PLAN_PROPOSED`
- **Locked Scope & Constraints**:
  - **In-OpenCode Visibility Only**: `/factory-status` + CLI Doctor + telemetry-backed progress (`Feature F` Web Dashboard rejected).
  - **Quality-First Orchestration**: Read-only DAG parallelism allowed; `parallel_writers` code editing postponed (Single-Writer Executor preserved).
  - **Role-Mapped Skills (`1–3`/task)**: Categorized community/GitHub packs + compact baseline rules + selective runtime `skill-router.js` (`gsd`/`bmad`/`addy`/`ecc` excluded).
  - **4 Phased Implementation PRs (`Phase 1..4`)** after Gate-1 approval.
- **Next Action**:
  1. Human / ChatGPT reviews [`ai-collab/rounds/007/plan.md`](./rounds/007/plan.md) and [`ai-collab/rounds/007/decision.md`](./rounds/007/decision.md).
  2. Upon Gate-1 approval, begin **Phase 1 (`PR-1`)**: `lib/telemetry.js`, `lib/checkpoint.js`, Progress Monitoring, `/factory-status` + `workflow/factory-status.ps1`, and `lib/workspace-guard.js` Windows `grep` leading-backslash fix.
