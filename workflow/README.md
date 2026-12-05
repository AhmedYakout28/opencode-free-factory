# OpenCode Free Factory v2.1 (Lean 3-Role Orch + DCP Edition)

Verified multi-agent OpenCode workflow combining **3 lean roles** (`maestro`, `executor`, `auditor`), **2 complementary OpenCode V2 plugins** (`opencode-runtime-fallback` + `opencode-dcp`), and **3 quota-saving engineering rules** on zero-paid-spend cloud models.

## Architecture Overview (v2.1)

- **Lean 3-Role Crew (`agents/*.md`, 3 distinct live-verified families at `$0.00` cost)**:
  - `maestro` -> `opencode/deepseek-v4.1-flash-free#high` (Orch = Orchestrator + Planner combined; `edit: deny` outside `.opencode/work/**`, `shell: deny`).
  - `executor` -> `opencode/flint-40b-free#high` (Coder; implements one phase cleanly and runs its phase verification command).
  - `auditor` -> `opencode/iceman-free` (Independent cross-family Critic + Verifier combined; `edit: deny` outside `.opencode/work/**`; audits plans once and verifies `git diff` + real test execution).
- **The 3 Golden Rules**:
  1. **Adaptive Triage (Step 0)**: Small 1-2 file fixes use `FAST-TRACK` (`plan -> execute -> audit`, skipping plan critique); larger features use `FULL-2-GATE` (1 plan audit, max 1 fix round per phase before escalating).
  2. **Hard Size Caps (`<= 150` lines plan, `<= 80-100` lines reports)**: Eliminates multi-round 50KB context bloat before any code is written.
  3. **Cross-Family Diversity & Provider-Interleaved Fallback**: `maestro`, `executor`, and `auditor` must use distinct model families, and `opencode-fallback.jsonc` interleaves fallback candidates round-robin by provider (`opencode/*` -> `openrouter/*:free` -> `github-copilot/*`) with `retry_on_errors` so provider quota exhaustion jumps to another provider immediately.
- **Curated OpenCode V2 Plugins (`opencode.json`)**:
  - `opencode-runtime-fallback` (`youngbinkim0/opencode-fallback`): automatic error/rate-limit/status fallback across per-agent and global chains.
  - `opencode-dcp` (`arafays/opencode-dcp`, v2.0.6): dynamic context pruning and model-driven `prune` tool across main + subagent sessions (`maxContextLimit: 65%`, protecting `.opencode/work/**`) to cut redundant tool-output tokens.
  - *Optional future add-on (Round 002)*: `opencode-qwen-auth` (`foxswat/opencode-qwen-auth`) for zero-card Qwen OAuth free daily quota, alongside zero-card developer keys (`NVIDIA NIM`, `Groq`, `Cerebras`, `Z.AI`).

## Explicit Cost & Entitlement Contracts (`workflow/allowlist.json`)

Every model allowed in `opencode.json`, `agents/*.md`, and `opencode-fallback.jsonc` must appear explicitly in `workflow/allowlist.json` with a tracked `cost_class`:

| Preset | Allowed `cost_class` | Policy Guarantee |
|---|---|---|
| `free-plus-copilot` (default) | `zero_billing`, `copilot_entitlement` | Uses `opencode/*-free` (Tier 1) + `openrouter/*:free` (Tier 2) + `github-copilot/*` safety net (Tier 3), provider-interleaved. Excludes `google/*` unless opted in. |
| `strict-free-no-copilot` | `zero_billing` | Zero `github-copilot/*` and zero `google/*` entries. Only `opencode/*-free` and `:free$` OpenRouter endpoints. |
| `free-plus-copilot-and-google` | `zero_billing`, `copilot_entitlement`, `google_free_tier_only` | **Fail-closed**: requires `$env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED = 'true'` to prevent accidental billing on a paid GCP project. |

## Honest Privacy Disclosure (Non-ZDR)

> **Important:** Free cloud endpoints (`opencode/*-free`, `openrouter/*:free`) do **NOT** guarantee enterprise Zero-Data-Retention (ZDR). Never send `service.json`, `auth.json`, API tokens, or regulated PII to free cloud endpoints.

## PowerShell Workflow Commands (PS 5.1 Compatible)

```powershell
# 1. Validate 3-role crew, cross-family rules, interleaving, retry_on_errors, secrets, and catalog
powershell -NoProfile -ExecutionPolicy Bypass -File .\workflow\health-check.ps1

# 2. Inspect active models and fallback chain depths
.\workflow\switch-models.ps1 -List

# 3. Switch a role's primary model (enforces allowlist + cross-family separation + live catalog)
.\workflow\switch-models.ps1 -Agent auditor -Model opencode/hy4-flash-free

# 4. Toggle Copilot fallback on/off
.\workflow\switch-models.ps1 -Preset strict-free-no-copilot
.\workflow\switch-models.ps1 -Preset free-plus-copilot

# 5. Test reversible deploy, rollback, HOME alignment, semver CLI sort, missing-file abort, and gho_ check
.\workflow\test-deploy.ps1

# 6. Preview, deploy cleanly to ~/.config/opencode (backing up retired split agents), or rollback
.\workflow\deploy.ps1 -WhatIf
.\workflow\deploy.ps1 -ReloadService
.\workflow\deploy.ps1 -Rollback latest

# 7. Run bounded live completion + read tool-call + status-only retry_on_errors fallback smoke tests
.\workflow\smoke-test.ps1

# 8. Show dashboard / launch OpenCode
.\workflow\start-factory.ps1 -NoOpenCode
```
