<p align="center">
  <img src="./assets/logo.svg" alt="OpenCode Free Factory" width="760" />
</p>

# OpenCode Free Factory v2.9

> **Free models, with proof — not promises.**
> Zero-cost, fail-closed 3-role engineering crew for OpenCode that keeps API spend at **\$0.00 DB cost**, survives `429` limits, and verifies every edit before claiming done.

[![CI (PS 5.1 & PS 7)](https://github.com/AhmedYakout28/opencode-free-factory/actions/workflows/ci.yml/badge.svg)](https://github.com/AhmedYakout28/opencode-free-factory/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Verified DB Cost](https://img.shields.io/badge/DB%20Cost-%240.00-brightgreen.svg)](#safety)
[![Stress Tested](https://img.shields.io/badge/Stress%20Tested-4%20Full%20Apps%20%7C%20152%20Benchmarks-orange.svg)](#proof)
[![Regression Suite](https://img.shields.io/badge/Tests-53%20PS%20Suites%20%7C%20105%20Node%20Tests-informational.svg)](#docs)

[Quick Start](#quick-start) · [Architecture](#architecture) · [Safety](#safety) · [Proof](#proof) · [Docs](#docs)

---

## Core Overview

**3-Role Cross-Family Crew (`agents/*.md`)**:
- **`maestro`** (*Planner* — primary mode `Maestro`): Strictly read-only outside `.opencode/work/**`; triages tasks, caps plans at `<= 150` lines, and delegates all edits.
- **`executor`** (*Coder*): Single-writer phase implementer running tests and Browser QA with adaptive effort.
- **`auditor`** (*Reviewer*): Separate model family that re-runs checks, reviews the real `git diff`, and blocks fake `PASS` claims (capped 2-round debate + 1-strike fix cap).

**What runs under the hood**:
- **Smart routing and recovery** — `opencode/auto` ranks eligible routes by role, evidence and speed. Recovery favors untried providers, respects project limits and skips disabled free routes. Daily quota warnings are estimates where a daily limit is known. After a failed summary the next compaction can use partial local excerpts. See the [role rankings and account settings](workflow/PROVIDERS-CATALOG.md#free-routing-by-role).
- **One-off prompts** — Run `.\workflow\start-factory.ps1 -Run "Summarize this project"` for a verified exit code after automatic recovery. Direct `opencode run` can still return the first failure. Normal routing includes the public APIsFreeLLM endpoint without a key. Use `/private` before sensitive work to exclude that endpoint.
- **Fail-Closed `$0` + `/private` Mode**: Only allowlisted `zero_billing` routes run by default; `/private` (or `OPENCODE_PRIVACY_MODE=true`) persists per-session privacy limiting calls strictly to `trains_on_data: false` providers.
- **Token & Context Hygiene**: `opencode-dcp` prunes stale turns at `65%` context; `lib/output-compressor.js` trims noisy shell outputs (`> 80` lines / `4000` chars) while preserving 100% of errors, diffs, and exit codes.
- **Deterministic Browser QA (`workflow/browser-qa.mjs`)**: Zero-dependency Node CDP runner checking console errors, failed requests, broken images, overflow, and Arabic RTL layout (`--arabic-rtl`).
- **Skills Without Bloat**: `18` bundled core skills (`skills/`, incl. `prompt-master`), zero-duplicate NTFS Junction reuse of local skills, `1–4` role-matched skills per task, and opt-in `-Pack Capability` (`agent-reach`, `playwright-skill`, `defuddle`, `context7-mcp`, `context-mode`).
- **Transparency, Receipts & Safe Rollback**: Code-generated live status footer (`lib/status-footer.js`), copy-paste PR receipts (`lib/verification-receipt.js`), and Windows-safe file snapshot rollback (`lib/workspace-snapshot.js` — preserves `node_modules/` and junctions).
- **Capped 2-Round Planner ↔ Reviewer Debate**: Native `PLAN_REBUTTAL` / `PHASE_REBUTTAL` flow enforced at runtime in `factory-auto-router.js` (max 1 rebuttal per plan/phase, Coder excluded, objective failures non-contestable, zero self-certification, `DEADLOCK` escalates to the user, and `/private` + `$0` gates apply unchanged).

---

## Quick Start

Windows PowerShell 5.1 or PowerShell 7:

```powershell
git clone https://github.com/AhmedYakout28/opencode-free-factory.git
Set-Location .\opencode-free-factory
.\workflow\deploy.ps1 -ReloadService
```

Optional commands:

```powershell
.\workflow\connect-free-providers.ps1                       # Interactive provider connection wizard
.\workflow\connect-free-providers.ps1 -Providers unorouter  # Re-enter keys for specific provider(s)
# Run from your existing checkout, without re-cloning.
.\workflow\update.ps1
.\workflow\update.ps1 -CheckOnly     # Preview updates
.\workflow\update.ps1 -Redeploy      # Reapply a checkout that is already current
.\workflow\install-community-skills.ps1 -Pack Capability    # On-demand Pack (incl. agent-reach)
```
**Update an existing installation from any PowerShell folder**, including when the installed updater is out of date:

```powershell
& ([scriptblock]::Create((Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/AhmedYakout28/opencode-free-factory/main/workflow/update.ps1').Content)) -Redeploy
```

The updater locates the saved Git checkout, fetches a fast-forward update, and deploys it. It keeps credentials and service settings. It backs up managed files, including manually edited `opencode.json`, before replacing them. If the checkout was moved and cannot be located, append `-RepoDir 'D:\path\to\opencode-free-factory'`.


In OpenCode: `/brainstorm <idea>` · `/build <task>` · `/resume` · `/private` · `/factory-status` · `/stop`.

> **macOS / Linux**: Core configs, JS hooks, agents, commands, and skills are OS-agnostic; run `workflow/*.ps1` via `pwsh` or copy core files into `~/.config/opencode/` and run `opencode reload`.

---

## Architecture

```mermaid
flowchart TD
    U["User / opencode/auto"] --> R["factory-auto-router.js (Role + Quota + Privacy)"]
    R -->|"Healthy $0 route"| C["maestro -> executor -> auditor"]
    R -->|"All routes cooled"| E["NoHealthyRouteError"]
    C --> FB["lib/cooldown-fallback.js (Persisted 3m-12h Cooldown)"]
    C --> DCP["opencode-dcp (65% Prune) + output-compressor"]
    FB --> POOL["Allowlisted $0 Cloud Pool"]
```

Generated from AST via `graphify update .` and exported to Obsidian — **`1,013` nodes · `2,140` edges · `72` communities**:

| `Graphify` Interactive Map | `Obsidian` Vault (`1,085` notes) |
| :---: | :---: |
| ![Graphify architecture map centered on factory-auto-router.js](./assets/graphify-architecture.jpg) | ![Obsidian knowledge graph export of OpenCode Free Factory](./assets/obsidian-knowledge-graph.jpg) |

---

## Proof

| Check | Measured Result | Source |
|---|---|---|
| **Regression Tests** | **`53` PS suites + `105` Node tests** (PS 5.1 & PS 7 CI) | [`workflow/test-deploy.ps1`](./workflow/test-deploy.ps1) |
| **Health Check** | **`PASS=14 WARN=0 FAIL=0`** (`104` model refs, live catalog match) | [`workflow/health-check.ps1`](./workflow/health-check.ps1) |
| **Provider Inventory** | **19** providers and **70** fallback routes per role in the strict preset | [Fallback order](./opencode-fallback.jsonc) · [Provider policies](./workflow/allowlist.json) |
| **Model Benchmarks** | **`152` live runs** across **`24`** routes ( TTFT / `p50` / `p95` / tool rate ) | [`workflow/MODEL-BENCHMARK-RESULTS.md`](./workflow/MODEL-BENCHMARK-RESULTS.md) |
| **Stress Tests (#1–#4)** | **`4` full apps**, **`132 events`** (`model-switched` in `opencode.db`), **`$0.00`** DB cost | [Round 004](./ai-collab/rounds/004/codex-review-brief.md) · [Round 006](./ai-collab/rounds/006/noor-dental-stress-test-report.md) |
| **Output Compression** | **`94.3%`** shell / **`77.2%`** report reduction (**`100%`** protected lines kept) | [`workflow/compression-benchmark.mjs`](./workflow/compression-benchmark.mjs) |

> Local `opencode.db` cost (`$0.0000`) never replaces verifying zero external billing on each provider console.

<details>
<summary><b>Top Measured Routes, Stress-Test Breakdown & Release History (<code>v2.4</code>–<code>v2.9</code>)</b></summary>

#### Top Measured Routes (`152` runs / `24` routes)

| Route (`provider/model`) | Pass | Tool | p50 (ms) | p95 (ms) | Maestro | Executor | Auditor |
|---|---:|---:|---:|---:|---:|---:|---:|
| `cohere/north-mini-code-1.0` *(Trial 1K/mo)* | 88% | 100% | 7,529 | 36,790 | 91 | 89 | 81 |
| `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | 100% | 100% | 21,114 | 55,591 | 89 | 87 | 93 |
| `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | 88% | 100% | 25,024 | 52,335 | 89 | 82 | 86 |
| `tokenharbor/deepseek-v4.1-flash:free` | 75% | 100% | 13,603 | 39,919 | 90 | 81 | 88 |
| `amd-tokenlab/DeepSeek-V4-Flash` | 75% | 100% | 18,586 | 28,627 | 92 | 81 | 86 |

#### Stress-Test Summary
- **#1 Full-stack bilingual (`v2.1`)**: `109.3M` tokens, `31` sessions, `76` files, **`132 events`** (`model-switched`), `0` fatal exhaustions, `$0.00` DB cost.
- **#2 `seera-coffee` (`Round 004`)**: `134.8M` tokens, `19` sessions, `588.8m` continuous run; exposed ping-pong failover, multi-repo greps & overlapping executors fixed in `v2.3`.
- **#3 `noor-dental` RTL (`Round 006`)**: `24/24` Vitest + `22/22` Playwright QA, `61 -> 6` guardrail blocks (`0` false positives), `42.8–104.8s -> 3.9–14.6s` speedup after `v2.3.3`.
- **#4 `safa-care-portal` (`v2.3.7`)**: `36/36` automated checks + clean bilingual QA, `0` fallback budget exhaustions.

#### Release History
- **`v2.9.8`**: The existing updater still fetches and applies GitHub updates from any directory. Existing credentials stay in OpenCode. Retired gateways are blocked in routing and provider discovery even if an older installation still has their keys. The connection wizard supports a local connected-only view. Browser QA and updater tests cover isolated upgrade and cleanup cases.
- **Provider and quota update**: Coarena and LiteRouter join InferDex and FLOP Testnet in the strict preset. The router checks Coarena's sponsored daily allowance and LiteRouter's hourly, four-hour and per-model daily free counters before sending requests. The default threshold is 90%. If LiteRouter cannot report a counter, the explicit free route still applies and server rate limits trigger fallback. Malibu and Kitani are no longer in the connection wizard.
- **Recovery and images**: Quota and account failures rotate through eligible providers, with local recovery for failed context summaries. Auto returns after recovery and the Factory launcher verifies replies even if the native CLI reports the initial error. Attachments require an image-capable route through retries. Maestro can create previews via the free NVIDIA developer endpoint or render local SVG/PNG. Private mode disables remote generation.
- **Incremental update**: Run `.\workflow\update.ps1` from your existing checkout to pull and deploy. Use `-Redeploy` to retry installation from the current checkout.
- **`v2.9.7`**: Excluded `requesty` (paid balance wall), removed `llm7` and stale `kilo/nvidia/nemotron-3-ultra-550b-a55b:free`, added failover for `"balance is too low"` (6h provider cooldown) and `"Model/Endpoint is unavailable"` (`400`/`404`/`422` model-only cooldown), fixed `[30/26]` wizard numbering & `deploy.ps1` self-copy, fixed sticky `Auto` restore on terminal failures and background-child completion, and bundled portable `prompt-master` (`18` core skills).
- **`v2.9.6`**: Excluded `aihubmix` (10-try unpaid recharge paywall), auto-fallback on recharge/top-up/insufficient-balance errors (`6h` provider cooldown), forbade top-up & audit-skip suggestions in `maestro.md`, added 1-command incremental updater (`workflow/update.ps1` + `-CheckOnly`), and added passive cached update notice in `/factory-status`.
- **`v2.9.2`–`v2.9.5`**: Live telemetry fixes, Planner/Coder/Reviewer labels, runtime-capped 2-round Planner↔Reviewer debate (`DEADLOCK` escalation), Windows headless Chrome/Edge zombie prevention (`--do-not-de-elevate`, tree-kill, `--cleanup-orphans`), and NTFS transient lock-open retry.
- **`v2.9` / `v2.9.1`**: Persisted atomic `/private` state, adaptive ranking default-ON, `tool_call_reliable` guard, `90%` daily quota pre-emption, `80`-line/`4000`-char compression, `1,941`-model catalog refresh, and all 12 Codex audit fixes (PR #54).
- **`v2.8`**: Enhanced `/factory-status` (session tokens by role, paid-equivalent USD, quota left), standalone `arabic-rtl-qa` CLI, `-Pack Capability`.
- **`v2.7`**: Quota-wave chains, scarce-quota protection, strictly read-only `maestro`, `/stop`, and `--standalone` isolated probing.
- **`v2.6`**: `PLAN_AUDIT` transparency pause, deterministic live status footer, verification receipts, snapshot rollback, `OPENCODE_PRIVACY_MODE`, `1–4` skill cap, `llm7`/`agnes` candidates.
- **`v2.5`**: `output-compressor.js`, `caveman-mode`, fail-closed `Get-ProviderAdmission`, optional `omniroute`, multi-key cooldown pool, daily quota tracking.
- **`v2.4`**: Redacted JSONL telemetry, atomic Checkpoint 2.0, `/factory-status`, watchdog, selective skill router, `/brainstorm`, read-only task DAG, opt-in adaptive ranking.

</details>

---

## Safety

| Preset | Allowed `cost_class` | Default | Required Env Var |
|---|---|---|---|
| **`strict-free-no-copilot`** | `zero_billing` | **Active** | None |
| `free-plus-dev-tiers` | `zero_billing`, `dev_free_tier_only` | Blocked | `OPENCODE_DEV_FREE_TIERS_CONFIRMED=true` |
| `free-plus-copilot` | `zero_billing`, `copilot_entitlement` | Blocked | `OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true` |
| `free-plus-google` | `zero_billing`, `google_free_tier_only` | Blocked | `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true` |

- **Fail-Closed Guarantee**: When every eligible route is cooled or blocked, `selectOptimalRoute()` throws `NoHealthyRouteError` instead of falling back to paid models.
- **Privacy (Non-ZDR)**: Free cloud APIs do not guarantee Zero-Data-Retention — never send `service.json`, `auth.json`, API keys, or regulated PII.
- **Security Boundary**: Workspace Guard is an **application-layer** guardrail inside OpenCode tools — it is **not an OS, kernel, VM, or container sandbox**. Use a container/VM for untrusted repos.

---

## Layout, `v3.0` Roadmap & Docs

```text
opencode-free-factory/
├── AGENTS.md                        # Portable rules & Tier-S auto-skill table
├── opencode.json / opencode-fallback.jsonc
├── agents/                          # maestro.md, executor.md, auditor.md
├── commands/                        # /build, /resume, /brainstorm, /factory-status, /stop
├── lib/                             # Cooldown, guards, telemetry, checkpoint, compressor, snapshot
├── plugins/factory-auto-router.js   # Unified opencode/auto router & runtime hooks
├── skills/                          # 17 bundled core skills
└── workflow/                        # Deploy, health-check, wizard, sync, QA & 53 test suites
```

**`v3.0` Roadmap (Deferred — Not Yet Built)**:
- Cross-platform Node.js CLI (`npx ... init | doctor | status | qa`) for Windows, macOS & Linux.
- Claude Code & multi-agent integration (CLI-first before MCP).

**Guides & Logs**: [Workflow](./workflow/README.md) · [Providers](./workflow/PROVIDERS-CATALOG.md) · [Skills](./workflow/SKILLS-AND-PLUGINS-GUIDE.md) · [Benchmarks](./workflow/MODEL-BENCHMARKS-GUIDE.md) · [Error Policy](./workflow/PROVIDER-ERROR-POLICY.md) · [Round 007](./ai-collab/rounds/007/plan.md) · [Round 008](./ai-collab/rounds/008/codex-review.md) · [Round 009](./ai-collab/rounds/009/plan.md) · [MIT License](./LICENSE)

```powershell
npm test                                 # Fast JS unit/runtime tests (67 tests)
.\workflow\test-deploy.ps1 -Fast         # Fast PS suites
.\workflow\health-check.ps1              # Full config & live catalog health check
.\workflow\test-deploy.ps1               # Full CI suite (53 suites + Chromium QA)
```
