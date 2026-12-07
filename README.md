# OpenCode Free Factory v2.3

> **Zero-cost, fail-closed multi-agent engineering factory for OpenCode.**
> Turns free cloud LLM endpoints into a resilient, self-healing 3-role software team — solving `429` rate-limit loops, surprise API bills, context overflow, and unverified AI edits with **\$0.00 API cost**.

[![CI (PS 5.1 & PS 7)](https://github.com/AhmedYakout28/opencode-free-factory/actions/workflows/ci.yml/badge.svg)](https://github.com/AhmedYakout28/opencode-free-factory/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Verified Cost](https://img.shields.io/badge/API%20Cost-%240.00-brightgreen.svg)](#fail-closed-billing-gates--nohealthyrouteerror)
[![Stress Tested](https://img.shields.io/badge/Stress%20Tested-109.3M%20Tokens%20%7C%200%20Exhaustions-orange.svg)](#production-stress-test-results)
[![Regression Suite](https://img.shields.io/badge/Tests-23%20Isolated%20Suites-informational.svg)](#documentation--regression-suite)

[Problems It Solves](#problems-it-solves) · [Key Features](#key-features) · [Architecture](#system-architecture) · [Stress-Test Results](#production-stress-test-results) · [Billing Safety](#fail-closed-billing-gates--nohealthyrouteerror) · [Quick Start](#quick-start-windows-powershell-51--powershell-7)

---

## Problems It Solves

| Real-World Problem | Why Typical Free/Multi-Agent Setups Break | How OpenCode Free Factory v2.3 Solves It |
|---|---|---|
| **1. `429` & Daily Quota Loops** | Agents hammer a rate-limited provider on every subagent spawn and ignore server `retryAfterMs` windows | **`factory-auto-router.js`** (`lib/cooldown-fallback.js`) owns unified round-robin failover across `opencode-fallback.jsonc`, persists server `retryAfterMs` lockouts (`3m`–`12h`), and pre-empts subagents & compaction child sessions |
| **2. Surprise Overages & Silent Paid Downgrades** | Routers silently fall back to paid models or usage-billed tiers (`github-copilot`, `google`, card-backed endpoints) | **Strict Fail-Closed Allowlist (`workflow/allowlist.json`)** defaults to `strict-free-no-copilot` (`$0/0` only), gates non-zero classes behind explicit env vars, and throws **`NoHealthyRouteError`** if all healthy routes are cooled |
| **3. Context Bloat & Token Drain** | Verbose reasoning dumps + unpruned tool outputs blow past free context windows within a few turns | **`opencode-dcp`** prunes stale turns at `65%` context (protecting `.opencode/work/**`), paired with ultra-lean Tier-S skills (`concise-output`), `<= 150`-line plan caps, and effort capping |
| **4. Single-Model Blind Spots & Fake `PASS` Claims** | The same model that wrote buggy code rubber-stamps its own diff without running real checks | **Cross-Family 3-Role Crew** (`maestro`, `executor`, `auditor`) mandates distinct model families, independent `git diff` + test execution, semantic DOM/AST checks, and a **1-Strike Fix Cap** |
| **5. Hardcoded Paths & Skill Prompt Bloat** | Personal machine paths leak into shared prompts and 30+ IDE-specific skills clutter every turn's context | **Portable Repo + Dynamic Skill Auto-Discovery** keeps git `AGENTS.md` clean while `deploy.ps1` injects only active local/community skills into the live deployed config and filters out dormant IDE skills |
| **6. Fragile Upgrades & Shell Mismatches** | Manual copying overwrites credentials (`service.json`), corrupts skills on failed updates, or breaks across PS 5.1 / PS 7 | **Atomic Preflight & Staged Swaps**: `deploy.ps1` preserves `service.json` & `node_modules/` with `-Rollback latest`; `install-community-skills.ps1` validates staged downloads before replacing; CI verifies both **PS 5.1** and **PS 7** |

---

## Key Features

- **Lean 3-Role Cross-Family Crew (`agents/*.md`)**:
  - **`maestro`** (*Orchestrator + Planner*): Runs Step-0 Adaptive Triage (`FAST-TRACK` vs `FULL-2-GATE`), Workspace & Ambiguity Safety Gate, and a hard `<= 150`-line plan cap (`edit: deny` outside `.opencode/work/**`, `shell: deny`).
  - **`executor`** (*Coder*): Defaults to `opencode/flint-40b-free#medium` (with adaptive `#high` escalation on fix/security/complex prompts), implements one phase with bounded reads, executes Contract-First `Acceptance Checks` (including `workflow/browser-qa.mjs`), and calls `prune` proactively.
  - **`auditor`** (*Critic + Verifier*): Independent cross-family reviewer (`edit: deny` outside `.opencode/work/**`) conducting 1-pass plan critique, independent re-execution of `Acceptance Checks`, semantic `git diff` auditing, and rejection of fake/literal-only assertions.
- **Unified Router, Round-Robin Failover & Runtime Guards (`plugins/factory-auto-router.js` + `lib/*`)**:
  - **`opencode/auto` Smart Role & Effort Picker**: Picks the highest-ranked healthy `$0/0` model per role and prompt complexity with variant-safe thinking effort (`low` / `medium` / `high`; `"medium"` avoids silent `#low` downgrade), plus adaptive executor effort (`OPENCODE_EXECUTOR_EFFORT=medium|high|auto`, default `auto`).
  - **Unified Multi-Provider Failover (`lib/cooldown-fallback.js`)**: Single active failover engine across provider-interleaved `opencode-fallback.jsonc` chains on `401/402/408/429/500/502/503/504/529` and quota/tenant patterns (`provider.free-limit`, `free-models-per-day`, `tenant quota exceeded`), persisting `retryAfterMs` lockouts (`3m`–`12h`) in `factory-auto-cooldown.state.json` *(replaces `opencode-runtime-fallback`, removed in v2.3)*.
  - **Workspace Guard & Executor Guard (`lib/workspace-guard.js`, `lib/executor-guard.js`)**: Application-layer containment for OpenCode file/search/shell tools, plus single-writer executor locking and session-owned temp artifact cleanup.
- **Deterministic Browser QA Harness (`workflow/browser-qa.mjs`)**:
  - Zero-dependency Node >= 22 Chrome DevTools Protocol (CDP) runner (`--dir <dist-or-root>` ephemeral `127.0.0.1` server or `--url <local-url>`) verifying console/runtime errors, HTTP >= 400 / failed requests, broken `<img>` tags, horizontal overflow, optional `--expect-rtl`, and `--click` / `--assert-selector` / `--assert-text` checks.
- **Context Pruning (`opencode.json`)**:
  - **`opencode-dcp`** (`2.0.6`): Dynamic Context Pruning (`maxContextLimit: "65%"`, `allowSubAgents: true`), protecting `.opencode/work/**` artifacts.
- **14-Provider Expansion Wizard & Live-Probed Sync (`workflow/connect-free-providers.ps1`, `sync-providers.ps1`)**:
  - Safely imports zero-card free API keys without printing secrets, probes candidate models live before admission (`pending_unverified_candidates` isolation), verifies `$0` cost across nested tiers/cache fields, and ranks chains per role.
- **Dynamic Skill Auto-Discovery + Curated Community Pack (`workflow/deploy.ps1`, `install-community-skills.ps1`)**:
  - Bundles 4 ultra-lean Tier-S skills (`concise-output`, `arabic-web-design-media`, `systematic-debugging`, `strict-verification`), auto-discovers user skills across `~/.config/opencode/skills`, `~/.agents/skills`, and `~/.claude/skills` at deploy time, and offers a 1-command sparse-checkout installer for 10 verified community skills.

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

    C --> FB["factory-auto-router + lib/cooldown-fallback.js (Unified Round-Robin Failover)"]
    C --> DCP["opencode-dcp (Dynamic Context Pruning @ 65%)"]
    FB -->|"429 / Quota / Retry"| CD["factory-auto-cooldown.state.json (3m-12h Lockout)"]
    CD -->|"Pre-empt child sessions"| R
    FB --> POOL["Zero-Billing Cloud Pool (opencode/*-free, openrouter/*:free, kilo, nvidia, tokenharbor, inferx, cohere, zai)"]
```

---

## Production Stress-Test Results

Evaluated end-to-end on a real full-stack bilingual web project (`76` generated files) running strictly on `$0/0` free cloud endpoints, followed by forensic hardening of all discovered bottlenecks:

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

### Workspace Guard Security Boundary (Application-Layer Defense-in-Depth)
`plugins/factory-auto-router.js` + `lib/workspace-guard.js` enforce path, search, and shell command checks inside OpenCode's tool hooks (`evaluateWorkspaceAccess` and `evaluateShellWorkspaceAccess`) to prevent accidental cross-repo edits, unbounded multi-repo/home-directory searches, parent-directory escapes, and unauthorized reads inside `.opencode/` (blocking `.opencode/secrets.json`, `.opencode/.env`, `*.key`, `*.pem`, `service.json`, and `auth.json`).

**Important Security Boundary**: Workspace Guard is an **application-layer defense-in-depth guardrail inside OpenCode tools — NOT a complete OS, kernel, VM, or container security boundary**. While shell execution runs directly on the host OS without OS-level filesystem namespaces, chroot, or container isolation, indirect or obfuscated shell commands (e.g., dynamically constructed paths, encoded payloads, or subprocesses spawned by build/test scripts) remain subject to host OS permissions rather than kernel sandboxing. For strict isolation against untrusted repositories or adversarial inputs, run OpenCode inside an OS container, VM, or dedicated unprivileged account.

---

## Quick Start (Windows PowerShell 5.1 & PowerShell 7)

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
- All core runtime assets (`opencode.json`, `opencode-fallback.jsonc`, `lib/*.js`, `plugins/factory-auto-router.js`, `agents/*.md`, `commands/*.md`, `skills/`, `AGENTS.md`) are **100% OS-agnostic** JSON, ESM JavaScript, and Markdown.
- The `workflow/*.ps1` automation scripts work on both **Windows PowerShell 5.1** and **PowerShell 7 (`pwsh`)**; on macOS/Linux you can run them via `pwsh` or copy the core files directly into `~/.config/opencode/` and run `opencode reload`.

---

## Repository Layout

```text
opencode-free-factory/
├── AGENTS.md                        # Portable global agent rules & Tier-S auto-skill table
├── opencode.json                    # Active v2 config (opencode-dcp; factory-auto-router auto-loaded)
├── opencode-fallback.jsonc          # Deterministic round-robin fallback chains (strict-free default)
├── lib/                             # Cooldown fallback, Workspace Guard, and Executor Guard modules
├── agents/                          # Lean 3-role crew: maestro.md, executor.md, auditor.md
├── commands/                        # /build and /resume workflow entrypoints
├── plugins/factory-auto-router.js   # Unified opencode/auto router, failover, cooldown & guards
├── skills/                          # 4 bundled Tier-S skills (< 35 lines each)
└── workflow/                        # PS 5.1 & PS 7 deploy, health-check, browser-qa.mjs, sync, connect, smoke & test suites
```

---

## Documentation & Regression Suite

- [Workflow Operations Guide](./workflow/README.md) — Health checks, model switching, provider sync (`-ProbeLive`), and live smoke tests
- [Skills & Plugins Guide](./workflow/SKILLS-AND-PLUGINS-GUIDE.md) — Tier-S skills, Dynamic Skill Auto-Discovery, and the 10-skill community catalog
- [Providers Catalog](./workflow/PROVIDERS-CATALOG.md) — 14 supported zero-card free providers & extra gateways
- [Model Benchmarks Guide](./workflow/MODEL-BENCHMARKS-GUIDE.md) — Role-weighted scoring across `maestro`, `executor`, and `auditor`

Verify your local checkout anytime under Windows PowerShell 5.1 or PowerShell 7:

```powershell
.\workflow\health-check.ps1
.\workflow\test-deploy.ps1
```

## License

Released under the [MIT License](./LICENSE).
