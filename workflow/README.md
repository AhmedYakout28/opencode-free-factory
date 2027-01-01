# OpenCode Free Factory v2.4 (Unified Router, Checkpoint 2.0, Watchdog, DAG & Opt-In A/B)

Verified multi-agent OpenCode workflow combining **3 lean roles** (`maestro`, `executor`, `auditor`), **unified routing/failover (`plugins/factory-auto-router.js` + `opencode-dcp`)**, **Checkpoint/Resume 2.0 + Watchdog + Read-Only Task DAG**, and **fail-closed billing gates**.

## Architecture Overview (v2.4)

- **Lean 3-Role Crew (`agents/*.md`, 3 distinct live-verified families at `$0.00` cost)**:
  - `maestro` -> `opencode/deepseek-v4.1-flash-free#high` (Orch = Orchestrator + Planner combined; `edit: deny` outside `.opencode/work/**`, `shell: deny`).
  - `executor` -> `opencode/flint-v1.1-free` (Coder; adaptive `#medium`/`#high` effort applies automatically via `factory-auto-router` on variant-capable fallback models via `OPENCODE_EXECUTOR_EFFORT=medium|high|auto`; runs every phase's Contract-First `Acceptance Checks` before reporting).
  - `auditor` -> `opencode/iceman-free` (Independent cross-family Critic + Verifier combined; `edit: deny` outside `.opencode/work/**`; audits plans once, independently re-executes every phase's `Acceptance Checks` including `workflow/browser-qa.mjs` for web UIs, inspects `git diff`, and rejects fake/literal-only assertions).
- **The 3 Quota-Saving Rules**:
  1. **Adaptive Triage (Step 0)**: Small 1-2 file fixes use `FAST-TRACK` (`plan -> execute -> audit`, skipping plan critique); larger features use `FULL-2-GATE` (1 plan audit, max 1 fix round per phase before escalating).
  2. **Hard Size Caps (`<= 150` lines plan, `<= 80-100` lines reports)**: Eliminates multi-round 50KB context bloat before any code is written.
  3. **Cross-Family Diversity & Full Round-Robin Provider Interleaving**: `maestro`, `executor`, and `auditor` must use distinct model families, and `opencode-fallback.jsonc` interleaves fallback candidates round-robin across all enabled providers (`Test-RoundRobinProviderOrder` validates every index of every chain).
- **Unified `opencode/auto` Smart Router, Failover & Cooldown Persistence (`plugins/factory-auto-router.js` + `lib/cooldown-fallback.js`)**: Exposes **`Auto (Free Factory - Best per Role & Effort)`** (`opencode/auto`) directly in OpenCode's **Models** picker alongside `build` / `plan` / `maestro`. On each turn it picks the highest-ranked active `$0/0` model for the active role with safe, quota-protected thinking effort (`low` / `medium` / `high` validated against each model's live `variants`, without downgrading `"medium"` to `"low"`), plus adaptive executor effort (`OPENCODE_EXECUTOR_EFFORT=medium|high|auto`, defaulting to `auto`: `#medium` baseline with `#high` escalation on fix, security, or multi-file/complex prompts). It also owns unified error/rate-limit/`retry_on_errors` round-robin fallback across `opencode-fallback.jsonc` (replacing the legacy `opencode-runtime-fallback` plugin removed in v2.3), persists server `retryAfterMs` lockouts (`3m–12h`) across restarts for `provider.free-limit`, `free-models-per-day`, and `tenant quota exceeded`, and pre-empts subagents and compaction child sessions off cooled-down providers automatically.
- **Contract-First `Acceptance Checks` & Deterministic Browser QA (`workflow/browser-qa.mjs`)**: Every phase in `01-plan.md` declares an explicit `Acceptance Checks` block of executable commands. Executor must run all of them before reporting, and Auditor independently re-executes them (`phase-N-report.md` never replaces Auditor verification). For web UI phases, both roles run `node "$HOME/.config/opencode/workflow/browser-qa.mjs" --dir <dist-or-root> --expect-rtl` (or `--url <local-url>`) — a zero-dependency Node >= 22 CDP harness that auto-discovers Chrome/Edge and verifies zero console/runtime errors, HTTP >= 400 / failed requests, broken `<img>` tags, horizontal overflow, RTL layout, and `--click` / `--assert-selector` / `--assert-text` assertions.
- **4 Bundled Tier-S Skills & Workspace/Ambiguity Guard**: Automatically deploys `concise-output`, `systematic-debugging`, `strict-verification`, and `arabic-web-design-media` to `~/.config/opencode/skills/`. `maestro` + `lib/workspace-guard.js` enforce an application-layer Workspace Guard (no projects inside user home root, strict session project-root binding, sibling-repo containment) and clarify ambiguous terms before writing `<= 150`-line plans.
- **Curated Active Plugins (`plugins/factory-auto-router.js` + `opencode.json`)**:
  - `factory-auto-router` (local [`plugins/factory-auto-router.js`](../plugins/factory-auto-router.js) + `lib/*.js`, auto-loaded from `~/.config/opencode/plugins/`): single active router, unified round-robin fallback engine, cooldown persistence, Workspace Guard, and Executor Concurrency Guard. *(Legacy `opencode-runtime-fallback` was removed in v2.3.)*
  - `opencode-dcp` (`arafays/opencode-dcp`, v2.0.6 in `opencode.json`): dynamic context pruning and model-driven `prune` tool across main + subagent sessions (`maxContextLimit: 65%`, protecting `.opencode/work/**`).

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
- **Adding providers & ranking fallback chains**: Run `.\workflow\connect-free-providers.ps1` to connect the **18** supported providers & gateways (`All`, `-Group GoogleOnly`, or `-Group ExtraGateways`), probe live models (`sync-providers.ps1 -ProbeLive` is required for active admission; non-probed discovery stores metadata candidates in `pending_unverified_candidates` only), rank them per role (`maestro`, `executor`, `auditor`), deploy, and audit skills. See [PROVIDERS-CATALOG.md](./PROVIDERS-CATALOG.md), [MODEL-BENCHMARKS-GUIDE.md](./MODEL-BENCHMARKS-GUIDE.md), [PROVIDER-ERROR-POLICY.md](./PROVIDER-ERROR-POLICY.md), and [SKILLS-AND-PLUGINS-GUIDE.md](./SKILLS-AND-PLUGINS-GUIDE.md).
- **`v2.4` Observability, Continuity & Orchestration Modules**:
  - **Diagnostics & Continuity**: [`commands/factory-status.md`](../commands/factory-status.md) + `.\workflow\factory-status.ps1` (`-Json`), [`lib/telemetry.js`](../lib/telemetry.js), and [`lib/checkpoint.js`](../lib/checkpoint.js) (`inspect`, `resume-plan`, `lock`).
  - **Watchdog, Selective Skills & Task DAG**: [`lib/watchdog.js`](../lib/watchdog.js), [`lib/skill-router.js`](../lib/skill-router.js), [`commands/brainstorm.md`](../commands/brainstorm.md), and [`lib/task-graph.js`](../lib/task-graph.js) (`validate`, `plan`).
  - **Opt-In Adaptive Quality & Controlled A/B**: [`lib/adaptive-ranking.js`](../lib/adaptive-ranking.js) (`OPENCODE_ADAPTIVE_RANKING=true`) and `node .\workflow\model-benchmark.mjs --ab-dcp-report <file.json>` / `--ab-adaptive-report <file.json>`.

## Honest Privacy & Security Boundaries

### Non-ZDR Cloud Privacy Disclosure
> **Important:** Free cloud endpoints (`opencode/*-free`, `openrouter/*:free`, free developer tiers) do **NOT** guarantee enterprise Zero-Data-Retention (ZDR). Never send `service.json`, `auth.json`, API tokens, or regulated PII to free cloud endpoints.

### Workspace Guard Boundary (Application-Layer Defense-in-Depth)
`plugins/factory-auto-router.js` wraps OpenCode file, search, and shell tools with `lib/workspace-guard.js` (`evaluateWorkspaceAccess` and `evaluateShellWorkspaceAccess`) to block accidental cross-repo traversal, unbounded searches over user home or multi-repo parent folders, `..` pattern escapes, and unauthorized `.opencode/` reads (allowing only `.opencode/work/**` and required config/allowlist files while blocking secrets such as `.opencode/secrets.json`, `.opencode/.env`, `*.key`, `*.pem`, `service.json`, and `auth.json`).

**Explicit Limitation**: Workspace Guard operates strictly as **application-layer defense-in-depth inside OpenCode tool hooks — it is NOT a complete OS, kernel, VM, or container security boundary**. While shell execution remains OS-unrestricted (no OS filesystem namespaces, chroot, seccomp, or container sandbox), indirect or obfuscated shell payloads and child processes spawned by permitted scripts retain host OS permissions. Use an OS container, VM, or dedicated unprivileged user account when hard isolation is required.

## PowerShell Workflow Commands (PS 5.1 Compatible)
The connection wizard currently lists 29 entries, including the separately selected OmniRoute relay. Its default group selects 28. The strict preset has 19 providers and 70 fallback routes per role. Saved keys and gated routes remain visible in the wizard without joining that preset. The optional local file `factory-provider-wizard.state.json` can set `connectedOnly` and `hiddenProviders` to restrict the displayed list. That setting does not remove credentials or change routing.


```powershell
# 1. Validate 3-role crew, billing gates, full round-robin interleaving, secret hygiene, and live catalog
powershell -NoProfile -ExecutionPolicy Bypass -File .\workflow\health-check.ps1

# 2. Open the existing connection wizard, inspect status, or select a provider group
.\workflow\connect-free-providers.ps1 -StatusOnly
.\workflow\connect-free-providers.ps1 -Group ExtraGateways
.\workflow\connect-free-providers.ps1 -AuditSkills

# Inspect operational status & telemetry read-only:
.\workflow\factory-status.ps1
.\workflow\factory-status.ps1 -Json

# 3. Dynamically admit $0/0 tool-call models from newly connected OpenCode providers & rebuild chains (-ProbeLive required to activate)
.\workflow\sync-providers.ps1 -ProbeLive
# Or include verified zero-card developer free tiers:
$env:OPENCODE_DEV_FREE_TIERS_CONFIRMED = 'true'
.\workflow\sync-providers.ps1 -ProbeLive -IncludeDevFreeTiers

# 4. Inspect active models or switch role / preset (strict-free-no-copilot is default)
.\workflow\switch-models.ps1 -List
.\workflow\switch-models.ps1 -Agent auditor -Model opencode/hy4-flash-free

# Enable Copilot AI Credits fallback ONLY after setting $0 stop-usage budget in GitHub Billing:
$env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED = 'true'
.\workflow\switch-models.ps1 -Preset free-plus-copilot

# 5. Run isolated deploy, rollback, billing-gate, interleaving, and secret-scan regression tests
.\workflow\test-deploy.ps1

# 6. Preview, deploy cleanly to ~/.config/opencode, or rollback
.\workflow\deploy.ps1 -WhatIf
.\workflow\deploy.ps1 -ReloadService
.\workflow\deploy.ps1 -Rollback latest

# 7. Run live completion + read/edit tool-call + status-only + cross-provider OpenRouter fallback smoke tests
.\workflow\smoke-test.ps1

# 8. Show dashboard (with optional -SyncProviders) / launch OpenCode
.\workflow\start-factory.ps1 -NoOpenCode

# 9. Run deterministic headless Browser QA (Node >= 22, zero npm deps), A/B evaluation, or effort opt-ins
node .\workflow\browser-qa.mjs --dir .\dist --expect-rtl
node .\workflow\model-benchmark.mjs --ab-dcp-report .\runs-dcp.json
$env:OPENCODE_EXECUTOR_EFFORT = 'auto'   # A/B flag: medium | high | auto
$env:OPENCODE_ADAPTIVE_RANKING = 'false' # Opt-in telemetry ranking ('true' to enable)
```
