# Workflow State

- **Current Round**: `007` (`v2.4` Feature Expansion, Intelligence & UX Upgrade — **COMPLETE**)
- **Shipped Baseline on `main`**: `v2.4.0` — Phases 1–4 merged (`PR #16` @ `35320ba`, `PR #17` @ `39d27d1`, `PR #18` @ `fda3dfb`, `PR #19` @ `d42f234`), all verified (`37/37` suites, `46` managed files) on Windows PowerShell 5.1 & PowerShell 7 CI
- **Live Target Deployment**: `~/.config/opencode` updated to `v2.4` (`free-plus-google` opt-in active on live host; repo remains strictly `strict-free-no-copilot`)
- **Active Branch**: `docs/v2.4-open-source-release-readme` (Final open-source README/docs polish -> `v2.4.0` release tag)
- **Base Branch**: `main` (`d42f234`)
- **Status**: `ROUND_007_V2_4_COMPLETE`
- **Locked Scope & Constraints**:
  - **In-OpenCode Visibility Only**: `/factory-status` + CLI Doctor + telemetry-backed progress (`Feature F` Web Dashboard rejected).
  - **Quality-First Orchestration**: Read-only DAG parallelism allowed (`maxReadOnlyConcurrency = 2`, max `1` `auditor`, `Single-Writer` Executor preserved).
  - **Role-Mapped Skills (`1–3`/task)**: Categorized 18-skill community/GitHub packs + compact baseline rules + runtime `lib/skill-router.js` (`gsd`/`bmad`/`addy`/`ecc` excluded).
  - **Data-Gated Phase 4**: `OPENCODE_ADAPTIVE_RANKING` defaults off (`minSamples >= 10`, hysteresis `4`, role-isolated); `opencode.json` preserves `maxContextLimit: "65%"` until controlled A/B runs justify changes.
- **Next Action**:
  1. Finalize open-source release docs PR, tag `v2.4.0`, and deploy final tree live.
