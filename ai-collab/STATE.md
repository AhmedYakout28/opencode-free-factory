# Workflow State

- **Current Round**: `008` (`v2.5` Phases 1–4 implemented — PRs #22, #23, #24, #25, #26 open & unmerged awaiting owner approval)
- **Baseline on main**: `v2.4.1` @ `313b935`
- **PR Stack (Do NOT merge autonomously)**:
  - PR #22 (`feat/v2.5-phase1-output-compression` -> `main`): Token compression (`lib/output-compressor.js`, `rtk` discovery, `caveman-mode`, telemetry savings, Suite 39)
  - PR #23 (`feat/v2.5-phase2-verified-free-providers` -> PR #22): Fail-closed `Get-ProviderAdmission` (`tos_policy` + `hard_stop_verified`), candidates/pending/rejected/permanent-exclusions, `06b-ProviderAdmission`, Suite 40
  - PR #24 (`fix/v2.5-readonly-declared-roots` -> PR #23): Maestro read-only visibility of declared `STATE.md` project roots, Suite 41
  - PR #25 (`feat/v2.5-phase3-omniroute-multikey` -> PR #24): Optional `omniroute` cloud-proxy gateway + multi-key pool cooldown isolation, Suite 42
  - PR #26 (`feat/v2.5-phase4-quota-bench-docs` -> PR #25): Daily quota visibility, `workflow/compression-benchmark.mjs`, `workflow/v24-feature-proof.ps1`, hillclimb integration, docs, Suite 43
- **Reports**: [Plan](./rounds/008/plan.md) · [Decisions](./rounds/008/decision.md) · [v2.4 Feature Proof & Stress Report](./rounds/008/v24-feature-proof-and-stress-report.md)
- **Next Action**: Review CI on `ai/round-008` (all 43 suites, PS 5.1 & PS 7), merge PRs in order after owner approval, then run `.\workflow\deploy.ps1 -ReloadService` to deploy `v2.5` live.
