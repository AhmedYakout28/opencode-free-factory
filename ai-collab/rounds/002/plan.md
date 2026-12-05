# Round 002 Plan — Lean 3-Role Orch + `opencode-dcp` + 3 Quota-Saving Rules (`ai/round-001` / PR #1)

## Goal
Replace the 5-agent debate-heavy loop (`maestro` -> `planner` <-> `critic` -> `executor` -> `verifier` -> `critic` + `planner`) with a lean **3-role Orch architecture** (`maestro`, `executor`, `auditor`), integrate **`opencode-dcp`** for dynamic context pruning, and enforce the 3 quota-saving rules so multi-step tasks complete without exhausting daily free quotas before coding begins.

## Key Changes
1. **Curated GitHub Plugins (`opencode.json`)**:
   - Keep `opencode-runtime-fallback` (`0.3.1`, `youngbinkim0/opencode-fallback`) for error/quota/status fallback.
   - Add `opencode-dcp` (`2.0.6`, `arafays/opencode-dcp`) with `{ allowSubAgents: true, maxContextLimit: "65%", protectedFilePatterns: [".opencode/work/**"] }` for automatic tool-output deduplication/error-purge and model-driven `prune` compression.
2. **Lean 3-Role Crew (`agents/*.md`, `commands/*.md`)**:
   - Combine `maestro` + `planner` into **`maestro`** (`Orch`: researches directly, plans, coordinates; `edit: deny` outside `.opencode/work/**`, `shell: deny`).
   - Keep **`executor`** (`Coder`: implements one phase, runs tests, reports concisely).
   - Combine `critic` + `verifier` into **`auditor`** (`edit: deny` outside `.opencode/work/**`; single-pass `PLAN_AUDIT` and single-pass `PHASE_AUDIT` running real tests + inspecting `git diff`).
   - Retire `agents/planner.md`, `agents/critic.md`, and `agents/verifier.md`.
3. **The 3 Golden Rules**:
   - **Rule 1 — Step 0 Adaptive Triage**: `FAST-TRACK` for 1-2 file clear fixes (skips pre-code plan critique: 3 steps total); `FULL-2-GATE` for larger changes (max 1 plan audit, max 1 fix round per phase before escalating).
   - **Rule 2 — Hard Artifact Size Caps**: `<= 150` lines for `01-plan.md`, `<= 80-100` lines for audit/phase reports, plus `prune` after each passing phase.
   - **Rule 3 — Cross-Family Diversity & Provider-Interleaved Fallback**: Distinct model families across `maestro`, `executor`, `auditor` enforced in `switch-models.ps1` and `health-check.ps1`; round-robin provider interleaving in `workflow/common.ps1` (`Build-ChainForPool`) so fallback index 1 immediately leaves an exhausted provider.

## Queued Future Expansion (Round 003 / Next PR)
Once User connects zero-card free accounts (`NVIDIA NIM`, `Qwen OAuth`, `Groq`, `Cerebras`, `Z.AI`) via `opencode auth login`, add their verified free models into `workflow/allowlist.json` so the round-robin chains automatically rotate across 6+ independent providers.
