# OpenCode Free Factory v2.2

> **Zero-cost, fail-closed multi-agent orchestration for OpenCode** — pairing a **Lean 3-Role Cross-Family Crew** (`maestro`, `executor`, `auditor`), **`opencode/auto` Smart Role & Effort Routing**, **persisted provider cooldowns**, **Dynamic Context Pruning**, and **Dynamic Skill Auto-Discovery**.

[![Windows PowerShell 5.1 CI](https://github.com/AhmedYakout28/opencode-free-factory/actions/workflows/ci.yml/badge.svg)](https://github.com/AhmedYakout28/opencode-free-factory/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

---

## Key Capabilities

- **Lean 3-Role Cross-Family Crew (`agents/*.md`)**:
  - **`maestro`** (*Orchestrator + Planner*): Enforces Step-0 Adaptive Triage (`FAST-TRACK` vs `FULL-2-GATE`), Workspace & Ambiguity Safety Gate, and a hard `<= 150`-line plan cap (`edit: deny` outside `.opencode/work/**`, `shell: deny`).
  - **`executor`** (*Coder*): Implements one phase at a time with bounded reads, batched verification commands, and proactive `prune` calls.
  - **`auditor`** (*Critic + Verifier*): Independent cross-family model (`edit: deny` outside `.opencode/work/**`) performing 1-pass plan critique, live test execution, and semantic `git diff` auditing with a **1-Strike Fix Cap**.
- **Built-in `opencode/auto` Smart Router (`plugins/factory-auto-router.js`)**:
  - Dynamically selects the top-ranked healthy `$0/0` model per role and prompt complexity with quota-safe effort variants (`low` / `medium` / `high`).
  - Persists server `retryAfterMs` lockouts (`3m` to `12h`) in `factory-auto-cooldown.state.json` across restarts and pre-empts subagents and compaction sessions off rate-limited providers.
- **Multi-Provider Round-Robin Failover & Context Pruning (`opencode.json`)**:
  - **`opencode-runtime-fallback`** (`0.3.1`): Automatic failover on `401/402/408/429/500/502/503/504/529` and quota/tenant error patterns across provider-interleaved chains.
  - **`opencode-dcp`** (`2.0.6`): Dynamic Context Pruning (`maxContextLimit: "65%"`, `allowSubAgents: true`), protecting `.opencode/work/**` artifacts on disk.
- **Dynamic Skill Auto-Discovery (`workflow/deploy.ps1`) + Curated Community Pack**:
  - Deploys 4 ultra-lean Tier-S bundled skills (`concise-output`, `arabic-web-design-media`, `systematic-debugging`, `strict-verification`) and auto-discovers each user's local community/IDE skills into the live deployed `AGENTS.md` without polluting the repo.
  - Includes an optional 1-command installer ([`workflow/install-community-skills.ps1`](./workflow/install-community-skills.ps1)) for 10 verified community skills via git sparse-checkout.

---

## System Architecture

```mermaid
flowchart TD
    U["User / OpenCode CLI (opencode/auto or /build)"] --> R["factory-auto-router.js (Role + Effort Picker)"]
    R -->|"Healthy route found"| C["3-Role Cross-Family Crew"]
    R -->|"All routes cooled"| E["NoHealthyRouteError (Fail-Closed Gate)"]

    subgraph C["3-Role Cross-Family Crew"]
        M["maestro (Orch + Planner)"] -->|"01-plan.md <= 150 lines"| EX["executor (Coder)"]
        EX -->|"phase-N-report.md"| AU["auditor (Critic + Verifier)"]
        AU -->|"1-Strike Fix Cap"| EX
    end

    C --> FB["opencode-runtime-fallback (Round-Robin Multi-Provider Failover)"]
    C --> DCP["opencode-dcp (Dynamic Context Pruning @ 65%)"]
    FB -->|"429 / Quota / Retry"| CD["factory-auto-cooldown.state.json (3m-12h Lockout)"]
    CD -->|"Pre-empt child sessions"| R
    FB --> POOL["Zero-Billing Cloud Pool (opencode/*-free, openrouter/*:free, kilo, nvidia, tokenharbor, inferx, cohere, zai)"]
```

---

## Production Stress-Test Results

Evaluated on a real full-stack bilingual web project (`76` generated files) running completely on `$0/0` free cloud routes, followed by forensic hardening of all discovered bottlenecks:

| Metric | Observed Result | Notes |
|---|---:|---|
| **Total Tokens Processed** | **109.3M tokens** | Across planning, implementation, tool calls, and verification |
| **Agent Sessions** | **31 sessions** | Main + subagent + compaction child sessions (`76` files built) |
| **Model-Switched Events** | **132 events** | Verified `model-switched` events in `opencode.db` across role routing, cooldown pre-emption, and provider fallback |
| **Fatal Quota Exhaustions** | **0** | Zero broken sessions; cooldown persistence prevents retry storms |
| **Total API Billing Cost** | **\$0.00** | Strictly verified zero-billing routes at every step |

---

## Fail-Closed Billing Gates & `NoHealthyRouteError`

Every model permitted at runtime must appear in [`workflow/allowlist.json`](./workflow/allowlist.json) with an explicit `cost_class`. Paid or account-gated routes **fail closed** unless explicitly confirmed via environment variables:

| Preset | Allowed `cost_class` | Default State | Required Gate Env Var |
|---|---|---|---|
| **`strict-free-no-copilot`** | `zero_billing` | **Active Default** | None (unconditional `$0/0` cloud routes only) |
| `free-plus-dev-tiers` | `zero_billing`, `dev_free_tier_only` | Blocked | `OPENCODE_DEV_FREE_TIERS_CONFIRMED=true` |
| `free-plus-copilot` | `zero_billing`, `copilot_entitlement` | Blocked | `OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true` |
| `free-plus-google` | `zero_billing`, `google_free_tier_only` | Blocked | `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true` |
| `free-plus-copilot-and-google` | `zero_billing`, `copilot_entitlement`, `google_free_tier_only` | Blocked | Both Copilot and Google confirmation env vars |

### Fail-Closed Routing Guarantee (`NoHealthyRouteError`)
When every eligible model or provider in the active preset is in active cooldown, `selectOptimalRoute()` throws `NoHealthyRouteError` (`code: "NO_HEALTHY_ROUTE"`, carrying `cooledCount`, `earliestRetryAtMs`, and `retryAfterMs`). The router **never** silently downgrades to paid models, unprobed `pending_unverified_candidates`, or disabled billing classes, and logs a structured `no_healthy_route` audit event.

> **Honest Privacy Disclosure (Non-ZDR)**: Free cloud inference endpoints do **not** guarantee enterprise Zero-Data-Retention (ZDR). Never commit or transmit `service.json`, `auth.json`, API tokens, or regulated PII to free cloud endpoints.

---

## Quick Start (Windows PowerShell 5.1+)

```powershell
# 1. Clone the repository
git clone https://github.com/AhmedYakout28/opencode-free-factory.git

# 2. Enter the repository directory
Set-Location .\opencode-free-factory

# 3. Validate, back up existing config, deploy to ~/.config/opencode, auto-discover local skills, and reload
.\workflow\deploy.ps1 -ReloadService
```

### Optional Next Steps

```powershell
# Optional: Connect additional free external providers
.\workflow\connect-free-providers.ps1

# Optional: Install the 10 curated community skills, then refresh deployed AGENTS.md
.\workflow\install-community-skills.ps1
.\workflow\deploy.ps1 -ReloadService
```

### macOS / Linux Compatibility Note
- All core runtime assets (`opencode.json`, `opencode-fallback.jsonc`, `plugins/factory-auto-router.js`, `agents/*.md`, `commands/*.md`, `skills/`, `AGENTS.md`) are **100% OS-agnostic** JSON, ESM JavaScript, and Markdown.
- The `workflow/*.ps1` automation scripts target Windows PowerShell 5.1; on macOS/Linux you can run them using PowerShell 7 (`pwsh`) or copy the core files directly into `~/.config/opencode/` and run `opencode reload`.

---

## Documentation & Regression Suite

- [Workflow Operations Guide](./workflow/README.md) — Health checks, model switching, provider sync (`-ProbeLive`), and live smoke tests
- [Skills & Plugins Guide](./workflow/SKILLS-AND-PLUGINS-GUIDE.md) — Tier-S skills, Dynamic Skill Auto-Discovery, and the 10-skill community catalog
- [Providers Catalog](./workflow/PROVIDERS-CATALOG.md) — 14 supported zero-card free providers & extra gateways
- [Model Benchmarks Guide](./workflow/MODEL-BENCHMARKS-GUIDE.md) — Role-weighted scoring across `maestro`, `executor`, and `auditor`

Verify your local checkout anytime with:

```powershell
.\workflow\health-check.ps1
.\workflow\test-deploy.ps1
```

## License

Released under the [MIT License](./LICENSE).
