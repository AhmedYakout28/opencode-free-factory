# OpenCode Free Factory v2 (Clean Cloud-Only Edition)

Verified multi-agent OpenCode workflow running on live-tested free cloud models (`opencode-runtime-fallback` single-plugin architecture), replacing the broken v1 3-plugin / 11-provider / Ollama bundle.

## Architecture Overview

- **Single Fallback Plugin**: Only `opencode-runtime-fallback` is configured in `opencode.json`. Competing routers (`opencode-model-router`, `free-model-router.ts`) and local runners (`ollama/`, `lmstudio/`, `vllm/`) were removed.
- **Primary Agent Models** (`agents/*.md`, 5 distinct live-verified families at `$0.00` cost):
  - `maestro` -> `opencode/deepseek-v4.1-flash-free#high`
  - `planner` -> `opencode/nemotron-3.5-super-vl-free#high`
  - `critic` -> `opencode/iceman-free`
  - `executor` -> `opencode/flint-40b-free#high`
  - `verifier` -> `opencode/hy4-flash-free`
- **Quota-Conscious Loop (`agents/maestro.md`)**: 1 mandatory critique round (`APPROVE` proceeds after incorporating notes; 2nd round only on `REVISE`) and 1 post-phase `critic` review after `verifier` (`planner` called only on architectural redesigns).
- **Deterministic Fallback Chains (`opencode-fallback.jsonc`)**: Global chain of 10 unique `BaseId`s and per-agent chains of 8 unique `BaseId`s with `max_fallback_attempts: 10`, strictly excluding each agent's own primary `BaseId` (`model#high` never falls back to `model`).

## Explicit Cost & Entitlement Contracts (`workflow/allowlist.json`)

Every model allowed in `opencode.json`, `agents/*.md`, and `opencode-fallback.jsonc` must appear explicitly in `workflow/allowlist.json` with a tracked `cost_class`:

| Preset | Allowed `cost_class` | Policy Guarantee |
|---|---|---|
| `free-plus-copilot` (default) | `zero_billing`, `copilot_entitlement` | Uses `opencode/*-free` (Tier 1) + `openrouter/*:free` (Tier 2) + `github-copilot/*` safety net (Tier 3). Excludes `google/*` unless explicitly opted in. |
| `strict-free-no-copilot` | `zero_billing` | Zero `github-copilot/*` and zero `google/*` entries. Only `opencode/*-free` and `:free$` OpenRouter endpoints. |
| `free-plus-copilot-and-google` | `zero_billing`, `copilot_entitlement`, `google_free_tier_only` | **Fail-closed**: requires `$env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED = 'true'` to prevent accidental billing on a paid GCP project. |

### Known Account Notes
- **OpenRouter `:free` cap**: Accounts without `$10` lifetime credit have a `50 requests/day` limit on `openrouter/*:free`. For that reason, zero agents use `openrouter/*:free` as their primary model; OpenRouter sits in Tier 2 fallback (`opencode-runtime-fallback` detects `free-models-per-day` provider-wide rate limits and skips remaining OpenRouter candidates cleanly).
- **GitHub Copilot Tier 3**: If the signed-in GitHub OAuth account does not have an active Copilot subscription entitlement, OpenCode reports `ModelUnavailableError` and `opencode-runtime-fallback` skips Copilot entries safely.

## Honest Privacy Disclosure (Non-ZDR)

> **Important:** Free cloud endpoints (`opencode/*-free`, `openrouter/*:free`) do **NOT** guarantee enterprise Zero-Data-Retention (ZDR). Prompts, code snippets, and tool outputs may be logged or used under provider free-tier terms. Never send production credentials, API tokens, `service.json`, or regulated PII to free cloud endpoints.

## PowerShell Workflow Commands (PS 5.1 Compatible)

Run from the repo root (or deployed `~/.config/opencode`):

```powershell
# 1. Validate configs, allowlist compliance, secret hygiene, and live catalog
powershell -NoProfile -ExecutionPolicy Bypass -File .\workflow\health-check.ps1

# 2. Inspect active models and fallback chain depths
.\workflow\switch-models.ps1 -List

# 3. Switch an agent's primary model (validated against allowlist + live catalog)
.\workflow\switch-models.ps1 -Agent executor -Model opencode/deepseek-v4.1-flash-free

# 4. Toggle Copilot fallback on/off
.\workflow\switch-models.ps1 -Preset strict-free-no-copilot
.\workflow\switch-models.ps1 -Preset free-plus-copilot

# 5. Test reversible deploy + rollback in isolated temp directories (no live changes)
.\workflow\test-deploy.ps1

# 6. Preview, deploy cleanly to ~/.config/opencode, reload service, or rollback
.\workflow\deploy.ps1 -WhatIf
.\workflow\deploy.ps1 -ReloadService
.\workflow\deploy.ps1 -Rollback latest

# 7. Run bounded live completion + read tool-call + controlled fallback smoke tests
.\workflow\smoke-test.ps1

# 8. Show dashboard / launch OpenCode
.\workflow\start-factory.ps1 -NoOpenCode
```
