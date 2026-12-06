# OpenCode Free Factory v2.1 (Lean 3-Role Orch + DCP Edition)

Verified multi-agent OpenCode workflow combining **3 lean roles** (`maestro`, `executor`, `auditor`), **2 OpenCode V2 plugins** (`opencode-runtime-fallback` + `opencode-dcp`), and **fail-closed billing gates**.

## Architecture Overview (v2.1)

- **Lean 3-Role Crew (`agents/*.md`, 3 distinct live-verified families at `$0.00` cost)**:
  - `maestro` -> `opencode/deepseek-v4.1-flash-free#high` (Orch = Orchestrator + Planner combined; `edit: deny` outside `.opencode/work/**`, `shell: deny`).
  - `executor` -> `opencode/flint-40b-free#high` (Coder; implements one phase cleanly and runs its phase verification command).
  - `auditor` -> `opencode/iceman-free` (Independent cross-family Critic + Verifier combined; `edit: deny` outside `.opencode/work/**`; audits plans once and verifies `git diff` + real test execution).
- **The 3 Quota-Saving Rules**:
  1. **Adaptive Triage (Step 0)**: Small 1-2 file fixes use `FAST-TRACK` (`plan -> execute -> audit`, skipping plan critique); larger features use `FULL-2-GATE` (1 plan audit, max 1 fix round per phase before escalating).
  2. **Hard Size Caps (`<= 150` lines plan, `<= 80-100` lines reports)**: Eliminates multi-round 50KB context bloat before any code is written.
  3. **Cross-Family Diversity & Full Round-Robin Provider Interleaving**: `maestro`, `executor`, and `auditor` must use distinct model families, and `opencode-fallback.jsonc` interleaves fallback candidates round-robin across all enabled providers (`Test-RoundRobinProviderOrder` validates every index of every chain).
- **Built-in `opencode/auto` Smart Router & Cooldown Persistence (`plugins/factory-auto-router.js`)**: Exposes **`Auto (Free Factory - Best per Role & Effort)`** (`opencode/auto`) directly in OpenCode's **Models** picker alongside `build` / `plan` / `maestro`. On each turn it picks the highest-ranked active `$0/0` model for the active role with safe, quota-protected thinking effort (`low` / `medium` / `high` validated against each model's live `variants`). It also bridges `opencode-runtime-fallback@0.3.1`'s upstream `isProviderWideRateLimitError()` limitation (which only detects Anthropic TPM) by persisting server `retryAfterMs` lockouts (`3m–12h`) across restarts for `provider.free-limit`, `free-models-per-day`, and `tenant quota exceeded`, and pre-empts subagents and compaction child sessions off cooled-down providers automatically.
- **4 Bundled Tier-S Skills & Workspace/Ambiguity Guard**: Automatically deploys `concise-output`, `systematic-debugging`, `strict-verification`, and `arabic-web-design-media` to `~/.config/opencode/skills/`. `maestro` enforces a Workspace Guard (no projects inside `%USERPROFILE%` root) and clarifies ambiguous terms before writing `<= 150`-line plans.
- **Curated OpenCode V2 Plugins (`opencode.json`)**:
  - `opencode-runtime-fallback` (`youngbinkim0/opencode-fallback`, v0.3.1): automatic error/rate-limit/`retry_on_errors` fallback across per-agent and global chains.
  - `opencode-dcp` (`arafays/opencode-dcp`, v2.0.6): dynamic context pruning and model-driven `prune` tool across main + subagent sessions (`maxContextLimit: 65%`, protecting `.opencode/work/**`).

## Explicit Cost & Billing Contracts (`workflow/allowlist.json`)

Every model allowed in `opencode.json`, `agents/*.md`, and `opencode-fallback.jsonc` must appear explicitly in `workflow/allowlist.json` with a tracked `cost_class`:

| Preset | Allowed `cost_class` | Policy & Fail-Closed Billing Gate |
|---|---|---|
| **`strict-free-no-copilot`** *(default)* | `zero_billing` | Unconditional zero-billing cloud endpoints only (`opencode/*-free`, `openrouter/*:free`, and verified `$0/0` synced providers). Zero `github-copilot/*` and zero `google/*` routes. |
| `free-plus-dev-tiers` | `zero_billing`, `dev_free_tier_only` | **Fail-closed**: adds zero-card developer free-tier providers (`groq`, `sambanova`, `mistral`); requires `$env:OPENCODE_DEV_FREE_TIERS_CONFIRMED = 'true'`. (`cerebras` excluded because it requires a credit card.) |
| `free-plus-copilot` | `zero_billing`, `copilot_entitlement` | **Not unconditionally zero-billing**: GitHub moved Copilot to **AI Credits usage-based billing (June 2026+)** where included credits can run out and incur overage charges unless additional usage is capped at `$0.00` with stop-usage enabled in GitHub Billing. Fail-closed behind `$env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED = 'true'`. Account billing settings cannot be verified automatically via OAuth. |
| `free-plus-google` | `zero_billing`, `google_free_tier_only` | **Fail-closed**: requires `$env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED = 'true'` confirming an unbilled Google AI Studio project. |
| `free-plus-copilot-and-google` | `zero_billing`, `copilot_entitlement`, `google_free_tier_only` | **Fail-closed**: requires both `$env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED = 'true'` and `$env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED = 'true'`. |

### Provider Verification, Benchmark Ranking & Skills Guides
- **Live-verified zero-billing routes**: `opencode/*` (7 models + controlled fallback) and `openrouter/*:free` (cross-provider fallback verified live).
- **Account-gated / unverified routes on default host**: `github-copilot/*`, `google/*`, and `dev_free_tier_only` (`groq`, `sambanova`, `mistral`) are disabled by default and fail closed unless their confirmation env vars are explicitly set. Do not treat them as live-verified until your own account completes `smoke-test.ps1`.
- **Adding providers & ranking fallback chains**: Run `.\workflow\connect-free-providers.ps1` to connect the **14** free external providers & gateways (`All` or `-Group ExtraGateways`), probe live models (`sync-providers.ps1 -ProbeLive` is required for active admission; non-probed discovery stores metadata candidates in `pending_unverified_candidates` only), rank them per role (`maestro`, `executor`, `auditor`), deploy, and audit skills. See [PROVIDERS-CATALOG.md](./PROVIDERS-CATALOG.md), [MODEL-BENCHMARKS-GUIDE.md](./MODEL-BENCHMARKS-GUIDE.md), and [SKILLS-AND-PLUGINS-GUIDE.md](./SKILLS-AND-PLUGINS-GUIDE.md).

## Honest Privacy Disclosure (Non-ZDR)

> **Important:** Free cloud endpoints (`opencode/*-free`, `openrouter/*:free`, free developer tiers) do **NOT** guarantee enterprise Zero-Data-Retention (ZDR). Never send `service.json`, `auth.json`, API tokens, or regulated PII to free cloud endpoints.

## PowerShell Workflow Commands (PS 5.1 Compatible)

```powershell
# 1. Validate 3-role crew, billing gates, full round-robin interleaving, secret hygiene, and live catalog
powershell -NoProfile -ExecutionPolicy Bypass -File .\workflow\health-check.ps1

# 2. Interactive batch wizard: connect 14 free external providers/gateways, auto-sync, deploy & audit skills
.\workflow\connect-free-providers.ps1 -StatusOnly
.\workflow\connect-free-providers.ps1 -Group ExtraGateways
.\workflow\connect-free-providers.ps1 -AuditSkills

# 3. Dynamically admit $0/0 tool-call models from newly connected OpenCode providers & rebuild chains (-ProbeLive required to activate)
.\workflow\sync-providers.ps1 -ProbeLive
# Or include verified zero-card developer free tiers:
$env:OPENCODE_DEV_FREE_TIERS_CONFIRMED = 'true'
.\workflow\sync-providers.ps1 -ProbeLive -IncludeDevFreeTiers

# 3. Inspect active models or switch role / preset (strict-free-no-copilot is default)
.\workflow\switch-models.ps1 -List
.\workflow\switch-models.ps1 -Agent auditor -Model opencode/hy4-flash-free

# Enable Copilot AI Credits fallback ONLY after setting $0 stop-usage budget in GitHub Billing:
$env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED = 'true'
.\workflow\switch-models.ps1 -Preset free-plus-copilot

# 4. Run isolated deploy, rollback, billing-gate, interleaving, and secret-scan regression tests
.\workflow\test-deploy.ps1

# 5. Preview, deploy cleanly to ~/.config/opencode, or rollback
.\workflow\deploy.ps1 -WhatIf
.\workflow\deploy.ps1 -ReloadService
.\workflow\deploy.ps1 -Rollback latest

# 6. Run live completion + read/edit tool-call + status-only + cross-provider OpenRouter fallback smoke tests
.\workflow\smoke-test.ps1

# 7. Show dashboard (with optional -SyncProviders) / launch OpenCode
.\workflow\start-factory.ps1 -NoOpenCode
```
