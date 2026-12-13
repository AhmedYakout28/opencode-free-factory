# Model Benchmarks, Provenance & 3-Stage Efficiency Routing Reference

> **Purpose**: Every primary assignment, fallback chain, and `opencode/auto` routing decision in `opencode-free-factory` combines **coding capability**, **token efficiency**, **cross-family diversity**, and **verified `$0/0` pricing**. This guide separates published benchmarks, live host probes, and heuristic routing scores so no heuristic weight is ever confused with a measured SWE-bench percentage.

---

## 1. Evidence & Provenance Legend (3 Distinct Evidence Types)

Every model entry in [`allowlist.json`](./allowlist.json) includes a `score_provenance` object classifying what backs its `role_scores`:

| Evidence Label | Meaning & Scope | Where Stored |
|---|---|---|
| **`Published Benchmark`** | Public SWE-bench Verified, LiveCodeBench, or Artificial Analysis ranges reported on vendor cards / public leaderboards. Ranges span different harnesses (`mini-SWE-agent`, `Droid`, `OpenHands`) and parameter settings, so they are **not** identical fixed-harness runs. | `score_provenance.published_benchmark` |
| **`Live Capability Probe`** | Direct execution measured on this Windows host via `opencode-cli.exe run` (`PONG` completion, latency in `ms`, `cost=0`, and for executor models `read`/`edit` tool calls). | `score_provenance.live_probe` + `live_verified_at_utc` |
| **`Heuristic Estimate`** | Integer **`role_scores` (`0–100`)** used purely as **relative routing weights** inside `allowlist.json`. They are **NOT** measured SWE-bench or LiveCodeBench percentages — they combine family priors, stealth/probe signals, verbosity adjustments, and `models.json` specs. | `role_scores.{maestro,executor,auditor}` + `score_provenance.role_score_basis = heuristic_routing_weight_not_measured_benchmark` |

### Heuristic Scoring Formula & How Scores Are Updated
1. **Family / Series Priors (`Get-HeuristicRoleScores` in [`sync-providers.ps1`](./sync-providers.ps1))**:
   - Curated baseline weights (`maestro`, `executor`, `auditor` in `74–96`) map known series (e.g., `deepseek-v4`, `kimi-k3`, `qwen3-coder`, `mistral-large-4`, `nemotron-3-ultra`, `flint`, `glm-5`) to role-specific strengths.
   - Unrecognized models start at `74 / 74 / 74`, plus `+5 maestro / +5 auditor / +2 executor` when `models.json` declares `reasoning: true`, and `+3 maestro / +2 executor` when `limit.context >= 256000`.
2. **Verbosity & Token Efficiency Adjustment**:
   - Models classified as `efficiency: "high"` retain full priority; verbose thinkers (`efficiency: "medium"`, e.g., `glm-5.x`, `nemotron-3-ultra`, `mistral-large-4`) are sorted after equally scored lean models AND capped at `medium` effort by `opencode/auto` to protect free daily/RPM quotas.
3. **Candidate Admission Gate (`-ProbeLive` Mandatory)**:
   - Running `.\workflow\sync-providers.ps1` **without** `-ProbeLive` validates full `models.json` cost metadata via `Test-ZeroCostMetadata` (rejecting any non-zero `input`, `output`, `cache_read`, `cache_write`, `reasoning`, `context_over_200k`, or `tiers` price component) and places candidates ONLY in `allowlist.pending_unverified_candidates` (never active in fallback chains).
   - Running `.\workflow\sync-providers.ps1 -ProbeLive` executes an isolated live `PONG` + `$0` cost check before promoting a model into `allowlist.models`, recording `live_verified_at_utc`, updating `score_provenance.live_probe`, and rebuilding `opencode-fallback.jsonc` atomically.
4. **Stealth / OpenCode-Exclusive Models**:
   - `opencode/flint-v1.1-free`, `opencode/iceman-free`, `opencode/hy4-flash-free`, `opencode/mimo-v2.6-flash-free`, `inferx/Agents-A1`, and `kilo/kilo-auto/free` have **no official published SWE-bench Verified rows** (`none (stealth/unpublished)`). Their routing weights carry provenance `live_probe_plus_heuristic` based on direct host probes plus `models.json` specs (`200K–1M` context, `tool_call: true`, `reasoning`).

---

## 2. Master Benchmark, Provenance & Efficiency Comparison

> **Important**: SWE-bench numbers below are **published ranges from vendor cards/leaderboards** (or explicitly marked *Unpublished (Stealth)*), separate from our **Live Probe** and **Heuristic Role Score** columns.

| Model / Series | Active Providers (`zero_billing`) | Published Benchmark Range | Live Probe Status (2026-12-05) | Context / Out | Efficiency Profile | Provenance Class |
|---|---|---|---|---:|---|---|
| **DeepSeek-V4 / V4.1-Flash** | `opencode`, `tokenharbor` | **~80.6%** *(V4 Pro series, published card)* | **PASS** (`opencode` PONG; `tokenharbor` 2438–2613ms `cost=0`) | `200K–1M / 32K–128K` | **High** — lean reasoning, low token bloat | `Published + Heuristic` |
| **Qwen3-Coder-Next / Qwen3.6-35B** | `inferx` | **~66.5% – 73.4%** *(Qwen3-Coder variants)* | **PASS** (`inferx` 1624–6237ms `cost=0`) | `262K / 66K–131K` | **High** — dedicated code MoE, concise | `Published + Heuristic` |
| **Mistral Large 4 (`1T-A52B`)** | `nvidia` | **Up to ~77.6%** *(published Mistral card)* | **PASS** (`nvidia` 10759ms `cost=0`) | `262K–1M / 262K` | **Medium** — deep audit, heavier latency/output | `Published + Heuristic` |
| **Nemotron-3 Ultra (`550B-A55B`)** | `kilo`, `nvidia`, `openrouter` | **Up to ~71.1%** *(Ultra/Super card)* | **PASS** (`nvidia` 1890ms, `kilo` 2627ms, `openrouter` OK) | `1M / 66K–128K` | **Medium** — 550B reasoning; capped at `medium` in auto mode | `Published + Heuristic` |
| **Nemotron-3.5 Super-VL (`120B`)** | `opencode`, `kilo`, `nvidia`, `openrouter` | **Up to ~71.1%** *(Super line card)* | **PASS** (`nvidia` 1322ms, `kilo` 1641ms, `opencode`/`openrouter` OK) | `262K–1M / 8K–131K` | **High** — concise structured JSON output | `Published + Heuristic` |
| **Flint-40B / Flint-v1.1** | `opencode`, `kilo`, `openrouter` | *Unpublished (Stealth)* | **PASS** (`opencode` PONG+`read` verified; `kilo` 6207ms `cost=0`) | `262K / 66K–236K` | **High** — fast tool calling, default `executor` | `Live Probe + Heuristic` |
| **Iceman-Free** | `opencode` | *Unpublished (Stealth)* | **PASS** (`opencode` PONG `cost=0`) | `262K / 131K` | **High** — distinct audit family, default `auditor` | `Live Probe + Heuristic` |
| **Command-A-Plus (`05-2026`) / North-Mini-Code** | `cohere` | *Unpublished (Cohere card)* | **PASS** (`cohere` 942–1560ms `cost=0`) | `128K–256K / 64K` | **Medium–High** — reliable `$0/0` review/code | `Live Probe + Heuristic` |
| **GLM-4.5-Flash** | `zai` | Legacy GLM-4 prior *(no direct SWE-bench claimed)* | **PASS** (`zai` 3192ms `cost=0`) | `128K / 32K–64K` | **High** — clean `$0/0` overflow fallback | `Published + Heuristic` |
| **Agents-A1 / Beam / Laguna / Ernie-5.5** | `inferx`, `kilo`, `nvidia`, `openrouter` | *Unpublished (Stealth/Card)* | **PASS** (`1131–6944ms` `cost=0`) | `128K–262K` | **Medium–High** — verified cross-provider pool | `Live Probe + Heuristic` |
| **HY4-Flash-Free / MiMo-v2.5 / v2.6-Flash** | `opencode`, `tokenharbor` | *Unpublished (Stealth)* | **PASS** (`tokenharbor` 2537–2696ms; `opencode` OK) | `200K–1M / 32K–66K` | **High** — light fast backups | `Live Probe + Heuristic` |
| **Gemma-4 (`31B-IT` / `26B-A4B`)** | `inferx`, `openrouter`, `google` *(gated)* | Compact open-weight baseline | **PASS** on `inferx` (`6388ms`); timed out on OpenRouter `:free` & Google | `131K–262K / 33K` | **Medium–High** — secondary fallback | `Published + Heuristic` |
| **Nemotron-3.5 Lightning (`30B-A3B`)** | `opencode`, `kilo`, `nvidia`, `openrouter` | **~51.5%** *(published Lightning card)* | **PASS** (`1016–1258ms` `cost=0`) | `262K–1M / 66K–262K` | **Ultra-High** — ideal for `small_model` (titles/DCP) | `Published + Heuristic` |
| **Google Gemini 3.5 Flash Lite** | `google` *(opt-in only)* | Vendor lightweight card | **PASS** (`3563ms` live probe on host) | `1M` | **High** — gated behind `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED` | `Live Probe + Heuristic` |
| **GPT-OSS-120B** *(account-gated)* | `groq` *(dev)*, `sambanova` *(dev)* | **62.4%** *(OpenAI card, high effort)* | `groq` hit `Request too large`; `sambanova` timed out `>15s` on host | `131K / 41K–131K` | **High** *(opt-in `dev_free_tier_only` only)* | `Published + Heuristic` |

---

## 3. Ranked Stage Tables (Ordered Strongest -> Backup per Stage)

> Fixed role primaries enforce **Cross-Family Diversity** (`maestro`=`deepseek`, `executor`=`flint`, `auditor`=`iceman`), distinct `family` values, and rejection of opaque auto-routers (`is_auto_router: true`) as fixed primaries. Fallback chains and `opencode/auto` select from the verified `$0/0` pool below.

### Stage 1: `maestro` / `plan` (Planning, Triage & Architecture)
*Priority: reasoning accuracy, architectural decomposition, long-context tracking, and low verbosity.*

| Rank | Model ID | Provider | Provenance Class | Role Weight *(Heuristic)* | Notes |
|---:|---|---|---|---:|---|
| **Primary** | `opencode/deepseek-v4.1-flash-free#high` | `opencode` | `Published + Heuristic` | **96** | Lean frontier coding logic, `200K+` context |
| 2 | `tokenharbor/deepseek-v4.1-flash:free` | `tokenharbor` | `Published + Heuristic` | **96** | Independent gateway (`2613ms` verified `cost=0`) |
| 3 | `kilo/nvidia/nemotron-3-ultra-550b-a55b:free` | `kilo` | `Published + Heuristic` | **93** | Deep 550B architectural reasoning (`medium` efficiency cap) |
| 4 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `nvidia` | `Published + Heuristic` | **93** | Direct NVIDIA NIM endpoint (`1890ms` `cost=0`) |
| 5 | `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` | `openrouter` | `Published + Heuristic` | **93** | Verified cross-provider fallback |
| 6 | `nvidia/mistralai/mistral-large-4-1t-a52b` | `nvidia` | `Published + Heuristic` | **92** | Large 1T-A52B planning/decomposition |
| 7 | `opencode/nemotron-3.5-super-vl-free` | `opencode` | `Published + Heuristic` | **90** | High-efficiency internal fallback |
| 8 | `inferx/Qwen3.6-35B-A3B-FP8` | `inferx` | `Published + Heuristic` | **88** | Fast FP8 Qwen3.6 MoE (`1624ms` `cost=0`) |

### Stage 2: `executor` / `build` (Coding, Multi-File Edits & Tool Calls)
*Priority: reliable JSON `read`/`edit`/`write` tool calls, code synthesis accuracy, and fast turnaround.*

| Rank | Model ID | Provider | Provenance Class | Role Weight *(Heuristic)* | Notes |
|---:|---|---|---|---:|---|
| **Primary** | `opencode/flint-v1.1-free` *(adaptive `#medium`/`#high` on variant-capable fallbacks)* | `opencode` | `Live Probe + Heuristic` | **94** | Fast, cross-family from `maestro` & `auditor`, built-in `$0/0` |
| 2 | `nvidia/minimaxai/minimax-m3.1-flash` | `nvidia` | `Published + Heuristic` | **94** | MiniMax M3 ~76.1-80.2% SWE-bench class; live `1899ms` (`$0.00`) on `40 RPM` NIM tier (zero TokenHarbor quota contention) |
| 3 | `tokenharbor/deepseek-v4.1-flash:free` | `tokenharbor` | `Published + Heuristic` | **93** | Strong coding + tool execution; **9.7s** avg / **0** errors across 100 Stress Test #3 turns (`$0.00`) |
| 4 | `nvidia/moonshotai/kimi-k3.1-pro` | `nvidia` | `Published + Heuristic` | **92** | Kimi-K3 ~76.8-80.2% SWE-bench Verified class; live `21495ms` (`$0.00`, `1M` ctx) |
| 5 | `google/gemini-3.5-flash-lite` *(opt-in)* | `google` | `Live Probe + Heuristic` | **92** | `956ms` live probe on unbilled AI Studio project (`OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`) |
| 6 | `tokenharbor/deepseek-v4-flash:free` | `tokenharbor` | `Published + Heuristic` | **91** | Independent per-model quota window from `v4.1` on TokenHarbor (`2438ms` probe) |
| 7 | `inferx/Qwen3.6-35B-A3B-FP8` | `inferx` | `Published + Heuristic` | **90** | Fast FP8 Qwen3.6 MoE (`1624ms` `$0.00`) |
| 8 | `cohere/north-mini-code-1.0` | `cohere` | `Live Probe + Heuristic` | **89** | Code-specialized Cohere endpoint (`943ms` `cost=0`) |
| 9 | `kilo/recursive/flint-v1.1:free` | `kilo` | `Live Probe + Heuristic` | **86** | Demoted below faster providers after `40-55s` avg / `623.9s` max throttling in Stress Test #3/#4 |

### Stage 3: `auditor` (Plan Critique, Diff Review & Independent Verification)
*Priority: analytical rigor, catching regressions, and independent model family from `maestro` & `executor`.*

| Rank | Model ID | Provider | Provenance Class | Role Weight *(Heuristic)* | Notes |
|---:|---|---|---|---:|---|
| **Primary** | `opencode/iceman-free` | `opencode` | `Live Probe + Heuristic` | **92** | Distinct family from DeepSeek (`maestro`) & Flint (`executor`) |
| 2 | `kilo/nvidia/nemotron-3-ultra-550b-a55b:free` | `kilo` | `Published + Heuristic` | **94** | #1 backup auditor: 550B analytical depth (`2627ms` `cost=0`) |
| 3 | `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | `nvidia` | `Published + Heuristic` | **94** | Direct NVIDIA 550B reviewer |
| 4 | `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` | `openrouter` | `Published + Heuristic` | **94** | Independent OpenRouter 550B reviewer |
| 5 | `nvidia/mistralai/mistral-large-4-1t-a52b` | `nvidia` | `Published + Heuristic` | **93** | Independent European frontier family |
| 6 | `tokenharbor/deepseek-v4.1-flash:free` | `tokenharbor` | `Published + Heuristic` | **93** | Strong logic reviewer (`2613ms` `cost=0`) |
| 7 | `inferx/Qwen3.6-35B-A3B-FP8` | `inferx` | `Published + Heuristic` | **88** | Fast MoE code review fallback |
| 8 | `cohere/command-a-plus-05-2026` | `cohere` | `Live Probe + Heuristic` | **87** | Distinct Cohere review family (`1560ms` `cost=0`) |

---

## 4. How `opencode/auto` Smart Role & Effort Routing Works (`plugins/factory-auto-router.js`)

OpenCode auto-discovers `plugins/factory-auto-router.js`, adding **`Auto (Free Factory - Best per Role & Effort)`** (`opencode/auto`) directly in the OpenCode **Models** selector alongside your individual models:

1. **Reads Only Verified Active Models (`allowlist.models`)**:
   - Enforces `active_preset` and all fail-closed billing env gates (`OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED`, `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED`, `OPENCODE_DEV_FREE_TIERS_CONFIRMED`).
   - Never selects from `pending_unverified_candidates`, `excluded_broken_models`, or opaque `is_auto_router` proxies.
   - Reads and persists real server `retryAfterMs` cooldown durations (clamped `3m–12h`) across restarts in `~/.config/opencode/factory-auto-cooldown.state.json`. As the single unified failover and cooldown engine (via `lib/cooldown-fallback.js`, replacing `opencode-runtime-fallback` removed in v2.3), it classifies `provider.free-limit`, `free-models-per-day`, and `tenant quota exceeded` as provider-wide lockouts, executes round-robin fallback across `opencode-fallback.jsonc`, and pre-emptively routes subagents and compaction child sessions onto healthy `$0/0` providers.
2. **Role + Complexity + Thinking Effort (`variant`) Selection**:
   - Maps active OpenCode agent -> role (`plan`/`maestro` -> `maestro`, `build`/`executor` -> `executor`, `auditor` -> `auditor`).
   - Classifies prompt complexity (`simple`, `standard`, `complex`) from length, attached files, and keywords.
   - Picks desired thinking effort:
     - `maestro`/`plan`: `high` for architectural/multi-file planning; `medium` for short FAST-TRACK prompts.
     - `executor`/`build`: `low` for tiny/simple edits; `medium` default; `high` for complex debugging/multi-file refactors.
     - `auditor`: `high` for verification & diff review.
   - **Quota Protection**: Caps verbose `efficiency: "medium"` models at `medium` effort in auto mode, reserving `high` for `efficiency: "high"` models.
   - **Fail-Safe Variant Guard**: Checks the selected model's actual supported `variants` array in OpenCode before attaching a variant (falls back down safely or omits `variant` on models with `variants: []` so switching never errors; never picks `max`/`xhigh`).

---

## 5. Sources Referenced (Verified 2026-12-05)
- [SWE-bench Leaderboards](https://www.swebench.com/)
- [Artificial Analysis Leaderboards & Efficiency Metrics](https://artificialanalysis.ai/)
- [OpenCode Official Models Docs](https://opencode.ai/docs/console/models/) & local OpenCode `v2.4.5` catalog.
