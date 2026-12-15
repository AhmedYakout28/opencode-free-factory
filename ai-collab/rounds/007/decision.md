# Round `007` Decision Log (`v2.4` Gate 1 — Architecture & User Choices)

- **Date**: `2026-12-15`
- **Baseline**: `main` @ `v2.3.7` (`05a147f2e3a788cd016ecef68804769863c0d9be`, `PR #14` merged and deployed live)
- **Branch**: `ai/round-007`
- **Decision Source**: Human interactive `grill-me` alignment + repository reconnaissance

---

## Locked Gate-1 Decisions

| # | Topic | Decision | Status | Rationale |
|---|---|---|---|---|
| **D1** | **Merge & Deploy `v2.3.7` First** | Merged `PR #14` -> `main` (`05a147f`) and deployed live (`free-plus-google` retained on live target only) before branching `ai/round-007` | `ACCEPTED & COMPLETED` | Prevents planning `v2.4` on stale `v2.3.4`/`v2.3.6` assumptions; ensures every `v2.3` regression fix is baseline |
| **D2** | **Phased Small PR Delivery** | Deliver `v2.4` across **4 sequential, independently verifiable PRs** after Gate-1 plan approval (`Phase 1..4`) | `ACCEPTED` | Isolates risk, keeps diffs reviewable, verifies PS 5.1 + PS 7 CI + live runtime per phase |
| **D3** | **No Web Dashboard (`Feature F`)** | **Reject** local web server/UI; render all status, checkpoints, cooldowns, explainability, and errors inside OpenCode (`/factory-status`) + read-only PowerShell CLI | `ACCEPTED` | Matches user preference for zero-port, in-IDE operational visibility and avoids extra runtime surface |
| **D4** | **Quality-First Single-Writer (`Feature E`)** | Enable **Safe Read-Only Parallelism** (research/inspection DAG); **postpone multi-worktree parallel code writers (`parallel_writers`)** | `ACCEPTED` | Prioritizes correctness and clean diffs over risky concurrent writes by free models; speedups come from Checkpoint 2.0 & Watchdog |
| **D5** | **Bounded Safe Watchdog (`Feature B`)** | Watchdog alerts `maestro` and triggers idempotent Checkpoint recovery on true stalls; **never kills arbitrary/unverified PIDs** (only verified owned preview PIDs via `executor-guard.js`) | `ACCEPTED` | Eliminates false kills of slow reasoning models while recovering hung sessions/orphan servers safely |
| **D6** | **Role-Mapped Global & GitHub Skills (`Feature K`)** | Package curated GitHub skills into categorized packs in `install-community-skills.ps1`, compact core rules in `AGENTS.md`/`agents/*.md`, runtime selective `1–3` skill router (`lib/skill-router.js`), and exclude competing frameworks (`gsd`/`bmad`/`addy`/`ecc`) | `ACCEPTED` | Gives `maestro`, `executor`, and `auditor` frontier engineering discipline without prompt bloat |
| **D7** | **Data-Gated Adaptive Ranking & DCP (`Features J, L`)** | Defer `OPENCODE_ADAPTIVE_RANKING` activation and any change to `opencode-dcp` `maxContextLimit: "65%"` until Phase 4 controlled A/B tests (`>= 10` samples/route) prove net benefit | `ACCEPTED` | Prevents regressions or unstable routing from small-sample noise |
| **D8** | **Windows `grep` Regex Fix (`lib/workspace-guard.js`)** | Include fix in **Phase 1 (`PR-1`)** so `grep` patterns starting with escaped regex tokens (`\.`, `\$`, `\[`) aren't misclassified as Windows absolute paths (`pattern_traversal`) | `ACCEPTED` | Real friction observed in `PR #14` Debate Review runtime logs; low-risk surgical fix in Phase 1 |
