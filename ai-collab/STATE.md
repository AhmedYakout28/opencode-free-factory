# Workflow State

- **Current Round**: `007` (`v2.4` Feature Expansion, Intelligence & UX Upgrade)
- **Shipped Baseline on `main`**: `v2.4` Phases 1–3 merged (`PR #16` @ `35320ba`, `PR #17` @ `39d27d1`, `PR #18` @ `fda3dfb`) and deployed live (`36/36` PS 5.1 & PS 7 CI green)
- **Live Target Deployment**: `~/.config/opencode` updated to `v2.4` Phase 3 (`free-plus-google` opt-in active on live host; repo remains strictly `strict-free-no-copilot`)
- **Active Branch**: `feat/v2.4-phase4-adaptive-ab-optimization` (`v2.4` Phase 4 — `lib/adaptive-ranking.js` opt-in adaptive quality + controlled `opencode-dcp` A/B gates)
- **Base Branch**: `main` (`fda3dfb`)
- **Status**: `ROUND_007_PHASE_4_READY_FOR_REVIEW`
- **Locked Scope & Constraints**:
  - **In-OpenCode Visibility Only**: `/factory-status` + CLI Doctor + telemetry-backed progress (`Feature F` Web Dashboard rejected).
  - **Quality-First Orchestration**: Read-only DAG parallelism allowed (`maxReadOnlyConcurrency = 2`, max `1` `auditor`, `Single-Writer` Executor preserved).
  - **Role-Mapped Skills (`1–3`/task)**: Categorized 18-skill community/GitHub packs + compact baseline rules + runtime `lib/skill-router.js` (`gsd`/`bmad`/`addy`/`ecc` excluded).
  - **Data-Gated Phase 4**: `OPENCODE_ADAPTIVE_RANKING` defaults off (`minSamples >= 10`, hysteresis `4`); `opencode.json` preserves `maxContextLimit: "65%"` until controlled A/B runs justify changes.
- **Next Action**:
  1. Complete independent review (`debate-review`) and human sign-off on **PR #19** before merging `v2.4` Phase 4.
