# Model Benchmarks, Power x Efficiency Reference & 3-Stage Ranking

> **Purpose**: Every primary assignment and fallback chain in `opencode-free-factory` is ranked by **Coding Power x Token Efficiency**, not arbitrary insertion order. When the primary model hits quota (`429`) or downtime (`503`/`529`), each role automatically falls back to the **next strongest, most token-efficient model for that specific role** across rotating providers.

---

## 1. Scoring Methodology (`workflow/allowlist.json` -> `role_scores`)

Each model's per-role score (`0–100`) combines four verifiable signals:

1. **Software Engineering & Coding Power**:
   - **SWE-bench Verified** (real multi-file GitHub bug/feature resolution + unit test pass rates).
   - **LiveCodeBench & FrontierCode** (algorithmic repair, code synthesis, test output prediction).
   - **Artificial Analysis Coding / Coding Agents Index**.
2. **Token Efficiency & Verbosity Discipline** *(critical for free daily/RPM quotas)*:
   - Tracks **Artificial Analysis Output Verbosity / Time-to-Solution**.
   - High-verbosity thinkers (notably `GLM-5.x` and extra-heavy thinking tiers) receive an efficiency adjustment so lean high-intelligence models (`DeepSeek-V4.1-Flash`, `Kimi-K3.1-Pro`, `MiniMax-M3.1-Flash`, `Qwen3.8-Max / Qwen3-Coder`) rank higher when solving a task in fewer tokens.
3. **Runtime Specs (`models.json`)**:
   - Native `tool_call: true`, `reasoning: true`, context window (`128K–1M+`), and max output limit.
4. **Strict Transparency on Stealth / OpenCode-Exclusive Models**:
   - Built-in OpenCode endpoints such as `flint-40b-free`, `iceman-free`, `hy4-flash-free`, `mimo-v2.6-flash-free`, and `nemotron-3.5-super-vl-free` do **not** have published official SWE-bench Verified rows (**Unpublished / Stealth**). We score them conservatively using family baselines, `models.json` specs (`200K–1M` context, `tool_call`, `reasoning`), and live completion/tool-call probes in `workflow/smoke-test.ps1`.

---

## 2. Master Benchmark & Efficiency Comparison (All Active + Connectable Free Models)

> **Published Benchmark Ranges** reflect published model cards & 2026 leaderboards across standard agent harnesses (`mini-SWE-agent`, `Droid`, `OpenHands`, `Artificial Analysis`). Numbers are ranges across harness/parameter variants, not identical fixed-harness runs.

| Model / Series | Available Providers | Cost Class | SWE-bench Verified | Context / Out | Tool + Reason | Efficiency / Verbosity Profile | Best Role Fit |
|---|---|---|---|---:|---|---|---|
| **DeepSeek-V4 / V4.1-Flash** | `opencode`, `mistral` *(dev)*, `aihubmix` | `zero_billing` | **~80.6%** *(V4 Pro series)*; V4.1-Flash lean | `200K–1M / 32K–128K` | Yes / Yes | **High** — lean reasoning, low token bloat | `maestro`, `auditor`, `executor` |
| **Kimi-K3.1-Pro / K3** | `nvidia`, `opencode` *(K2.5)* | `zero_billing` | **~76.8% – 80.2%** *(K2.6/K3 series)* | `1M / 66K–262K` | Yes / Yes | **High** — strong repo context & instruction fidelity | `maestro`, `executor` |
| **MiniMax-M3.1-Flash / M3** | `nvidia`, `opencode`, `sambanova` *(dev)*, `aihubmix` *(M2.7)* | `zero_billing` | **~76.1% – 80.2%** *(M2.5 OpenCode / official card)* | `200K–1M / 262K–524K` | Yes / Yes | **High** — strong tool calling (`~76.1%` in OpenCode), fast | `executor` (#1 on external) |
| **Qwen4-Max / Qwen3.8-Max / Qwen3-Coder** | `aihubmix`, `modelscope`, `opencode` *(qwen3.6-plus)*, `groq`/`cerebras` *(3.8-27B)* | `zero_billing` | **~66.5% – 73.4%** *(Qwen3-Coder variants)* | `262K–1M / 66K–262K` | Yes / Yes | **High** — reliable agentic tool use, predictable token curve | `executor`, `maestro` |
| **Mistral Large 4 (`1T-A52B`)** | `nvidia`, `mistral` *(dev)* | `zero_billing` / `dev_free_tier_only` | **Up to ~77.6%** *(newer Large series)* | `262K–1M / 262K` | Yes / Yes | **Medium** — deep analysis, slightly heavier output | `auditor`, `maestro` |
| **Nemotron-3 Ultra (`550B-A55B`)** | `openrouter`, `nvidia`, `kilo`, `aihubmix`, `opencode` | `zero_billing` | **Up to ~71.1%** *(Ultra/Super line)* | `1M / 66K–128K` | Yes / Yes | **Medium** — massive 550B capacity; heavier latency | `auditor`, `maestro` |
| **GLM-5.3-Flash / 5.2 / 5.4** | `nvidia`, `aihubmix`, `sambanova` *(dev)*, `mistral` *(dev)* | `zero_billing` | **~72.8% – 77.8%** *(GLM-5 series)* | `200K–1M / 32K–131K` | Yes / Yes | **Medium (Wordy)** — strong reasoning but verbose; pair with `concise-output` skill | `executor`, `maestro` |
| **Nemotron-3.5 Super-VL (`120B`)** | `opencode`, `openrouter`, `nvidia`, `kilo`, `aihubmix` | `zero_billing` | **Up to ~71.1%** *(Super line)* | `262K–1M / 8K–131K` | Yes / Yes | **High** — concise, strong TTFT and structured output | `executor`, `maestro`, `auditor` |
| **Flint-40B / Flint-v1.1** | `opencode`, `openrouter`, `kilo` | `zero_billing` | *Unpublished (Stealth)* — live-verified tool-call | `262K / 66K–236K` | Yes / Yes | **High** — fast tool execution (`read`, multi-step coding) | `executor` |
| **Iceman-Free** | `opencode` | `zero_billing` | *Unpublished (Stealth)* — live-verified | `262K / 131K` | Yes / Yes | **High** — distinct family for independent audit | `auditor` |
| **Command-A-Plus (`05-2026`) / North-Mini-Code** | `cohere` | `zero_billing` | *Unpublished (Cohere card)* | `128K–256K / 64K` | Yes / Yes | **Medium–High** — crisp enterprise/code review style | `auditor`, `executor` |
| **GPT-OSS-120B** | `groq` *(dev)*, `cerebras` *(dev)*, `sambanova` *(dev)* | `dev_free_tier_only` | **62.4%** *(OpenAI card, high effort)* | `131K / 41K–131K` | Yes / Yes | **High** — ultra-fast on Groq/Cerebras hardware (`csk-` / `gsk_`) | `executor`, `auditor` |
| **HY4-Flash-Free / MiMo-v2.6-Flash** | `opencode` | `zero_billing` | *Unpublished (Stealth)* — live-verified | `200K–1M / 32K–66K` | Yes / Yes | **High** — light fast backups | `executor`, `global` |
| **GLM-4.7-Flash / 4.6 / 4.5** | `zai`, `modelscope`, `aihubmix` | `zero_billing` | Legacy GLM-4 tier | `131K–203K / 33K–131K` | Yes / Yes | **High** — reliable `$0/0` overflow fallback | All roles (overflow) |
| **Gemma-4 (`31B-IT` / `26B-A4B`)** | `aihubmix`, `openrouter`, `google` *(gated)*, `sambanova` *(dev)* | `zero_billing` | Compact dense/MoE open baseline | `131K–262K / 33K` | Yes / Yes | **High** (Note: OpenRouter `:free` 31B timed out on host probe -> use 26B or AIHubMix) | Last-resort fallback |
| **Nemotron-3.5 Lightning (`30B-A3B`)** | `opencode`, `openrouter`, `nvidia`, `kilo`, `aihubmix` | `zero_billing` | **~51.5%** *(Lightning 30B)* | `262K–1M / 66K–262K` | Yes / Yes | **Ultra-High** — ideal for `small_model` (titles/summaries/DCP) | `small_model`, fast fallback |

---

## 3. Ranked Stage Tables (Ordered Strongest -> Backup per Stage)

> Every table enforces **Cross-Family Diversity** (primary Maestro != Executor != Auditor family) and **Power x Efficiency**. When you connect more providers via `.\workflow\connect-free-providers.ps1` and run `.\workflow\sync-providers.ps1 -ProbeLive`, `Build-ChainForPool` automatically interleaves your active pool in this exact priority order!

### Stage 1: `maestro` (Planning, Triage & Architecture)
*Priority criteria: highest reasoning accuracy, architectural judgment, long-context comprehension, and low verbosity.*

| Rank | Model ID | Provider | Status | Role Score | Why Here |
|---:|---|---|---|---:|---|
| **Primary** | `opencode/deepseek-v4.1-flash-free#high` | `opencode` | **Active Live** | **96** | Frontier coding/architecture logic + lean token footprint |
| 2 | `nvidia/moonshotai/kimi-k3.1-pro` | `nvidia` | Connect `nvidia` | **94** | `1M` context, `~80%` SWE-class coding, top repo planning |
| 3 | `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` | `openrouter` | **Active Live** | **93** | Massive 550B reasoning fallback on separate provider |
| 4 | `aihubmix/qwen3.8-max-free` | `aihubmix` | Connect `aihubmix` | **93** | Top Qwen `1M` context flagship (`*-free`) |
| 5 | `nvidia/mistralai/mistral-large-4-1t-a52b` | `nvidia` | Connect `nvidia` | **92** | Strong architecture decomposition (`1T-A52B`) |
| 6 | `modelscope/Qwen/Qwen3-235B-A22B-Thinking-2507` | `modelscope` | Connect `modelscope` | **91** | Strong open-weight MoE thinker |
| 7 | `opencode/nemotron-3.5-super-vl-free` | `opencode` | **Active Live** | **90** | Reliable internal backup (`1M` context) |
| 8 | `nvidia/z-ai/glm-5.3-flash` | `nvidia` | Connect `nvidia` | **88** | High reasoning (use with `concise-output` skill) |
| 9 | `opencode/iceman-free` | `opencode` | **Active Live** | **85** | Clean mid-tier built-in backup |
| 10 | `kilo/kilo-auto/free` | `kilo` | Connect `kilo` | **84** | Smart auto-router safety net |

---

### Stage 2: `executor` (Coding, Multi-File Edits & Tool Calls)
*Priority criteria: highest SWE-bench/LiveCodeBench coding accuracy, dependable JSON tool-calling, and fast turnaround.*

| Rank | Model ID | Provider | Status | Role Score | Why Here |
|---:|---|---|---|---:|---|
| **Primary** | `opencode/flint-40b-free#high` | `opencode` | **Active Live** | **94** | Fast, live-verified tool-calling (`read`/edit), cross-family from `maestro` |
| 2 | `nvidia/minimaxai/minimax-m3.1-flash` | `nvidia` | Connect `nvidia` | **95** | Best external agentic coding (`MiniMax` ~76–80% SWE class) + high speed |
| 3 | `modelscope/Qwen/Qwen3-Coder-30B-A3B-Instruct` | `modelscope` | Connect `modelscope` | **94** | Dedicated code-trained Qwen MoE (`~66.5–73.4%` SWE class), non-verbose |
| 4 | `nvidia/moonshotai/kimi-k3.1-pro` | `nvidia` | Connect `nvidia` | **93** | Deep multi-file coding (`1M` context) |
| 5 | `opencode/deepseek-v4.1-flash-free` | `opencode` | **Active Live** | **92** | Strongest built-in fallback if `flint-40b-free` hits quota |
| 6 | `openrouter/recursive/flint-v1.1:free` | `openrouter` | **Active Live** | **91** | Same Flint coding strength via independent OpenRouter gateway |
| 7 | `nvidia/z-ai/glm-5.3-flash` / `aihubmix/coding-glm-5.3-flash-free` | `nvidia` / `aihubmix` | Connect either | **91** | Coding-tuned GLM-5.3 (`concise-output` recommended) |
| 8 | `openrouter/nvidia/nemotron-3.5-super-vl:free` | `openrouter` | **Active Live** | **90** | Concise structured tool output |
| 9 | `cohere/north-mini-code-1.0` | `cohere` | Connect `cohere` | **88** | Specialized code assistant (`256K` context) |
| 10 | `groq/openai/gpt-oss-120b` / `cerebras/gpt-oss-120b` | `groq` / `cerebras` | Dev Free Tier (`opt-in`) | **86** | Instant-speed `62.4%` SWE fallback when free quotas elsewhere pause |

---

### Stage 3: `auditor` (Plan Critique, Diff Review & Independent Verification)
*Priority criteria: analytical rigor, catching subtle bugs/regressions, strict adherence to verification evidence, and cross-family independence.*

| Rank | Model ID | Provider | Status | Role Score | Why Here |
|---:|---|---|---|---:|---|
| **Primary** | `opencode/iceman-free` | `opencode` | **Active Live** | **92** | Independent family from DeepSeek (`maestro`) & Flint (`executor`), zero shared blind spots |
| 2 | `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` | `openrouter` | **Active Live** | **94** | #1 backup auditor: 550B analytical depth on independent provider |
| 3 | `opencode/deepseek-v4.1-flash-free` | `opencode` | **Active Live** | **93** | Strongest built-in code logic reviewer (note: keep independent from `maestro` when possible) |
| 4 | `nvidia/mistralai/mistral-large-4-1t-a52b` | `nvidia` | Connect `nvidia` | **93** | Frontier European family — totally independent training corpus for audit diversity |
| 5 | `aihubmix/qwen3.8-max-free` | `aihubmix` | Connect `aihubmix` | **92** | Top Qwen verifier (`1M` context) |
| 6 | `nvidia/moonshotai/kimi-k3.1-pro` | `nvidia` | Connect `nvidia` | **91** | Reads entire multi-file diffs in one pass (`1M` context) |
| 7 | `nvidia/z-ai/glm-5.3-flash` | `nvidia` | Connect `nvidia` | **89** | Strong reasoning reviewer |
| 8 | `openrouter/nvidia/nemotron-3.5-super-vl:free` | `openrouter` | **Active Live** | **88** | Clean, fast audit backup |
| 9 | `cohere/command-a-plus-05-2026` | `cohere` | Connect `cohere` | **87** | Distinct Cohere family review model |
| 10 | `groq/openai/gpt-oss-120b` | `groq` | Dev Free Tier (`opt-in`) | **85** | Ultra-fast diff audit safety net |

---

## 4. How Auto-Ranking Works Under the Hood

1. Every model entry in [`allowlist.json`](./allowlist.json) stores `family`, `efficiency`, and `role_scores: { maestro, executor, auditor }`.
2. `Build-ChainForPool` in [`common.ps1`](./common.ps1) accepts `-Role`:
   - Sorts candidates inside each provider strictly from **highest `role_scores[Role]` -> lowest**.
   - Orders providers by each provider's strongest available model for **that specific role**.
   - Interleaves **round-robin** across providers so fallback never stays trapped on a single rate-limited provider.
3. [`sync-providers.ps1`](./sync-providers.ps1) computes `Get-BenchmarkRoleScores` automatically whenever you connect a new provider and run `.\workflow\sync-providers.ps1 -ProbeLive`.

---

## 5. Sources Referenced (Verified 2026-12-05)
- [SWE-bench Leaderboards](https://www.swebench.com/)
- [Artificial Analysis Leaderboards & Efficiency Metrics](https://artificialanalysis.ai/)
- [OpenCode Official Models Docs](https://opencode.ai/docs/console/models/) & local OpenCode `v2.4.5` cache `models.json` (`405` live models, `327` cataloged providers).
