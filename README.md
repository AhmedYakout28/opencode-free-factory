<p align="center">
  <img src="./assets/logo.svg" alt="OpenCode Free Factory" width="760" />
</p>

# OpenCode Free Factory v2.9

> **Free models, with proof — not promises.**
> Zero-cost, fail-closed multi-agent engineering factory for OpenCode. Turns free cloud LLM endpoints into a resilient, transparent 3-role software team — solving `429` rate-limit loops, surprise API bills, context overflow, silent hangs, and unverified AI edits with **\$0.00 DB-recorded API cost**.

[![CI (PS 5.1 & PS 7)](https://github.com/AhmedYakout28/opencode-free-factory/actions/workflows/ci.yml/badge.svg)](https://github.com/AhmedYakout28/opencode-free-factory/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Verified DB Cost](https://img.shields.io/badge/DB%20Cost-%240.00-brightgreen.svg)](#fail-closed-billing-gates--nohealthyrouteerror)
[![Stress Tested](https://img.shields.io/badge/Stress%20Tested-4%20Full%20Apps%20%7C%20152%20Benchmarks-orange.svg)](#verification-benchmark--stress-test-summary)
[![Regression Suite](https://img.shields.io/badge/Tests-53%20PS%20Suites%20%7C%2061%20Node%20Tests-informational.svg)](#documentation--regression-suite)

[Problems It Solves](#problems-it-solves) · [What's New in v2.9](#whats-new-in-v29) · [What's New in v2.8](#whats-new-in-v28) · [What's New in v2.7](#whats-new-in-v27) · [What's New in v2.6](#whats-new-in-v26-phases-14) · [v3.0 Roadmap](#v30-roadmap-deferred--not-yet-built) · [Verification & Benchmarks](#verification-benchmark--stress-test-summary) · [Architecture](#system-architecture) · [Billing Safety](#fail-closed-billing-gates--nohealthyrouteerror) · [Quick Start](#quick-start-windows-powershell-51--powershell-7)

---

## Problems It Solves

| Real-World Problem | Why Typical Free/Multi-Agent Setups Break | How OpenCode Free Factory v2.7 Solves It |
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
  - **`maestro`** (*Orchestrator + Planner*): Runs Step-0 Adaptive Triage (`FAST-TRACK` vs `FULL-2-GATE`), Workspace & Ambiguity Safety Gate (ingesting `00-spec.md` when created via `/brainstorm`), and a hard `<= 150`-line plan cap (strictly read-only outside `.opencode/work/**`: `edit: deny` except work artifacts, `shell: deny` except read-only `git status`/`git diff`/`git log` and factory helpers `workspace-snapshot.js`, `verification-receipt.js`, `status-footer.js`; all code edits delegated to `executor`).
  - **`executor`** (*Coder*): Defaults to `opencode/flint-v1.1-free` (with adaptive `#medium`/`#high` effort and fast `p95`-aware fallback under `opencode/auto`), implements one phase cleanly under `Single-Writer` locking, executes Contract-First `Acceptance Checks` (including `workflow/browser-qa.mjs`), and calls `prune` proactively.
  - **`auditor`** (*Critic + Verifier*): Independent cross-family reviewer (`opencode/iceman-free`, `edit: deny` outside `.opencode/work/**`, capped at max `1` concurrent auditor) conducting 1-pass plan critique, independent re-execution of `Acceptance Checks`, semantic `git diff` auditing, and rejection of fake/literal-only assertions.
- **Unified Router, Round-Robin Failover & Runtime Guards (`plugins/factory-auto-router.js` + `lib/*`)**:
  - **`opencode/auto` Smart Role & Effort Picker**: Picks the highest-ranked healthy `$0/0` model per role and prompt complexity with variant-safe thinking effort (`low` / `medium` / `high`; `"medium"` avoids silent `#low` downgrade), supports OpenCode v2.7.0 (`modelID: "auto"` + explicit zero-cost metadata), restores `opencode/auto` in the session picker on `session.idle` so `Auto` stays visible after every reply, and applies adaptive executor effort (`OPENCODE_EXECUTOR_EFFORT=medium|high|auto`, default `auto`).
  - **Unified Multi-Provider Failover (`lib/cooldown-fallback.js`)**: Single active failover engine across provider-interleaved `opencode-fallback.jsonc` chains on `401/402/408/429/500/502/503/504/529` and quota/tenant patterns (`provider.free-limit`, `free-models-per-day`, `tenant quota exceeded`), persisting `retryAfterMs` lockouts (`3m`–`12h`) in `factory-auto-cooldown.state.json` *(replaces `opencode-runtime-fallback`, removed in v2.3)*.
  - **Workspace Guard & Executor Guard (`lib/workspace-guard.js`, `lib/executor-guard.js`)**: Application-layer containment for OpenCode file/search/shell tools, plus single-writer executor locking and session-owned temp artifact cleanup.
- **Deterministic Browser QA Harness (`workflow/browser-qa.mjs`)**:
  - Zero-dependency Node >= 22 Chrome DevTools Protocol (CDP) runner (`--dir <dist-or-root>` ephemeral `127.0.0.1` server or `--url <local-url>`) verifying console/runtime errors, HTTP >= 400 / failed requests, broken `<img>` tags, horizontal overflow, optional `--expect-rtl`, and `--click` / `--assert-selector` / `--assert-text` checks.
- **Context Pruning (`opencode.json`)**:
  - **`opencode-dcp`** (`2.0.6`): Dynamic Context Pruning (`maxContextLimit: "65%"`, `allowSubAgents: true`), protecting `.opencode/work/**` artifacts.
- **26-Provider Expansion Wizard & Live-Probed Sync (`workflow/connect-free-providers.ps1`, `sync-providers.ps1`)**:
  - Safely imports API keys without printing secrets (including **Google AI Studio** opt-in behind explicit free-tier & billing-disabled confirmation), probes candidate models live before admission (`pending_unverified_candidates` isolation), classifies policies accurately (`free_daily_quota`, `free_trial_credit`, `personal_use_restricted`, etc.), and ranks chains per role.
- **Role-Mapped Selective Skill Router + 17 Bundled Core Skills + Zero-Duplicate Community Bridge (`lib/skill-router.js`, `workflow/deploy.ps1`, `install-community-skills.ps1`)**:
  - Bundles **17** lean core skills directly inside `skills/` (`concise-output`, `arabic-web-design-media`, `systematic-debugging`, `strict-verification`, `caveman-mode`, `private-mode`, `grilling`, `clean-code-guard`, `test-guard`, `docs-guard`, `ponytail`, `anthropic-hillclimb`, `design-hillclimb`, `rtk`, `caveman`, `graphify`, `superpowers`), automatically links already-installed local skills from `~/.agents/skills` and `~/.claude/skills` via NTFS Junctions (zero duplicate re-downloads), selects `1–4` role-appropriate skills at runtime, and supports `/private` for opt-in per-session privacy (`trains_on_data: false` providers only; normal sessions use all admitted `$0` free providers).

---

## What's New in `v2.7`

| Release | Delivered Capabilities | Key Files |
|---|---|---|
| **`v2.7.0` — Quota-Wave Chains & Scarce-Quota Protection** | Benchmark-calibrated `role_scores` + `quota_tier` (`high` vs `scarce` vs `trial`), Wave 0/Wave 1 chain ordering (concrete models before auto-routers), fixed `family` tags, and `highHeadroom` filter ordered before `slowExecutorP95` (`57a`) | [`workflow/allowlist.json`](./workflow/allowlist.json), [`workflow/common.ps1`](./workflow/common.ps1), [`plugins/factory-auto-router.js`](./plugins/factory-auto-router.js) |
| **`v2.7.1` — Read-Only Maestro, Helper Policy & 5 Live-Verified Models** | Strictly read-only `maestro` (`git status/diff/log` + factory helpers only; all edits delegated to `executor`), expanded read-only `checkFactoryRuntimeAssetPolicy`, `vaaya`/`ovhcloud`/`cloudflare-ai` added to wizard (Orders 22–24), `/stop` command, and 5 `--standalone` live-verified `cost=0` models across `aihubmix` (`coding-glm-5.3-free`, `coding-glm-5.3-flash-free`, `coding-glm-5.2-free`) and `agnes` (`agnes-3.0-flash`, `agnes-2.5-flash`, `trains_on_data: true`) | [`agents/maestro.md`](./agents/maestro.md), [`lib/workspace-guard.js`](./lib/workspace-guard.js), [`workflow/connect-free-providers.ps1`](./workflow/connect-free-providers.ps1), [`opencode-fallback.jsonc`](./opencode-fallback.jsonc) |
| **`v2.7.2` — Isolated Probing & Full CI Fix** | Added `--standalone` immediately after `run` in `sync-providers.ps1` & `connect-free-providers.ps1` (prevents background daemon self-blocks while keeping `%1=="run"` mock CLI compatibility); fixed `attemptDispatchKey` step-reset regression in `factory-auto-router.js` (Suite 32) | [`workflow/sync-providers.ps1`](./workflow/sync-providers.ps1), [`workflow/connect-free-providers.ps1`](./workflow/connect-free-providers.ps1), [`plugins/factory-auto-router.js`](./plugins/factory-auto-router.js) |

---

## What's New in `v2.5` (Phases 1–4)

| Phase | Delivered Capabilities | Key Files |
|---|---|---|
| **Phase 1 — Token Compression (`RTK` + `Caveman`)** | Zero-dep shell output compressor preserving 100% of errors, `FAIL`, stack traces, exit codes & `file:line` references (self-check falls back to original); optional `rtk` discovery via `OPENCODE_RTK_BIN`/`PATH` (strict opt-in rewrite); `tokens_saved_estimate` & `compression_ratio` telemetry; kill switch `OPENCODE_OUTPUT_COMPRESSION=off`; Tier-S `caveman-mode` skill (`< 35` lines) | [`lib/output-compressor.js`](./lib/output-compressor.js), [`skills/caveman-mode/SKILL.md`](./skills/caveman-mode/SKILL.md), [`plugins/factory-auto-router.js`](./plugins/factory-auto-router.js) |
| **Phase 2 — Provider Admission Gates** | Fail-closed `Get-ProviderAdmission` enforcing `tos_policy=allowed` AND `hard_stop_verified=true` in `workflow/allowlist.json` (`06b-ProviderAdmission`); candidates (`vaaya`, `ovhcloud` keyless emergency tail), rejected (`runcrate`), pending unverified queue, and permanent exclusions | [`workflow/common.ps1`](./workflow/common.ps1), [`workflow/allowlist.json`](./workflow/allowlist.json), [`workflow/sync-providers.ps1`](./workflow/sync-providers.ps1), [`workflow/health-check.ps1`](./workflow/health-check.ps1) |
| **Maestro Read-Only Fix** | `withDeclaredProjectRootsReadOnly()` grants `maestro` sessions read-only visibility across Deliverable Roots declared in `.opencode/work/*/STATE.md` while keeping writes blocked (`cross_repo_readonly`) and `executor`/`auditor` isolated | [`lib/workspace-guard.js`](./lib/workspace-guard.js), [`plugins/factory-auto-router.js`](./plugins/factory-auto-router.js) |
| **Phase 3 — Optional `omniroute` & Multi-Key Pool** | Fail-closed opt-in cloud proxy `-Group OmniRoute` (`OPENCODE_OMNIROUTE_FREE_CONFIRMED=true` + `/v1/models` live probe + `freeAccessPolicy=strict` warning); `09-ForbiddenRuntimeScan` separates banned local GPU servers from opt-in `omniroute/`; backward-compatible per-key cooldown isolation (`hashKeyId`, `parseKeyPoolFromEnv`, `selectHealthyKeyForProvider`) with zero raw secret persistence | [`workflow/connect-free-providers.ps1`](./workflow/connect-free-providers.ps1), [`workflow/health-check.ps1`](./workflow/health-check.ps1), [`lib/cooldown-fallback.js`](./lib/cooldown-fallback.js) |
| **Phase 4 — Daily Quota, Benchmark & Feature Proof** | Approximate UTC daily quota tracking (`summarizeDailyQuotaUsage` + `/factory-status`); deterministic compression benchmark (**94.3%** shell / **77.2%** `caveman-mode` token reduction, **100%** protected lines & `±3` context kept); read-only `v24-feature-proof.ps1`; `design-hillclimb` (`install-community-skills.ps1 -Pack DesignUI`) & optional host-bridged `anthropic-hillclimb` (`deploy.ps1 -IncludeGeminiSkills`) | [`lib/telemetry.js`](./lib/telemetry.js), [`workflow/factory-status.ps1`](./workflow/factory-status.ps1), [`workflow/compression-benchmark.mjs`](./workflow/compression-benchmark.mjs), [`workflow/v24-feature-proof.ps1`](./workflow/v24-feature-proof.ps1) |

---

## What's New in `v2.4` (Phases 1–4)

| Phase | Delivered Capabilities | Key Files |
|---|---|---|
| **Phase 1 — Foundation & Visibility** | Versioned redacted telemetry (`v:1` JSONL + rotation); atomic **Checkpoint/Resume 2.0** (`checkpoint.v1.json`, `executor_done_unaudited` vs `auditor_passed`, artifact SHA-256 & Git HEAD validation, race-safe `/resume` lock); in-OpenCode **`/factory-status`** + read-only PowerShell Doctor; Windows `grep` regex-escape containment fix | [`lib/telemetry.js`](./lib/telemetry.js), [`lib/checkpoint.js`](./lib/checkpoint.js), [`commands/factory-status.md`](./commands/factory-status.md), [`workflow/factory-status.ps1`](./workflow/factory-status.ps1), [`lib/workspace-guard.js`](./lib/workspace-guard.js) |
| **Phase 2 — Intelligence & Skills** | Periodic **Watchdog** stall detector distinguishing active cooldowns/tools & `p95` budgets from true hangs (+ verified owned-PID cleanup); **Route Explainability** traces; selective **`1–3` Skill Router** + 5 categorized packs (`18` community skills) | [`lib/watchdog.js`](./lib/watchdog.js), [`lib/skill-router.js`](./lib/skill-router.js), [`plugins/factory-auto-router.js`](./plugins/factory-auto-router.js), [`workflow/install-community-skills.ps1`](./workflow/install-community-skills.ps1) |
| **Phase 3 — Orchestration & Spec Discovery** | Strictly read-only **`/brainstorm`** entrypoint emitting capped `00-spec.md` for `/build`; **Read-Only Task DAG** enforcing max `2` concurrent read-only lookups, max `1` active `auditor`, `Single-Writer` executor exclusivity, upstream failure cancellation, bounded `abortGraceMs`, and parent-interrupt propagation | [`commands/brainstorm.md`](./commands/brainstorm.md), [`lib/task-graph.js`](./lib/task-graph.js), [`agents/maestro.md`](./agents/maestro.md), [`commands/build.md`](./commands/build.md) |
| **Phase 4 — Opt-In Adaptive Quality & A/B Gates** | Opt-in rolling telemetry quality scorer (`OPENCODE_ADAPTIVE_RANKING=true`, `minSamples >= 10`, hysteresis `4`, role-isolated `baseId::role` buckets, cooldown penalty, `15s` mtime-cached reads); controlled `opencode-dcp` A/B CLI (`--ab-dcp-report`, `--ab-adaptive-report`) keeping `65%` default until verified | [`lib/adaptive-ranking.js`](./lib/adaptive-ranking.js), [`workflow/model-benchmark.mjs`](./workflow/model-benchmark.mjs), [`workflow/MODEL-BENCHMARKS-GUIDE.md`](./workflow/MODEL-BENCHMARKS-GUIDE.md) |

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

### Codebase Knowledge Graph (`Graphify` & `Obsidian`)

> Generated directly from AST analysis via `graphify update .` and `graphify export obsidian --dir graphify-out/obsidian` — **`1,004` nodes · `2,098` edges · `73` communities** centered on `plugins/factory-auto-router.js` (`degree: 140`).

| Interactive `Graphify` Map (`graph.html`) | Exported `Obsidian` Graph View (`1,077` notes) |
| :---: | :---: |
| ![Graphify architecture map centered on factory-auto-router.js](./assets/graphify-architecture.jpg) | ![Obsidian knowledge graph export of OpenCode Free Factory](./assets/obsidian-knowledge-graph.jpg) |
| `plugins/factory-auto-router.js` hub, error boundaries & 73 color-coded communities | Full Obsidian vault + `graph.canvas` (`1,077` linked Markdown notes) |

---

## Verification, Benchmark & Stress-Test Summary

> **Cost & Evidence Note**: Automated offline CI verifies configuration invariants, guards, schemas, and mocked runtime flows; live model latency/quality requires real provider runs. Local `opencode.db` cost (`$0.0000`) never replaces verifying zero external billing on each provider's console.

| Verification Layer | Measured Coverage & Observed Result | Evidence Source |
|---|---|---|
| **Automated Regression Suite (`v2.7`)** | **`53` isolated PowerShell suites + `47` Node unit tests** (`67` managed files verified on **PS 5.1** & **PS 7** across install, rollback, guards, telemetry, checkpoint, watchdog, skill-router, task-graph DAG, adaptive A/B, output compression, provider admission gates, `/private`, `opencode/auto`, `/stop`, scarce-quota protection, read-only maestro, helper assets, and `--standalone` probing). | [`workflow/test-deploy.ps1`](./workflow/test-deploy.ps1) |
| **Factory Config Health Check** | **`PASS=12 WARN=1 FAIL=0`** (13 total checks; non-failing `12b-CatalogDrift` warning when live OpenCode catalog expands beyond the pinned snapshot): strict-free contract, allowlist compliance (`104` model refs), cross-family diversity, round-robin interleaving, secret & portability scan, and live OpenCode CLI catalog match | [`workflow/health-check.ps1`](./workflow/health-check.ps1) |
| **Real-Workload Model Benchmarks (`v2.3.5` baseline)** | **`152` live runs** captured during `v2.3.5` across **`24` model-provider routes** (Stage 1 screening + Stage 2 identical coding/planning/auditing/Arabic-writing tasks, tracking TTFT, `p50`, `p95`, tool calls, and reliability) | [`workflow/MODEL-BENCHMARK-RESULTS.md`](./workflow/MODEL-BENCHMARK-RESULTS.md) |
| **Independent Cross-Family Debate Reviews** | **5 multi-round PR reviews** (`PR #13`, `#16`, `#17`, `#18`, `#19`) run via `DeepSeek` + `Nemotron`/`Cohere`, hardening concurrency, cleanup, timeout, and adaptive safeguards before each release | [Round 007 Plan](./ai-collab/rounds/007/plan.md) · [Decisions](./ai-collab/rounds/007/decision.md) |
| **Production Stress Tests (#1 – #4)** | **4 full-stack / bilingual web apps** built end-to-end at `$0.0000` DB cost (`24/24` Vitest + `22/22` Playwright on `noor-dental`; `36/36` automated checks + `0` budget exhaustions on external local run `safa-care-portal`) | [Round 004](./ai-collab/rounds/004/codex-review-brief.md) · [Round 006](./ai-collab/rounds/006/noor-dental-stress-test-report.md) · [Test Suites 32–33](./workflow/test-deploy.ps1#L4477-L5053) |
| **Token Compression (`compression-benchmark.mjs`)** | **94.3%** shell reduction (`82,941` → `4,726` chars, `~19,554` tokens saved est.) and **77.2%** `caveman-mode` report reduction (`1,848` → `422` chars) with **`allProtectedLinesKept=true` (100% errors/diff/exit lines preserved)** | [`workflow/compression-benchmark.mjs`](./workflow/compression-benchmark.mjs) |

### Verified Provider & Model Inventory (Extracted from `workflow/allowlist.json` & `connect-free-providers.ps1`)

> Headline snapshot: **`~50` audited provider policies (`49` exact) · `26` wizard entries · `1,400+` pinned catalog models (`1,407` exact snapshot, `70` allowlisted)**

| Metric | Exact Count | Breakdown |
|---|---:|---|
| **Evaluated provider policies** | **49** | `20` admitted · `7` pending · `6` candidate · `15` excluded · `1` rejected (`16` blocked for billing/KYC/ToS safety) |
| **Wizard entries (`connect-free-providers.ps1`)** | **26** | Interactive zero-cost onboarding & `-Providers <id>` targeted key re-entry |
| **Active providers with allowlisted models** | **18** | `16` strict `$0` (`zero_billing`) + `2` gated optional (`github-copilot`, `google`) |
| **Pinned upstream catalog snapshot** | **1,941** | SHA `ed0cf93f845f` (`cli_version: 2.7.0`) — `health-check.ps1`: **`PASS=14 WARN=0 FAIL=0`** |
| **Allowlisted models (`allowlist.models`)** | **70** | `63` `zero_billing` + `7` gated (`3` `copilot_entitlement` + `4` `google_free_tier_only`) — admitted only after stability + `cost=0` verification |

### Top Measured Routes (`workflow/MODEL-BENCHMARK-RESULTS.md` — 152 runs / 24 routes)

| Route (`provider/model`) | Pass Rate | Tool Rate | p50 (ms) | p95 (ms) | Out TPS | Maestro | Executor | Auditor |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `cohere/north-mini-code-1.0` *(Trial 1K/mo)* | 88% | 100% | 7,529 | 36,790 | 35.19 | **91** | **89** | **81** |
| `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | 100% | 100% | 21,114 | 55,591 | 17.24 | **89** | **87** | **93** |
| `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | 88% | 100% | 25,024 | 52,335 | 26.73 | **89** | **82** | **86** |
| `tokenharbor/deepseek-v4.1-flash:free` | 75% | 100% | 13,603 | 39,919 | 64.13 | **90** | **81** | **88** |
| `amd-tokenlab/DeepSeek-V4-Flash` | 75% | 100% | 18,586 | 28,627 | 39.26 | **92** | **81** | **86** |
| `tokenharbor/deepseek-v4-flash:free` | 75% | 100% | 17,364 | 55,694 | 50.01 | **86** | **77** | **79** |
| `google/gemini-3.5-flash-lite` *(gated)* | 75% | 100% | 14,986 | 60,803 | 20.50 | 22 | **76** | **92** |
| `amd-tokenlab/DeepSeek-V4.1-Flash` | 75% | 100% | 19,850 | 44,566 | 30.06 | **86** | **75** | **77** |

## Production Stress-Test Results

### Stress Test #1 — Bilingual Full-Stack Project (`v2.1`)
Evaluated end-to-end on a real full-stack bilingual web project (`76` generated files) running strictly on `$0/0` free cloud endpoints:

| Metric | Observed Result | Notes |
|---|---:|---|
| **Total Tokens Processed** | **109.3M tokens** | Across planning, implementation, tool calls, and verification |
| **Agent Sessions** | **31 sessions** | Main + subagent + compaction child sessions (`76` files built) |
| **Model-Switched Events** | **132 events** | Verified `model-switched` events in `opencode.db` across role routing, cooldown pre-emption, and provider fallback |
| **Fatal Quota Exhaustions** | **0** | Zero broken sessions; cooldown persistence prevents retry storms |
| **DB-Recorded Cost** | **\$0.00** | Recorded locally in `opencode.db`; external provider billing remains `UNVERIFIED` |

### Stress Test #2 — `seera-coffee` Arabic Brand Site (`Round 004`, `v2.2` Post-Mortem)
Captured over a continuous `588.8m` (`~9h 49m`) autonomous build window ([full forensic report](./ai-collab/rounds/004/codex-review-brief.md)). Note: Round 003 vs Round 004 is an uncontrolled cross-project observation (different workloads, scopes, and daily quota windows), not a controlled A/B benchmark.

| Metric | Observed Result | Verification & Context |
|---|---:|---|
| **Agent Sessions** | **19 sessions** | `1 maestro` + `8 auditor` + `10 executor` (`841.9m` combined subagent session-minutes vs `588.8m` `maestro` wall-clock) |
| **Messages & Tool Calls** | **2,086 messages / 1,845 calls** | `863` shell, `283` read, `217` edit, `150` grep, `119` write, `55` skill loads (`43` bundled + `12` host `.claude`), `38` `prune` |
| **Total Tokens Processed** | **134.8M tokens** | `14.8M` input, `739K` output, `414K` reasoning, `118.8M` cache read (`88.1%` cache hit volume) |
| **DB-Recorded Cost (`db_cost`)** | **\$0.0000** | Strictly `$0.0000` in local `opencode.db`; external provider billing remains `UNVERIFIED` |

### Bottlenecks Diagnosed in Round 004 & Fixed in `v2.3` (`PR #3` & `PR #4`)

| Root Cause Observed in Round 004 | Quantified Impact | Exact Fix Shipped in `v2.3` |
|---|---|---|
| **Fallback <-> Router Ping-Pong Loop** | `30/37` fallback dispatches bounced back into already-cooled `opencode/*` primaries (`28` `provider.transport`, `31` `compaction.interrupted`) | **Unified single owner (`PR #3`)**: `factory-auto-router` replaces `opencode-runtime-fallback` (removed in v2.3); `lib/cooldown-fallback.js` enforces persisted `retryAfterMs`, `.recover.lock` mutex, fail-closed state, and authoritative `retry_on_errors` |
| **Unbounded Multi-Repo Parent Greps** | Phase 4 stalled `333.8m` (`8.07M` input tokens) grepping a sibling repo from the multi-repo parent | **Session-bound `Workspace Guard` (`PR #3`)**: rejects multi-repo parent/home traversal, brace escapes (`{../..,src}`), and `.opencode` secret paths (app-layer defense-in-depth) |
| **Overlapping Executors & Leaked QA Artifacts** | `6` concurrent Phase-5 executors ran overlapping; left detached HTTP server (`PID 22980`) + QA scripts in project root | **Atomic `Executor Guard` (`PR #3`)**: `wx` lockfile + `.recover.lock` with cached process identity, creation-only QA tracking, and ownership-verified preview cleanup |
| **Static `#high` Latency & `#low` Pre-Emption Bug** | Phase 4 pre-empted `flint-40b-free#high` onto `deepseek-v4-flash:free#low`; `resolveSafeVariant("medium", ...)` downgraded to `#low` | **Adaptive Executor Effort (`PR #4`)**: switched default to `opencode/flint-40b-free#medium`, fixed `"medium"` variant preservation, and added auto `#high` escalation on fix/security/complex prompts ([routing audit](./ai-collab/rounds/005/p1-routing-audit.md)) |
| **Fragmented Browser CLI Churn** | `163` tool calls (`121` browser CLI calls) and `16+` ad-hoc scripts generated piecemeal | **Deterministic CDP Harness & Contracts (`PR #4`)**: added zero-dep [`workflow/browser-qa.mjs`](./workflow/browser-qa.mjs) and Contract-First `Acceptance Checks` across `agents/*.md` |

### Stress Test #3 — `noor-dental` Arabic RTL Clinic Site (`v2.3.1 -> v2.3.3` Live Hardening)
Verified end-to-end across all `4` build phases (`React 18 + Vite 5 + strict TypeScript + Tailwind 3 + Vitest + Playwright`) on `strict-free-no-copilot` ([full forensic report](./ai-collab/rounds/006/noor-dental-stress-test-report.md)).

| Metric | Observed Result | Notes & Verification |
|---|---|---|
| **Final Deliverable Verification** | **24/24 Vitest + 22/22 Playwright QA + Clean Build** | `npm test` (`999ms`), `npm run build` (`1.35s`), `npm run qa:clicks -- --only all` (`0` console/net errors), `4/4` independent phase audits `PASS` |
| **Sessions & Assistant Turns** | **14 sessions / 988 turns** | `15.05M` input, `480.4K` output, `243.3K` reasoning tokens (`$0.0000` DB-recorded cost; external provider billing `UNVERIFIED`) |
| **Post-`v2.3.3` Guardrail Cutover** | **`61 -> 6` blocks (`0` false positives)** | `v2.3.3` (`PR #8`) stopped `executor_cleanup` from deleting `scripts/qa-clicks.mjs` (`3 -> 0` accidental deletions), allowed inline CSS `/* ... */` comments & Playwright cache checks |
| **Post-`v2.3.3` Speedup (Same Workload)** | **`42.8s–104.8s` avg -> `3.9s–14.6s` avg** | Promoting `tokenharbor/deepseek-v4.1-flash:free` (`9.7s` avg, `0` errors) ahead of `kilo/recursive/flint-v1.1:free#high` (`55.9s` avg, `623.9s` max) closed Phase 3 + Phase 4 in `10.2m` with `0` cooldown/fallback retries |

- **Live fixes shipped (`PR #6`, `PR #7`, `PR #8`)**: Workspace Guard read-only runtime asset allowlist (`v2.3.1`), Layer 1/2 silent subagent quota failover & `Error` stringification (`v2.3.2`), plus `scripts/` + `package.json` QA preservation, fast DeepSeek executor priority, adaptive `#medium` preempt effort, `session.step.started` lease unlock, and multiline CSS comment guard (`v2.3.3`).

### Stress Test #4 — `safa-care-portal` Bilingual Medical Clinic Portal (`v2.3.6 -> v2.3.7`)
Verified end-to-end in an external local deliverable directory (not committed to this repository) on strict zero-cost routing with live Playwright/Browser QA verification (`RTL`/`LTR` language switcher, specialty filters, instant cost estimator, booking validation, and print view); the exact post-mortem fixes are covered in [`workflow/test-deploy.ps1`](./workflow/test-deploy.ps1) (Suites 32–33, `PR #12` & `PR #14`):

| Metric | Observed Result | Notes & Verification |
|---|---|---|
| **Final Deliverable Verification** | **36/36 Automated Tests + Clean Build + Browser QA** | Bilingual `AR`/`EN` layout toggle, zero uncompiled Tailwind classes, zero UTF-8 mojibake, clean print CSS |
| **Fallback & Session Resilience** | **`0` `fallback_budget_exceeded`** | Validated per-step fallback budget reset + `awaitSubagentFallbackRecovery` across long multi-phase turns (fixes shipped in `PR #12` & `PR #14`) |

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
# Optional: Connect additional free external providers (26-provider wizard, including Google AI Studio opt-in)
.\workflow\connect-free-providers.ps1

# Optional: Re-enter or replace keys for specific already-connected provider(s)
.\workflow\connect-free-providers.ps1 -Providers unorouter,tokenrouter

# Optional: Install curated community skills (by pack or all 18), then deploy + optional Gemini skill bridge
.\workflow\install-community-skills.ps1 -Pack CoreQuality
.\workflow\deploy.ps1 -IncludeGeminiSkills -ReloadService

# Optional: In-OpenCode workflows after launch
# /brainstorm <idea>   -> read-only discovery -> .opencode/work/<slug>/00-spec.md
# /build <task>        -> Checkpoint-backed 3-role build
# /resume              -> crash-safe resume from highest verified checkpoint
# /factory-status      -> read-only health, active route, cooldowns & telemetry summary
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
├── lib/                             # Cooldown fallback, guards, telemetry, checkpoint, watchdog, skill-router, task-graph & adaptive-ranking
├── agents/                          # Lean 3-role crew: maestro.md, executor.md, auditor.md
├── commands/                        # /build, /resume, /brainstorm, and /factory-status entrypoints
├── plugins/factory-auto-router.js   # Unified opencode/auto router, failover, cooldown & guards
├── skills/                          # 5 bundled Tier-S skills (< 35 lines each, incl. caveman-mode)
└── workflow/                        # PS 5.1 & PS 7 deploy, health-check, browser-qa.mjs, sync, connect, smoke & test suites
```

---

## What's New in v2.6 (Phases 1–4)

- **PR-1 — Maestro/Auditor Transparency & Deterministic Live Status Footer (`agents/maestro.md`, `commands/build.md`, `lib/status-footer.js`)**: `FAST-TRACK` stays zero-pause; `FULL-2-GATE` adds `grilling` for open decisions, shows a `3–6` line `PLAN_AUDIT` summary and pauses before `executor` (unless `auto` / `"نفّذ على طول"`), prints a `PHASE_AUDIT` Transparency Card, and emits a code-generated status line from `checkpoint.v1.json` + `telemetry/events.jsonl` (`n/a` when no compression events occurred — never model-invented numbers).
- **PR-2 — Verification Receipt & Safe File Snapshot Rollback (`lib/verification-receipt.js`, `lib/workspace-snapshot.js`)**: Generates copy-paste PR Markdown (`git diff --stat`, command exit codes, optional Browser QA, Auditor verdict, and `$0.00` billing proof). Safe Windows-friendly phase rollback uses blob backups + baseline untracked lists (no `git worktree`, no `git clean -fd`), preserving `node_modules/`, `.opencode/work/`, pre-existing untracked files, and NTFS junctions/symlinks.
- **PR-3 — Privacy Mode & Skill Pack Tuning (`workflow/allowlist.json`, `lib/cooldown-fallback.js`, `lib/skill-router.js`, `lib/output-compressor.js`, `workflow/install-community-skills.ps1`)**: Adds `trains_on_data` (`true` | `false` | `"unknown"`) across all `42` provider policies; `OPENCODE_PRIVACY_MODE=true` fails closed in both JS and PS (`excludedCounts.privacyMode`). Raises `skill-router.js` cap to **`4` skills max**, makes `caveman-mode` opt-in (`OPENCODE_CAVEMAN_MODE=true` or explicit mention), registers `amElnagdy/guard-skills` (`clean-code-guard`, `test-guard`, `docs-guard`) On-Demand for `auditor` only, and raises automatic compression threshold to **`> 150` lines** (or `>= 8000` chars).
- **PR-4 — Optional Candidates (`llm7`, `agnes`), Docs & Benchmarks**: Adds `llm7` (`trains_on_data: "unknown"`) and `agnes` (`trains_on_data: true`) as optional `candidate` entries behind `-ProbeLive` + `hard_stop_verified`. Fresh benchmark (`node .\workflow\compression-benchmark.mjs --json`): **94.3%** shell reduction / **77.2%** `caveman-mode` reduction, `allProtectedLinesKept=true`.

## What's New in v2.9

- **Persisted `/private` Session State (`lib/cooldown-fallback.js`, `plugins/factory-auto-router.js`)**: Saves per-session privacy mode atomically to `factory-privacy.state.json` (7-day TTL, auto-pruning, corrupt-file recovery) so tabs never lose `/private` across daemon reloads or restarts.
- **Adaptive Ranking Default-ON (`plugins/factory-auto-router.js`)**: Switches rolling telemetry quality scoring (`ADAPTIVE_MIN_SAMPLES = 10`, hysteresis `4`) to ON by default across ALL routing paths (`prompt`, `context`, `model.request`, `compaction`, `admission_preempt`), with explicit opt-out via `OPENCODE_ADAPTIVE_RANKING=false|0|off`.
- **`tool_call_reliable` Guard (`workflow/allowlist.json`, `plugins/factory-auto-router.js`, `workflow/common.ps1`)**: Tags measured `0%` tool-rate models (`google/gemma-4-26b-a4b-it`, `nvidia/moonshotai/kimi-k3.1-pro`, `inferx/Qwen3.6-35B-A3B-FP8`) as `tool_call_reliable: false` and measured `100%` models as `true`; routers filter out unreliable callers for `executor`/`auditor`/`maestro` when reliable routes remain, and chain rebuilds apply a deterministic score penalty.
- **Proactive `90%` Daily Quota Pre-Emption (`plugins/factory-auto-router.js`)**: Automatically routes away from providers reaching `>= 90%` of documented `rpd`/`tpd` (configurable via `OPENCODE_QUOTA_PREEMPT_PCT`) before hitting HTTP `429`, emitting rate-limited `quota_preempt_warning` telemetry.
- **Live Output Compression Threshold & Shell Coverage (`lib/output-compressor.js`, `plugins/factory-auto-router.js`)**: Lowers automatic compression threshold from `150` → **`80` lines** (`8000` → **`4000` chars**) while keeping `100%` ordered protected-line verification, adds `python -m pytest` / `npx vitest` / `npx tsc` / `factory-status` classification, expands `guardedShellTools`, and adds a `WeakSet` double-compression guard.
- **Catalog Snapshot Refresh (`workflow/allowlist.json`)**: Updated pinned catalog snapshot to **`1,941` models** (`sha256: ed0cf93f845f...`, `cli_version: 2.7.0`), bringing `health-check.ps1` to **`PASS=14 WARN=0 FAIL=0`**.

## What's New in v2.8

- **Enhanced `/factory-status` Session Cost & Quota Visibility (`lib/telemetry.js`, `workflow/factory-status.ps1`, `commands/factory-status.md`)**: Rolls up current/latest root session + transitive child subagent tokens by role (`maestro` / `executor` / `auditor` / `other`), computes an honest paid-API USD equivalent estimate (`frontier_sonnet_reference`, `n/a` when zero numeric token events exist) right next to `$0.00` actual DB cost, and reports active model/provider remaining daily quota (client-side UTC estimate vs documented `rpd`/`tpd`/`monthly_request_cap` limits + active cooldown).
- **Standalone Arabic RTL `browser-qa.mjs` CLI (`package.json`, `workflow/browser-qa.mjs`)**: Exposed as `arabic-rtl-qa` / `factory-browser-qa` bin entrypoints with `--arabic-rtl` (alias for `--expect-rtl`), `--help`/`-h`, and `--version`/`-v` while staying 100% backward-compatible with `node "$HOME/.config/opencode/workflow/browser-qa.mjs"`.
- **On-Demand Capability Pack (`-Pack Capability` in `workflow/install-community-skills.ps1`, `lib/skill-router.js`)**: Adds `agent-reach`, `playwright-skill`, `defuddle`, `context7-mcp`, and `context-mode` with zero-duplicate local NTFS Junction reuse (checks OpenCode, `.agents`, `.claude`, and `.gemini` plugin/skill roots) and keyword-gated On-Demand routing keeping the **`1–4` skills max** cap.

## `v3.0` Roadmap (Deferred — Not Yet Built)

- Cross-platform Node.js CLI (`npx ... init | doctor | status | qa`) targeting **Windows + macOS + Linux**.
- **Claude Code & other coding agents** integration (CLI-first before MCP).

---

## Documentation & Regression Suite

- [Round 009 `v2.6` Gate-1 Plan & Decisions](./ai-collab/rounds/009/plan.md) — 4-PR blueprint and [Decision Log](./ai-collab/rounds/009/decision.md)
- [Workflow Operations Guide](./workflow/README.md) — Health checks, model switching, provider sync (`-ProbeLive`), and live smoke tests
- [Skills & Plugins Guide](./workflow/SKILLS-AND-PLUGINS-GUIDE.md) — Tier-S skills (`5`), Dynamic Skill Auto-Discovery, `1–4` skill cap, opt-in `caveman-mode`, and community catalog (`22` skills incl. `amElnagdy/guard-skills`)
- [Providers Catalog](./workflow/PROVIDERS-CATALOG.md) — Documented providers, `trains_on_data` privacy policy registry (`42` policies), `cohere` Trial `1,000 req/month` cap, and optional `omniroute` / `llm7` / `agnes` notes
- [v2.5 Round 008 Plan, Decisions & Feature Proof](./ai-collab/rounds/008/v24-feature-proof-and-stress-report.md) — `factory-stress-lab` 1,580-event forensic trace, Stress Test #5 results, compression benchmark (**94.3%** shell / **77.2%** report), and Nagdy vs Anthropic Hillclimb comparison
- [Round 008 Codex Audits & Remediation Log](./ai-collab/rounds/008/codex-review.md) — Independent Codex Audit `#1` and Re-Audits `#1`–`#3`, Pass 1–4 fixes, and `v2.5.1` merge closure (`PR #22`–`#26`)
- [Model Benchmarks Guide](./workflow/MODEL-BENCHMARKS-GUIDE.md) — `152` live benchmark runs, role-weighted scoring, and Phase 4 controlled A/B optimization protocol
- [Provider Error Policy](./workflow/PROVIDER-ERROR-POLICY.md) — HTTP status (`401`/`402`/`413`/`429`/`5xx`) classification and `Retry-After` cooldown handling
- [v2.4 Architecture Plan & Decisions](./ai-collab/rounds/007/plan.md) — Gate-1 blueprint, role-mapped skill matrix, and [Decision Log](./ai-collab/rounds/007/decision.md)
- [Round 004 Seera Coffee Forensic Report](./ai-collab/rounds/004/codex-review-brief.md) — Complete `19`-session telemetry, root causes, and `v2.3` Co-Design Gate 1
- [Round 005 Routing & Effort Audit](./ai-collab/rounds/005/p1-routing-audit.md) — OpenCode `v2.4.5` variant resolution analysis and `OPENCODE_EXECUTOR_EFFORT` A/B protocol
- [Round 006 Noor Dental Stress Report](./ai-collab/rounds/006/noor-dental-stress-test-report.md) — Full `noor-dental` 4-phase trace and post-`v2.3.3` speedup analysis

Verify your local checkout anytime under Windows PowerShell 5.1 or PowerShell 7:

```powershell
# Fast parallel JS unit/runtime tests (~6-8s, zero browser required)
npm test   # or: node --test tests/*.test.mjs

# Fast PowerShell suites without re-running JS/Chromium/heavy CLI matrices (~3m/edition)
.\workflow\test-deploy.ps1 -Fast

# Targeted suite(s) only (add -IncludeBrowser to include Playwright QA)
.\workflow\test-deploy.ps1 -Suites 53
.\workflow\test-deploy.ps1 -Fast -IncludeBrowser

# Full release/CI verification (all 53 suites + Chromium QA)
.\workflow\health-check.ps1
.\workflow\test-deploy.ps1
```

## License

Released under the [MIT License](./LICENSE).
