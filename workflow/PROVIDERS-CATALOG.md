# Complete OpenCode Provider & Services Catalog

- **Generated from**: local OpenCode cache `models.json` (`opencode v2.4.5`)
- **Total providers in catalog**: **327** (**74** with `$0/0` entries, **253** paid/BYOK/enterprise)
- **Links Verified**: Live HTTP check completed on `2026-12-05` (see status column; `403 Browser-Only` indicates anti-bot challenge that works in a normal browser)
- **See Also**: [MODEL-BENCHMARKS-GUIDE.md](./MODEL-BENCHMARKS-GUIDE.md) (ranked 3-stage model tables) & [SKILLS-AND-PLUGINS-GUIDE.md](./SKILLS-AND-PLUGINS-GUIDE.md) (skills & plugins efficiency guide)

## Image inputs and previews

Auto and retries require an explicit image capability for attachments. Capability metadata comes from [models.dev](https://models.dev/api.json) and the InferDex Batch image probe. Availability depends on the connected account. InferDex Flex remains text-only here after image timeouts.

On explicit request, Maestro can call `factory_image` for a 1024 × 1024 [NVIDIA FLUX.2 Klein 4B](https://build.nvidia.com/black-forest-labs/flux_2-klein-4b/build) prototype using the connected NVIDIA key. Only the model-written description goes to the image endpoint. Files are saved under `.opencode/work/images/`. Private mode disables this endpoint. Use local SVG or PNG rendering for private work, precise UI diagrams or unavailable service.

## Free routing by role

The strict preset lists 19 providers including one keyless public endpoint. A saved key alone does not confirm free access. The sign-up table and full catalog below are historical snapshots. The current routing source is [allowlist.json](./allowlist.json), and the generated order is in [opencode-fallback.jsonc](../opencode-fallback.jsonc).

| Role | Default without extra keys | How Auto chooses |
|---|---|---|
| Maestro | DeepSeek V4.1 Flash Free, medium | Save NVIDIA developer capacity and trial points for harder work. Prefer a quick response for simple prompts. |
| Executor | Nemotron 3.5 Super VL Free | Prefer coding quality for substantial work. Latency breaks ties. A slower measured coder remains eligible. |
| Auditor | MiMo V2.6 Flash Free | Prefer an independent family. Token Harbor is a review option when enabled. If another role already used DeepSeek, prefer a different family. |

Each round gives priority to providers with more headroom for that role. The router skips disabled, disconnected, cooling or disallowed routes and prefers an untried provider within the family rules. A project can set tighter limits. Each role has 62 listed backups before availability and privacy checks. A successful response ends recovery.

### Account settings and limits

| Provider | Check before use |
|---|---|
| [OpenCode](https://opencode.ai/docs/console/models/) | Use the free IDs inside OpenCode. Offers can expire. The paid IDs look similar. |
| [Token Harbor](https://tokenharbor.ai/docs/api/allowance) | Verify email. Dashboard → Data & privacy → Free models. Enable only after reviewing [retention and data use](https://tokenharbor.ai/privacy). Shared 7-day allowance. Otherwise skip the provider. |
| [NVIDIA](https://build.nvidia.com/nvidia/nemotron-3.5-super-vl-120b-a12b) | Free development endpoint only. Check current entitlement and limits. |
| [Kilo](https://kilo.ai/docs/getting-started/using-kilo-for-free) and [Z.ai](https://docs.z.ai/guides/overview/pricing) | Choose the free route explicitly. Upstream limits and availability vary. |
| [AMD Token Lab](https://notebooks.amd.com/tokenlab) | New accounts start with 5 points over 30 days. No daily refill. |
| [InferAll](https://inferall.ai/) | 25 initial open NIM calls, then 25/day without payment. |
| [OpenRouter](https://openrouter.ai/docs/api/reference/limits) and [Kenari](https://kenari.id/en/docs/free-models) | 50/day each without a top-up. Budget 20 and 5 requests/minute respectively. Model-specific limits may be lower. |
| [UnoRouter](https://unorouter.com/en) and [Cohere](https://docs.cohere.com/docs/rate-limits) | About one request/minute per free UnoRouter model. Cohere trial is for evaluation, 1,000 requests/month. |
| [InferX](https://www.inferx.net/pricing/faq), [Agnes](https://wiki.agnes-ai.com/en/docs/faqs), [MegaNova](https://docs.meganova.ai/tiers/tier-1) | Check tenant and model limits. InferX recorded repeated quota errors. Agnes is excluded from private mode. |

If a free route is disabled at account level, the router cools the provider and continues elsewhere. A missing endpoint cools only that model. After a summary failure, the next compaction can use bounded local excerpts. Check the checkpoint and phase artifacts before repeating work. Excerpts may omit earlier details. No API key or privacy setting is changed automatically.

### Live checks on 2027-01-01

Each added route returned HTTP 200 with its exact requested model ID and a valid echo tool call on synthetic input. Individual timings include catalog lookup. They cannot establish typical latency or code quality. No quota was intentionally exhausted.

For one-off prompts use [start-factory.ps1](./start-factory.ps1) with `-Run`. OpenCode 2.7.0 can return exit 1 for the original request even after successful recovery. The launcher checks the same session for the matching error, a Factory continuation, a completed reply and a successful idle event. It returns 0 for that recovery and keeps the failure code if verification fails. Direct `opencode run` and isolated cost probes keep their original exit codes.

```powershell
.\workflow\start-factory.ps1 -Run "Summarize this project"
```

| Added route | Evidence and use |
|---|---|
| [OpenRouter GLM 5.3 Free](https://openrouter.ai/z-ai/glm-5.3:free) | Zero price limits on the probe and server-reported cost 0. Shared daily pool. [Model report](https://huggingface.co/zai-org/GLM-5.3) lists 66.9 on DeepSWE. |
| [NVIDIA Qwen 4 35B A3B](https://build.nvidia.com/qwen/qwen4-35b-a3b) | Developer endpoint, zero catalog price. No per-call receipt. Prefer for implementation over routine planning. |
| [Kenari Lightning and GLM 4.6V Flash](https://kenari.id/en/docs/free-models) | Both listed as free and requested by explicit `:free` ID. No per-call receipts. Lightning took 1.5 s and GLM took 27 s on these probes. |
| [APIsFreeLLM free-ai](https://apisfreellm.com/) | No account, wallet or real key. Tested streamed tool call, tool response and isolated OpenCode 2.7.0 PONG with local cost 0. Single IP shares 10M tokens or 10,000 requests per day, whichever runs out first. One request/s, two concurrent, 32K context. |
| [InferDex](https://inferdex.dev/docs) | DeepSeek V4.1 Flash 1214 Flex and Batch passed tool calls with exact IDs, API cost 0 and OpenCode PONG using stored keys. Only explicit `:free` routes. Flex is capacity dependent. Batch may queue. The repeated `inferdex/` in the full reference is the provider prefix plus the upstream ID. |
| [FLOP testnet](https://docs.flop.network/docs/testnet-free-broker) | Qwen3 14B passed tool calls and OpenCode PONG using a sponsored key. Zero catalog pricing and local cost, no per-request dollar receipt. Uses `max_tokens`. Shared pool, 10 FLOP per rolling day per key, 10 new requests/minute. |

[APIsFreeLLM](https://apisfreellm.com/) is available automatically in normal mode. It needs no account or key. Use `/private` before sending sensitive work to exclude this route. Provider limits and billing safeguards still apply.

The wizard saves credentials to OpenCode. InferDex and FLOP have verified free routes. AetherComputee and Munito remain key-storage candidates. Neither candidate is used for generation.

### Additional free API candidates

| Candidate | Free access and test result |
|---|---|
| [NaraRouter](https://router.bynara.id/) | Tier 0 advertises 30M tokens per day shared by eligible models. With a zero paid balance, GLM 5.3 Flash and Mistral Medium returned the expected tool call. GPT-6 Luna returned 403. The gateway can use paid balance for billable requests. Keep the key in the wizard pending a documented free-only guard. |
| [SilvR AI](https://silvrai.net/free) | $3.50 daily shared allowance across listed models. The public catalog is reachable. Account access and tool calls still need verification. |
| [GrexLabs](https://www.grexlabs.in/free-anonymous-api) | Anonymous explicit `:free` routes. The public catalog returned zero prices for the tested IDs, while generation returned 403 from the gateway firewall. Removed from onboarding and blocked in routing. |
| [Coarena](https://coarena.ai/docs) | GPT-6.2 Sol, GPT-6.1 Terra, GPT-6 Luna and DeepSeek V4.1 Flash passed live tool calls. The connected Free account had a $1 daily sponsored allowance and 10 requests/min. The router checks the Free plan, absence of paid credits, remaining allowance and zero model pricing on each request. The router moves away at 90% of the sponsored daily allowance. Coarena may use prompts in licensed datasets. Blocked in private mode. |
| [LiteRouter](https://docs.literouter.com/credits) | GLM 5.4, DeepSeek V4.1 Flash 1214 Thinking, Qwen3 Coder and Qwen3.8 Flash passed tool calls on explicit `:free` routes. The Basic account reported 100 requests/day per selected model, 200/hour and 600 per four hours shared. Blocked in private mode. |

For the two NaraRouter models that passed the tool smoke test, start evaluation with GLM for Maestro and Executor and Mistral for an independent Auditor. [Artificial Analysis](https://artificialanalysis.ai/models/glm-5-3-flash) has a coding evaluation for GLM. The smoke test confirms tool compatibility, and it does not establish coding quality or sustained throughput.

```powershell
.\workflow\connect-free-providers.ps1 -Providers aethercomputee,munito,inferdex,flop-broker -NoSync
```

- [AetherComputee](https://www.aethercomputee.com/cursor-setup) — sign up for Free, claim the daily quota in the console and copy the active key under API Keys.
- [Munito](https://docs.munito.ai/quickstart) — verify your phone, create an [inference-only key](https://console.munito.ai/keys) and stay on Free without adding credits.
- [InferDex](https://inferdex.dev/docs) — verify email and link Google or GitHub. Create a requests-only key restricted to the Flex and Batch free IDs. No deposit required.
- [FLOP testnet](https://docs.flop.network/docs/testnet-free-broker) — complete verification on the [broker page](https://broker.testnet.flop.network/) and generate a reusable sponsored key. No wallet needed.

### Candidates outside the active preset

| Candidate | Reason to keep it out |
|---|---|
| [AetherComputee](https://www.aethercomputee.com/docs) | Advertises GLM 5.3 Flash, DeepSeek V4.1 Flash and MiMo 2.6 Flash. Claim 5M daily in console, 50M monthly cap and 5 RPM. [Terms](https://aethercomputee.com/terms) permit prompt logging. The balance check required an authenticated console session. Verify the daily claim and exclude paid overage before testing. |
| [Munito AI](https://docs.munito.ai/rate-limits) | [Phone verification](https://docs.munito.ai/pricing), spare capacity. 1M tokens/day per listed DeepSeek V4.1 Flash variant. Other chat models list 4M but the [changelog](https://docs.munito.ai/changelog) gives lower limits for some models. Confirm per account and keep paid credits separate. |
| Other InferDex and FLOP models | Muse Ember rejected tools. FLOP DeepSeek returned 503 and Qwen2.5 14B omitted the requested tool. Qwen3 8B passed an isolated check but hit rate limits and timed out on the installed profile. |
| [Draqee listing for APInex](https://draqee.com/tools/apinex) | [APInex](https://apinex.bond/) requires at least $7 in top-ups for the 25M daily allowance. |
| [OVHcloud](https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-capabilities) | GPT-OSS 20B, 120B and Qwen3.6 35B passed **anonymous** tool probes. Two requests/minute per IP per model. The regular configured provider can send an account key to priced routes. |
| [Vaaya](https://vaaya.ai/free-llm-api) | Disable Keep going on credit before using free quota. Account setting unverified, no generation attempted. |
| [InferAll Qwen 4 35B](https://inferall.ai/models) | Returned Nemotron Ultra instead of the requested Qwen model. |
| OpenRouter Gemma 4 31B, Intellect 4 and ZenMux GLM 4.7 Flash / 4.6V Flash | HTTP 429 on these probes. No new admissions. |
| [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) | 10,000 Neurons/day on Workers Free. Exclude paid-only models. |

### Model order and latency

The three position columns are the static backup numbers for this snapshot. Auto can reorder them for the live inventory, task, recent performance and family separation. Scores are routing weights in planner, coder, reviewer order. A partial run hit quota. Estimates are discounted toward 70. P95 is historical response time in seconds, not a guaranteed delay. Blocked rows have unreliable tools. Opt-in rows require another preset. See [raw runs](./MODEL-BENCHMARK-RESULTS.md).

| Model | Plan | Code | Review | Weights P/C/R | P95 s | Evidence |
|---|---:|---:|---:|---:|---:|---|
| `opencode/nemotron-3.5-super-vl-free` | 1 | primary | 3 | 78/77/78 | - | estimate |
| `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | 8 | 1 | 2 | 89/82/86 | 52.3 | measured |
| `agnes/agnes-3.0-flash` | 2 | 2 | 5 | 77/78/76 | - | estimate |
| `opencode/hy4-flash-free` | 30 | 3 | 20 | 77/77/77 | - | estimate |
| `kilo/nvidia/nemotron-3.5-super-vl:free` | 3 | 4 | 4 | 77/76/77 | - | estimate |
| `meganova/mistralai/Mistral-Small-3.2-24B-Instruct-2506` | 5 | 5 | 7 | 74/75/74 | - | estimate |
| `zai/glm-4.5-flash` | 4 | 6 | 6 | 75/75/75 | - | estimate |
| `amd-tokenlab/DeepSeek-V4-Flash` | 6 | 7 | 8 | 92/81/86 | 28.6 | measured |
| `tokenharbor/deepseek-v4.1-flash:free` | 7 | 8 | 1 | 90/81/88 | 39.9 | measured |
| `openrouter/z-ai/glm-5.3:free` | 9 | 9 | 9 | 80/81/81 | - | estimate |
| `inferdex/inferdex/deepseek-v4.1-flash-1214-flex:free` | 25 | 10 | 25 | 79/80/79 | - | estimate |
| `inferx/Qwen3-Coder-Next-FP8` | 36 | 11 | 36 | 76/80/78 | - | estimate |
| `kenari/glm-4-7-flash:free` | 12 | 12 | 27 | 75/76/75 | - | estimate |
| `unorouter/glm-4.5-flash:free` | 13 | 13 | 13 | 75/76/75 | - | estimate |
| `flop-broker/qwen/qwen3-14b` | 15 | 14 | 16 | 70/71/69 | - | estimate |
| `inferall/nvidia/nemotron-3.5-lightning-30b-a3b` | 38 | 15 | 14 | 72/71/72 | - | estimate |
| `cohere/north-mini-code-1.0` | 16 | 16 | 15 | 69/69/69 | 36.8 | measured |
| `apisfreellm/free-ai` | 17 | 17 | 17 | 64/66/63 | - | estimate |
| `nvidia/qwen/qwen4-35b-a3b` | 34 | 18 | 31 | 75/77/75 | - | estimate |
| `agnes/agnes-2.5-flash` | 19 | 19 | 22 | 74/75/74 | - | estimate |
| `opencode/nemotron-3.5-lightning-free` | 53 | 20 | 54 | 73/76/72 | - | estimate |
| `kilo/nvidia/nemotron-3.5-lightning:free` | 31 | 21 | 33 | 73/75/72 | - | estimate |
| `amd-tokenlab/Gemma-4-31B-IT` | 32 | 22 | 23 | 77/77/78 | - | estimate |
| `tokenharbor/deepseek-v4-flash:free` | 22 | 23 | 18 | 86/77/79 | 55.7 | measured |
| `openrouter/google/gemma-4-26b-a4b-it:free` | 56 | 24 | 56 | 73/75/74 | - | estimate |
| `inferdex/inferdex/deepseek-v4.1-flash-1214-batch:free` | 10 | 25 | 10 | 79/79/79 | - | estimate |
| `inferx/Devstral-2-123B-Instruct-2512-int4-AutoRound` | 11 | 26 | 11 | 77/79/78 | - | estimate |
| `kenari/nemotron-3-5-lightning:free` | 52 | 27 | 52 | 73/75/72 | - | estimate |
| `inferall/nvidia/nemotron-3-ultra-550b-a55b` | 14 | 28 | 28 | 72/70/71 | 29.9 | partial |
| `cohere/command-a-plus-05-2026` | 29 | 29 | 29 | 69/69/69 | - | estimate |
| `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | 50 | 30 | 47 | 73/75/72 | - | estimate |
| `opencode/iceman-free` | 18 | 31 | 32 | 77/73/73 | 8.9 | partial |
| `kilo/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` | 20 | 32 | 21 | 75/75/75 | - | estimate |
| `amd-tokenlab/DeepSeek-V4.1-Flash` | 21 | 33 | 34 | 86/75/77 | 44.6 | measured |
| `tokenharbor/mimo-v2.5:free` | 33 | 34 | 30 | 75/75/75 | - | estimate |
| `openrouter/nvidia/nemotron-3.5-lightning:free` | 59 | 35 | 59 | 73/75/72 | - | estimate |
| `inferx/gemma-4-31B-it-fp8` | 26 | 36 | 26 | 77/77/78 | - | estimate |
| `kenari/nemotron-3-nano-omni-30b-a3b-reasoning:free` | 27 | 37 | 37 | 75/75/75 | - | estimate |
| `inferall/nvidia/nemotron-3.5-super-vl-120b-a12b` | 28 | 38 | 38 | 72/70/71 | 31.1 | partial |
| `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | 23 | 39 | 19 | 75/75/75 | - | estimate |
| `opencode/flint-v1.1-free` | 39 | 40 | 41 | 76/73/72 | 10.3 | partial |
| `kilo/reflection/beam-contributor` | 40 | 41 | 42 | 68/70/68 | - | estimate |
| `amd-tokenlab/MiniCPM-V-4.7-35B-A3B` | 41 | 42 | 43 | 75/74/74 | - | estimate |
| `tokenharbor/mimo-v2.6-flash:free` | 42 | 43 | 39 | 75/75/75 | - | estimate |
| `openrouter/nvidia/nemotron-3.5-super-vl:free` | 24 | 44 | 24 | 75/75/75 | - | estimate |
| `inferx/Agents-A1` | 45 | 45 | 45 | 71/72/71 | - | estimate |
| `kenari/solar-mini-4-5:free` | 37 | 46 | 46 | 74/75/74 | - | estimate |
| `nvidia/stepfun-ai/step-5-preview` | 43 | 47 | 40 | 75/75/75 | - | estimate |
| `opencode/mimo-v2.6-flash-free` | 47 | 48 | primary | 74/73/72 | 26.2 | partial |
| `kilo/stealth/glyph-cluster` | 48 | 49 | 49 | 68/70/68 | - | estimate |
| `amd-tokenlab/Qwen3.8-27B` | 49 | 50 | 50 | 21/72/12 | 58.2 | measured |
| `openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` | 35 | 51 | 35 | 75/75/75 | - | estimate |
| `kenari/glm-4-6v-flash:free` | 46 | 52 | 12 | 73/74/76 | - | estimate |
| `nvidia/poolside/laguna-xs-2.1` | 55 | 53 | 53 | 62/66/62 | - | estimate |
| `opencode/deepseek-v4.1-flash-free` | primary | 54 | 48 | 80/72/72 | 31.1 | partial |
| `kilo/recursive/flint-v1.1:free` | 54 | 55 | 55 | 60/60/60 | - | estimate |
| `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` | 44 | 56 | 44 | 75/75/75 | - | estimate |
| `nvidia/nvidia/nemotron-3.5-bolt-e4b` | 58 | 57 | 57 | 58/62/58 | - | estimate |
| `kilo/kilo-auto/free` | 57 | 58 | 58 | 65/65/65 | - | estimate |
| `openrouter/recursive/flint-v1.1:free` | 51 | 59 | 51 | 75/75/75 | - | estimate |
| `nvidia/minimaxai/minimax-m3.1-flash` | 61 | 60 | 60 | 25/55/15 | 38.7 | measured |
| `kilo/openrouter/free` | 60 | 61 | 61 | 64/64/64 | - | estimate |
| `openrouter/liquid/lfm-3-1.7b:free` | 62 | 62 | 62 | 52/55/52 | - | estimate |
| `github-copilot/gpt-5.4-nano` | opt-in | opt-in | opt-in | 75/75/75 | - | estimate |
| `github-copilot/mai-code-2-flash` | opt-in | opt-in | opt-in | 75/75/75 | - | estimate |
| `github-copilot/gpt-5.3-codex` | opt-in | opt-in | opt-in | 75/75/75 | - | estimate |
| `google/gemini-3.5-flash-lite` | opt-in | opt-in | opt-in | 22/76/92 | 60.8 | measured |
| `google/gemini-3.8-flash` | opt-in | opt-in | opt-in | 75/75/75 | - | estimate |
| `google/gemma-4-26b-a4b-it` | blocked | blocked | blocked | 65/55/55 | 4.1 | estimate |
| `google/gemma-4-31b-it` | opt-in | opt-in | opt-in | 75/75/75 | - | estimate |
| `nvidia/moonshotai/kimi-k3.1-pro` | blocked | blocked | blocked | 65/40/53 | 25.6 | estimate |
| `inferx/Qwen3.6-35B-A3B-FP8` | blocked | blocked | blocked | 45/35/35 | - | estimate |

## Quick-Start: How to Register, Connect Keys in OpenCode & Auto-Sync

0. **Recommended Single-Command Batch Wizard (Opens Each Key Page, Syncs & Audits Skills)**:
   ```powershell
   Set-Location '<path-to-opencode-free-factory>'
   .\workflow\connect-free-providers.ps1 -StatusOnly
   .\workflow\connect-free-providers.ps1
   .\workflow\connect-free-providers.ps1 -AuditSkills
   ```
   *(The wizard skips providers already connected in OpenCode, opens each remaining key URL one by one, accepts direct masked paste or `c` + Enter from Clipboard, runs `sync-providers.ps1 -ProbeLive`, deploys live, and runs a skills/plugins audit automatically.)*

1. **Or manually register & copy an API key** from any recommended provider in Section 1 below (start with `nvidia`, `openrouter`, `kilo`, `modelscope`, `aihubmix`, `zai`, and `cohere`).
2. **Connect the key in OpenCode** using either option:
   - **Option A (Inside OpenCode TUI / Desktop)**: Run `/connect`, type the **Provider ID** (exact ID from the table below, e.g. `nvidia`), and paste the API key.
   - **Option B (From PowerShell CLI — resolves latest installed CLI dynamically)**:
     ```powershell
     Set-Location '<path-to-opencode-free-factory>'
     . .\workflow\common.ps1
     & (Resolve-OpenCodeCli) auth login
     ```
3. **Auto-sync `allowlist.json`, rebuild interleaved fallback chains & deploy live**:
   ```powershell
   Set-Location '<path-to-opencode-free-factory>'
   .\workflow\sync-providers.ps1 -ProbeLive
   .\workflow\deploy.ps1 -ReloadService
   ```

---

## 1. Top Recommended Zero-Card / Free-Tier Providers to Connect First

| # | Provider ID | Env Var(s) | Sign-Up / Portal | Direct API Key Page | Docs | HTTP Status (2026-12-05) | Click-Path, Models & Cost Notes |
|---|---|---|---|---|---|---|---|
| 1 | ``opencode`` | ``OPENCODE_API_KEY`` *(optional)* | [Portal](https://opencode.ai/console) | [Console](https://opencode.ai/console) | [Models](https://opencode.ai/docs/console/models/) | HTTP 200 Verified | Check the currently listed free IDs. No key required for built-in free models. |
| 2 | ``nvidia`` | ``NVIDIA_API_KEY`` | [Sign Up](https://build.nvidia.com/) | [Get API Key](https://build.nvidia.com/settings/api-keys) | [NIM Docs](https://docs.api.nvidia.com/nim/docs/introduction) | HTTP 200 Verified | **#1 External Priority (Zero-Card, ~40 RPM)**: Sign in -> click **Generate API Key** -> copy ``nvapi-...``. **31** ``$0/0`` models (**12** tool-call: ``moonshotai/kimi-k3.1-pro``, ``z-ai/glm-5.3-flash``, ``minimaxai/minimax-m3.1-flash``, ``nvidia/nemotron-3-ultra-550b-a55b``). |
| 3 | ``openrouter`` | ``OPENROUTER_API_KEY`` | [Sign Up](https://openrouter.ai/) | [Get API Key](https://openrouter.ai/settings/keys) | [Free Models](https://openrouter.ai/models?q=:free) | HTTP 200 Verified *(keys redirects to login)* | Zero-card free tier (50 req/day without $10 credit). Use only ``:free`` suffix models (``nvidia/nemotron-3.5-super-vl:free``, ``nvidia/nemotron-3-ultra-550b-a55b:free``). |
| 4 | ``kilo`` | ``KILO_API_KEY`` | [Sign Up](https://kilo.ai/) | [Dashboard](https://app.kilo.ai/) | [Home](https://kilo.ai/) | HTTP 200 Verified *(app redirects to login)* | Sign in at ``app.kilo.ai`` -> **Profile** (personal account) -> scroll to bottom to copy API Key. **19** ``$0/0`` models (**16** tool-call: ``kilo-auto/free``, ``recursive/flint-v1.1:free``, ``nvidia/nemotron-3-ultra-550b-a55b:free``). |
| 5 | ``modelscope`` *(Excluded)* | ``MODELSCOPE_API_KEY`` | [ModelScope CN](https://modelscope.cn/my/myaccesstoken) | [CN Token](https://modelscope.cn/my/myaccesstoken) | [API Docs](https://modelscope.cn/docs/model-service/API-Inference/intro) | **Excluded (China KYC)** | OpenCode uses ``api-inference.modelscope.cn/v1``, which requires **Mainland China Alibaba Cloud real-name KYC**. Removed from wizard & excluded in ``allowlist.json`` (overseas accounts cannot unlock API inference). |
| 6 | ``aihubmix`` | ``AIHUBMIX_API_KEY`` | [Sign Up](https://aihubmix.com/) | [Console](https://aihubmix.com/) | [Docs EN](https://docs.aihubmix.com/en) | HTTP 200 Verified | Log in -> **Console / Dashboard** -> **API Keys** -> **Create New Secret Key** (``sk-...``). **3** live-verified ``1M``-ctx ``$0/0`` ``coding-glm-*`` models (``coding-glm-5.3-free``, ``coding-glm-5.3-flash-free``, ``coding-glm-5.2-free``). |
| 7 | ``zai`` / ``zhipuai`` | ``ZHIPU_API_KEY`` | [Portal](https://z.ai/model-api) | [Global Keys](https://z.ai/manage-apikey/apikey-list) / [CN](https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys) | [Pricing](https://docs.z.ai/guides/overview/pricing) | HTTP 200 Verified | Free Flash tool-call models (**3** ``$0/0`` entries: ``glm-4.7-flash``, ``glm-4.6v-flash``, ``glm-4.5-flash``). Connect ``zai`` for global ``api.z.ai``. |
| 8 | ``cohere`` | ``COHERE_API_KEY`` | [Register](https://dashboard.cohere.com/welcome/register) | [Get API Key](https://dashboard.cohere.com/api-keys) | [Models](https://docs.cohere.com/docs/models) | HTTP 200 Verified *(keys redirects to login)* | Non-commercial Trial key (**capped at `1,000` requests/month**, no credit card, rate-capped evaluation). Demoted to **Tier 3 overflow backup** so default primary routing does not drain monthly quota. **5** ``$0/0`` models (**3** tool-call: ``command-a-plus-05-2026``, ``north-mini-code-1.0``). |
| 9 | ``groq`` | ``GROQ_API_KEY`` | [Console](https://console.groq.com/) | [Get API Key](https://console.groq.com/keys) | [Models](https://console.groq.com/docs/models) | HTTP 200 Verified | Free Developer tier (no card: **30 RPM / 1,000 RPD / 8,000 TPM / 200,000 TPD** on `gpt-oss`; **7,000 ITPM** on `qwen3.8-27b`). **Note**: First-turn OpenCode agent prompts (~11.4K–12K tokens) hit HTTP 413 `Request too large`. |
| 10 | ``cerebras`` *(Card Required)* | ``CEREBRAS_API_KEY`` | [Cloud](https://cloud.cerebras.ai/) | [Get API Key](https://cloud.cerebras.ai/) | [Models](https://inference-docs.cerebras.ai/models/overview) | HTTP 200 Verified | ``free_trial_credit`` (**Credit card required**: one-time **$5 promotional credit** expiring in 30 days, then pauses unless PAYG added; NOT a permanent free tier; skipped by default). |
| 11 | ``sambanova`` / ``mistral`` | ``SAMBANOVA_API_KEY`` / ``MISTRAL_API_KEY`` | [SambaNova](https://cloud.sambanova.ai/apis) / [Mistral](https://console.mistral.ai/api-keys) | [SambaNova Keys](https://cloud.sambanova.ai/apis) / [Mistral Keys](https://console.mistral.ai/api-keys) | [SambaNova](https://docs.sambanova.ai/cloud/docs/get-started/supported-models) | HTTP 200 Verified *(Mistral redirects to v2.auth.mistral.ai)* | ``sambanova``: Developer Tier requires credit card (**$5 credit for 3 months**, then capped PAYG). ``mistral``: Free Mode is **web-only** in 2026 (API returns **HTTP 402** without prepaid credits). Both remain gated behind `dev_free_tier_only`. |
| 12 | ``inferx`` / ``tokenharbor`` / ``orcarouter`` / ``unorouter`` | ``INFERX_API_KEY`` / ``TOKENHARBOR_API_KEY`` / ``ORCAROUTER_API_KEY`` / ``UNOROUTER_API_KEY`` | [InferX](https://model.inferx.net/catalog/endpoints) / [TokenHarbor](https://tokenharbor.ai/) / [Orca](https://www.orcarouter.ai/) / [Uno](https://unorouter.com/) | Same portal Dashboards -> API Keys | [TokenHarbor](https://tokenharbor.ai/docs) / [Orca](https://docs.orcarouter.ai/) | HTTP 200 Verified | **Extra Gateways (`-Group ExtraGateways`)**: ``tokenharbor`` & ``inferx`` support `$0/0` tool-call models (verify live latency; `inferx/Qwen3.6-35B-A3B-FP8` timed out in Stage 1). |
| 13 | ``amd-tokenlab`` / ``inferall`` / ``pendra`` | ``AMD_TOKENLAB_API_KEY`` / ``INFERALL_API_KEY`` / ``PENDRA_API_KEY`` | [AMD Token Lab](https://notebooks.amd.com/tokenlab) / [InferAll](https://inferall.ai/) / [Pendra](https://pendra.ai/) | Same portals -> API Keys | [InferAll Docs](https://inferall.ai/docs) / [Pendra Docs](https://pendra.ai/docs/integrations/opencode) | HTTP 200 Verified | ``amd-tokenlab``: zero-card Developer Program (**5 starting points over 30 days**, `tl-...`). ``inferall``: zero-card **25 trial calls -> 25/day without payment** open NIM cap (`HTTP 402` if exhausted). ``pendra``: **personal-use restricted** & per-account workers (`deepseek-v4-flash` failed live `3/3`). |
| 14 | ``qwen`` *(OAuth plugin — v1 SDK)* | OAuth *(no API key)* | [Qwen Chat](https://chat.qwen.ai/) | [Plugin Repo](https://github.com/foxswat/opencode-qwen-auth) | [README](https://github.com/foxswat/opencode-qwen-auth) | HTTP 200 Verified | **Compatibility Note**: ``opencode-qwen-auth`` v0.3.4 targets OpenCode v1 SDK (``@opencode-ai/plugin ^1.0.150``); wait for a V2 plugin release before adding to OpenCode v2.4.5 ``opencode.json``. |
| Gated | ``google`` / ``github-copilot`` | ``GEMINI_API_KEY`` / GitHub OAuth | [AI Studio](https://aistudio.google.com/apikey) / [Copilot](https://github.com/settings/copilot) | [AI Studio Keys](https://aistudio.google.com/apikey) / [Copilot](https://github.com/settings/copilot) | [Gemini Docs](https://aistudio.google.com/docs/models) | HTTP 200 Verified *(redirects to login)* | **Fail-closed by default**: ``google`` (`-Group GoogleOnly` in wizard) requires **GCP Billing DISABLED** + ``OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`` (free-tier data may be used by Google to improve products); ``github-copilot`` requires ``OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true`` + ``$0.00`` AI Credits budget. |

---

## 1B. Provider Policy & Free-Tier Classification Audit (2026-12-13)

> **Taxonomy**: `permanent_zero_billing` | `free_daily_quota` | `free_trial_credit` | `developer_free_tier` | `subscription_entitlement` | `prepaid_or_paid` | `personal_use_restricted`

| Provider ID | Official Classification | Repo `cost_class` | Card Required? | Current Verified Limits & Restrictions | Routing Eligibility |
|---|---|---|---|---|---|
| `opencode` | `free_daily_quota` | `zero_billing` | No | Built-in free models; dynamic limits and temporary offers. | Active default |
| `nvidia` | `developer_free_tier` | `zero_billing` | No | Developer Program prototyping tier; check current rate limits; non-commercial evaluation; triggers `429` under heavy concurrent agent loops. | Active (`allowlist.json`) |
| `tokenharbor` | `free_daily_quota` | `zero_billing` | No | Free gateway `:free` routes (`deepseek-v4.1-flash:free`, `deepseek-v4-flash:free`); enable Free models under Data & privacy after reviewing data use, shared weekly allowance. | Active (`allowlist.json`) |
| `openrouter` | `free_daily_quota` | `zero_billing` | No | Strict `:free` suffix only: **20 RPM / 50 RPD** without `$10` lifetime credit (`1,000 RPD` after `$10`); failed calls can count toward pool; resets `00:00 UTC`. | Active (`allowlist.json`) |
| `kilo` | `free_daily_quota` | `zero_billing` | No | Free gateway routes; `kilo/recursive/flint-v1.1:free` & `nemotron-3-ultra:free` timed out `3/3` in live Stage 1 screening. | Demoted by latency |
| `inferx` | `free_daily_quota` | `zero_billing` | No | Free gateway models; `inferx/Qwen3.6-35B-A3B-FP8` timed out `3/3` in live Stage 1 screening. | Reserve for tenant limits |
| `amd-tokenlab` | `free_trial_credit` / `developer_free_tier` | `zero_billing` | No | AMD AI Developer Program (`notebooks.amd.com/tokenlab`): **5 starting points over 30 days**, `tl-` key prefix. Not unlimited. | Active (`allowlist.json`, trial reserve) |
| `inferall` | `free_trial_credit` + `free_daily_quota` | `zero_billing` | No | **25 initial free trial calls** on open NIM models, then **25 chat requests/day without payment** resetting `00:00 UTC`; returns **HTTP 402** on trial/billing lock. | Active (`allowlist.json`, tight RPD) |
| `pendra` | `personal_use_restricted` | `zero_billing` *(unproven)* | No | Free plan is **personal-use restricted**; per-account worker models differ and `pendra/deepseek-v4-flash` failed `3/3` live probes. | **Excluded / Pending** (do not route commercial/unverified workloads) |
| `cohere` | `free_trial_credit` *(non-commercial Trial)* | `zero_billing` | No | **Non-commercial Trial key capped at `1,000` requests/month** (rate-limited evaluation); `north-mini-code-1.0` passed `3/3` Stage 1 cleanly (Stress Test #4 saw burst limits on multi-turn Executor). | **Tier 3 overflow backup** (not default primary; `allowlist.json`) |
| `zai` | `free_daily_quota` | `zero_billing` | No | Free Flash models (`glm-4.5-flash`) with rate caps. | Active (`allowlist.json`) |
| `google` | `free_daily_quota` | `google_free_tier_only` | **Project Billing MUST be disabled** | Per-project RPM/TPM/RPD free tier (resets Pacific midnight). Prompts/responses on Free Tier **may be used by Google to improve products**. Restricted in EEA/UK/CH without billing. | **Gated Opt-In** (`free-plus-google`, `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`) |
| `groq` | `developer_free_tier` | `dev_free_tier_only` | No | Org-wide free tier (`gpt-oss`: **30 RPM / 1K RPD / 8K TPM / 200K TPD**; `qwen3.8-27b`: **7K ITPM**). OpenCode agent system prompts (~11.4K–12K tokens) trigger **HTTP 413**. | **Gated** (`free-plus-dev-tiers`, unsuitable for >8K-token agentic prompts) |
| `sambanova` | `free_trial_credit` -> `prepaid_or_paid` | `dev_free_tier_only` | **Yes (for Developer Tier)** | Adding a card moves out of base limits with **$5 credit for 3 months**, then PAYG (capped daily tokens). **Not no-card unlimited free.** | **Gated Opt-In only** |
| `mistral` | `prepaid_or_paid` *(API)* | `dev_free_tier_only` | No key card, **API requires credits** | Free Mode is **web-only** (Le Chat / Studio) in 2026; API calls return **HTTP 402** without prepaid balance. | **Gated / Excluded for unpaid API** |
| `cerebras` | `free_trial_credit` | *Not admitted* | **Yes** | Requires verified payment method for **$5 one-time promo credit (30-day expiry)**, then pauses unless PAYG purchased. | **Not admitted** |
| `huggingface` | `prepaid_or_paid` | *Not admitted* | Credit/PRO required | Free accounts **no longer receive monthly free Inference Providers credits**; requires PAYG credits or PRO (`$2/mo`) subscription credits. | **Not admitted** |
| `github-copilot` | `subscription_entitlement` | `copilot_entitlement` | Subscription / budget | Requires Copilot subscription + `$0.00` AI Credits overage stop + explicit `OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true`. | **Gated Opt-In** |
| `github-models` | **RETIRED** | *Removed* | N/A | **Officially retired on July 30, 2026** (catalog, playground, and inference endpoints shut down). | **Never add (retired)** |
| `llm7` *(removed v2.9.7)* | `free_daily_quota` | *Excluded* | No | Removed by user request in `v2.9.7` and dropped from `connect-free-providers.ps1`. | **Excluded** |
| `aihubmix` *(excluded v2.9.6)* | `free_daily_quota` | *Excluded* | **Top-up required** | Unpaid accounts hit a hard 10-request lifetime wall (`console.aihubmix.com/topup`); excluded in `v2.9.6`. | **Excluded** |
| `requesty` *(excluded v2.9.7)* | `free_daily_quota` | *Excluded* | **Balance required** | Live beta returned `"Your organization's balance is too low"`; excluded in `v2.9.7`. | **Excluded** |
| `agnes` *(v2.7.1 admitted)* | `free_daily_quota` | `zero_billing` | No | Live-verified `2026-12-29` via `--standalone` (`agnes-3.0-flash` 3.8s, `agnes-2.5-flash` 22.4s, `cost=0`); **`trains_on_data: true`** (automatically excluded under `/private` and `OPENCODE_PRIVACY_MODE=true`). | Active (`allowlist.json`, non-private only) |

### `v2.6` Privacy Mode (`OPENCODE_PRIVACY_MODE=true`) & `trains_on_data`

Every entry in `workflow/allowlist.json` `provider_policies` carries `trains_on_data` (`true` | `false` | `"unknown"`). When `OPENCODE_PRIVACY_MODE=true`:
- **Allowed (`false`)**: `nvidia`, `groq`, `github-copilot` (strictly behind their existing billing/env gates).
- **Blocked (`true`)**: `google`, `openrouter`, `cohere`, `agnes`.
- **Blocked (`"unknown"`, fail-closed)**: all remaining providers (`opencode`, `tokenharbor`, `kilo`, `inferx`, `amd-tokenlab`, `inferall`, `zai`, `omniroute`, etc.).

---

## 2. All Providers with `$0/0` Cost Entries (74 Providers)

> **Category Legend**: `FREE/CLOUD` = cloud provider with `$0/0` entries (check provider plan limits); `PLAN/SUB` = bundled coding/token subscription plan showing `$0/0` per-token metering (do not use without an active plan); `LOCAL-BANNED` = localhost inference server (banned on this 4 GB VRAM machine); `GATED` = requires explicit operator confirmation env var.

| Provider ID | Category | Display Name | Total | `$0/0` | `$0/0` Tool-Call | Env Var(s) | Verified Docs / Portal Link | Sample Tool-Call Models |
|---|---|---|---:|---:|---:|---|---|---|
| `opencode` | `FREE/CLOUD` | OpenCode | 147 | 56 | 56 | `OPENCODE_API_KEY` | [Docs/Portal](https://opencode.ai/v2/docs/console/models/) | qwen4-max-free, fledge-alpha-free, glm-5-free, hy4-flash-free |
| `gitlab` | `FREE/CLOUD` | GitLab Duo | 28 | 28 | 28 | `GITLAB_TOKEN` | [Docs/Portal](https://docs.gitlab.com/user/duo_agent_platform/) | duo-chat-gpt-6-sol, duo-chat-gpt-5-6-luna, duo-chat-gpt-5-2, duo-chat-gpt-5-4-mini |
| `alibaba-token-plan` | `PLAN/SUB` | Alibaba Token Plan | 27 | 27 | 20 | `ALIBABA_TOKEN_PLAN_API_KEY` | [Docs/Portal](https://www.alibabacloud.com/help/en/model-studio/token-plan-overview) | kimi-k2.5, qwen3.7-plus, deepseek-v4.1-flash, glm-5.1 |
| `alibaba-token-plan-cn` | `PLAN/SUB` | Alibaba Token Plan (China) | 27 | 27 | 20 | `ALIBABA_TOKEN_PLAN_API_KEY` | [Docs/Portal](https://www.alibabacloud.com/help/zh/model-studio/token-plan-overview) | kimi-k2.5, qwen3.7-plus, deepseek-v4.1-flash, glm-5.1 |
| `scnet-token-plan` | `PLAN/SUB` | SCNet Token Plan | 19 | 19 | 19 | `SCNET_API_KEY` | [Docs/Portal](https://www.scnet.cn/ac/openapi/doc/2.0/moduleapi/plans/token-plan.html) | MiniMax-M3, Kimi-K2.7-Code, GLM-5.3-Flash, Kimi-K2.5 |
| `kilo` | `FREE/CLOUD` | Kilo Gateway | 462 | 19 | 16 | `KILO_API_KEY` | [Docs/Portal](https://kilo.ai) | stealth/glyph-cluster, kilo-auto/free, liquid/lfm-3-1.7b:free, recursive/flint-v1.1:free |
| `aihubmix` | `FREE/CLOUD` | AIHubMix | 147 | 15 | 15 | `AIHUBMIX_API_KEY` | [Docs/Portal](https://docs.aihubmix.com) | gemma-4-26b-a4b-it-free, qwen3.8-max-free, coding-glm-5.1-free, coding-glm-5.2-free |
| `volcengine-coding-plan` | `PLAN/SUB` | Volcengine Ark Coding Plan | 14 | 14 | 14 | `ARK_CODING_PLAN_API_KEY` | [Docs/Portal](https://www.volcengine.com/docs/82379/1928261) | doubao-seed-2.1-lite, deepseek-v4.1-flash, kimi-k3.1-pro, glm-5.4 |
| `nvidia` | `FREE/CLOUD` | Nvidia | 31 | 31 | 12 | `NVIDIA_API_KEY` | [Docs/Portal](https://docs.api.nvidia.com/nim/) | moonshotai/kimi-k3.1-pro, poolside/laguna-xs-2.1, minimaxai/minimax-m3.1-flash, z-ai/glm-5.3-flash |
| `openrouter` | `FREE/CLOUD` | OpenRouter | 372 | 14 | 12 | `OPENROUTER_API_KEY` | [Docs/Portal](https://openrouter.ai/models) | liquid/lfm-3-1.7b:free, google/gemma-4-31b-it:free, google/gemma-4-26b-a4b-it:free, recursive/flint-v1.1:free |
| `inferx` | `FREE/CLOUD` | InferX | 12 | 12 | 11 | `INFERX_API_KEY` | [Docs/Portal](https://model.inferx.net/catalog/endpoints) | Qwen3.6-35B-A3B-FP8, Qwen3.6-27B-FP8, Qwen3-Coder-Next-FP8-no-thinking, Agents-A1 |
| `amd` | `FREE/CLOUD` | AMD | 11 | 11 | 11 | `AMD_API_KEY` | [Docs/Portal](https://developer.amd.com.cn/radeon/tokenfactory) | MiMo-V2.6-Flash, Qwen3.8-27B, GLM-5.3-Flash, MiniCPM-V-4.7-1B |
| `minimax-cn-coding-plan` | `PLAN/SUB` | MiniMax Token Plan (minimax.cn) | 10 | 10 | 10 | `MINIMAX_API_KEY` | [Docs/Portal](https://platform.minimaxi.com/docs/token-plan/intro) | MiniMax-M3, MiniMax-M2.7, MiniMax-M2.7-highspeed, MiniMax-M2.1 |
| `minimax-coding-plan` | `PLAN/SUB` | MiniMax Token Plan (minimax.io) | 10 | 10 | 10 | `MINIMAX_API_KEY` | [Docs/Portal](https://platform.minimax.io/docs/token-plan/intro) | MiniMax-M3, MiniMax-M2.7, MiniMax-M2.7-highspeed, MiniMax-M2.1 |
| `opencode-go` | `FREE/CLOUD` | OpenCode Go | 47 | 10 | 10 | `OPENCODE_API_KEY` | [Docs/Portal](https://opencode.ai/v2/docs/console/go/) | beam-free, longcat-2.5-free, beam-contributor, minimax-m3.1-flash-free |
| `umans-ai-coding-plan` | `PLAN/SUB` | Umans AI Coding Plan | 10 | 10 | 10 | `UMANS_AI_CODING_PLAN_API_KEY` | [Docs/Portal](https://app.umans.ai/offers/code/docs) | umans-glm-5.3, umans-kimi-k3.1-pro, umans-deepseek-v4-flash-0731, umans-coder |
| `qvac` | `FREE/CLOUD` | QVAC | 8 | 8 | 8 | `QVAC_API_KEY` | [Docs/Portal](https://www.npmjs.com/package/@qvac/ai-sdk-provider) *(403 Browser-Only)* | qwen3.5-9b, qwen3.6-27b, gemma4-31b, qwen3.5-4b |
| `zai-coding-plan` | `PLAN/SUB` | Z.AI Coding Plan | 8 | 8 | 8 | `ZHIPU_API_KEY` | [Docs/Portal](https://docs.z.ai/devpack/overview) | glm-5-turbo, glm-5.4, glm-5.2-highspeed, glm-5.3-flash |
| `amd-tokenlab` | `FREE/CLOUD` | AMD Token Lab | 7 | 7 | 7 | `AMD_TOKENLAB_API_KEY` | [Docs/Portal](https://notebooks.amd.com/tokenlab) | Qwen3.8-27B, MiniCPM-V-4.7-1B, MiniCPM5-2B, DeepSeek-V4-Flash |
| `modelscope` | `FREE/CLOUD` | ModelScope | 7 | 7 | 7 | `MODELSCOPE_API_KEY` | [Docs/Portal](https://modelscope.cn/docs/model-service/API-Inference/intro) | ZhipuAI/GLM-4.6, ZhipuAI/GLM-4.5, Qwen/Qwen3-Coder-30B-A3B-Instruct, Qwen/Qwen3-30B-A3B-Instruct-2507 |
| `alibaba-coding-plan` | `PLAN/SUB` | Alibaba Coding Plan | 6 | 6 | 6 | `ALIBABA_CODING_PLAN_API_KEY` | [Docs/Portal](https://www.alibabacloud.com/help/en/model-studio/coding-plan) | kimi-k2.5, qwen3.7-plus, qwen3.5-plus, glm-5 |
| `alibaba-coding-plan-cn` | `PLAN/SUB` | Alibaba Coding Plan (China) | 6 | 6 | 6 | `ALIBABA_CODING_PLAN_API_KEY` | [Docs/Portal](https://help.aliyun.com/zh/model-studio/coding-plan) | kimi-k2.5, qwen3.7-plus, qwen3.5-plus, glm-5 |
| `kimi-code-plan-cn` | `PLAN/SUB` | Kimi For Coding (kimi.com) | 6 | 6 | 6 | `KIMI_API_KEY` | [Docs/Portal](https://www.kimi.com/code/docs/en/kimi-code/models.html) | k3-256k, kimi-for-coding-highspeed, k3.1-pro, kimi-for-coding |
| `kimi-code-plan-global` | `PLAN/SUB` | Kimi For Coding (kimi.ai) | 6 | 6 | 6 | `KIMI_API_KEY` | [Docs/Portal](https://www.kimi.com/code/docs/en/kimi-code/models.html) | k3-256k, kimi-for-coding-highspeed, k3.1-pro, kimi-for-coding |
| `pendra` | `FREE/CLOUD` | Pendra | 6 | 6 | 6 | `PENDRA_API_KEY` | [Docs/Portal](https://pendra.ai/docs/integrations/opencode) | gpt-oss:120b, qwen3-coder:30b, llama3.3:70b, qwen3.6:27b |
| `sensenova` | `FREE/CLOUD` | SenseNova (China) | 6 | 6 | 6 | `SENSENOVA_API_KEY` | [Docs/Portal](https://platform.sensenova.cn/docs) | deepseek-v4-pro, kimi-k3, glm-5.2, sensenova-6.8-flash-lite |
| `orcarouter` | `FREE/CLOUD` | OrcaRouter | 138 | 5 | 5 | `ORCAROUTER_API_KEY` | [Docs/Portal](https://docs.orcarouter.ai) | orcarouter/auto, orcarouter/free, tencent/hy3-free, z-ai/glm-5.3-flash-free |
| `unorouter` | `FREE/CLOUD` | UnoRouter | 14 | 5 | 5 | `UNOROUTER_API_KEY` | [Docs/Portal](https://unorouter.com/models) *(403 Browser-Only)* | gemma-4-31b-it:free, glm-4.5-flash:free, nemotron-3-ultra-550b-a55b:free, step-3.7-flash:free |
| `vercel` | `FREE/CLOUD` | Vercel AI Gateway | 423 | 5 | 5 | `AI_GATEWAY_API_KEY` | [Docs/Portal](https://github.com/vercel/ai/tree/5eb85cc45a259553501f535b8ac79a77d0e79223/packages/gateway) | stealth/glyph-cluster, recursive/flint-v1.1, scaledown/toolcall, nvidia/nemotron-3.5-lightning-free |
| `inferall` | `FREE/CLOUD` | InferAll | 4 | 4 | 4 | `INFERALL_API_KEY` | [Docs/Portal](https://inferall.ai/docs) | z-ai/glm-5.3-flash, nvidia/nemotron-3.5-super-vl-120b-a12b, nvidia/nemotron-3-ultra-550b-a55b, nvidia/nemotron-3.5-lightning-30b-a3b |
| `requesty` | `FREE/CLOUD` | Requesty | 208 | 4 | 4 | `REQUESTY_API_KEY` | [Docs/Portal](https://requesty.ai/solution/llm-routing/models) | nemotron-3-nano-omni-30b-a3b-reasoning, nemotron-3-ultra-550b-a55b, gemma-4-31b-it, nemotron-3.5-lightning-30b-a3b |
| `tokenharbor` | `FREE/CLOUD` | Token Harbor | 91 | 4 | 4 | `TOKENHARBOR_API_KEY` | [Docs/Portal](https://tokenharbor.ai/docs) | deepseek-v4.1-flash:free, mimo-v2.5:free, deepseek-v4-flash:free, mimo-v2.6-flash:free |
| `atomic-chat` | `LOCAL-BANNED` | Atomic Chat | 5 | 5 | 3 | `ATOMIC_CHAT_API_KEY` | [Docs/Portal](https://atomic.chat) | Qwen3_5-9B-Q4_K_M, Meta-Llama-3_1-8B-Instruct-GGUF, Qwen3_5-9B-MLX-4bit |
| `cohere` | `FREE/CLOUD` | Cohere | 19 | 5 | 3 | `COHERE_API_KEY` | [Docs/Portal](https://docs.cohere.com/docs/models) | command-a-plus-05-2026, north-mini-code-1-0, north-mini-code-1.0 |
| `siliconflow-cn` | `FREE/CLOUD` | SiliconFlow (China) | 39 | 5 | 3 | `SILICONFLOW_CN_API_KEY` | [Docs/Portal](https://cloud.siliconflow.com/models) | Qwen/Qwen2.5-7B-Instruct, Qwen/Qwen3-8B, Qwen/Qwen3.5-4B |
| `agnes` | `FREE/CLOUD` | Agnes AI | 4 | 3 | 3 | `AGNES_API_KEY` | [Docs/Portal](https://agnes-ai.com/en/docs/overview) | agnes-2.0-flash, agnes-2.5-flash, agnes-3.0-flash |
| `empiriolabs` | `FREE/CLOUD` | EmpirioLabs AI | 68 | 3 | 3 | `EMPIRIOLABS_API_KEY` | [Docs/Portal](https://docs.empiriolabs.ai) | glm-4-6v-flash, glm-4-5-flash, glm-4-7-flash |
| `kenari` | `FREE/CLOUD` | Kenari | 83 | 3 | 3 | `KENARI_API_KEY` | [Docs/Portal](https://kenari.id/docs) | glm-4-6v-flash:free, glm-4-7-flash:free, nemotron-3-ultra-550b-a55b:free |
| `lmstudio` | `LOCAL-BANNED` | LMStudio | 3 | 3 | 3 | `LMSTUDIO_API_KEY` | [Docs/Portal](https://lmstudio.ai/models) | qwen/qwen3-coder-30b, qwen/qwen3-30b-a3b-2507, openai/gpt-oss-20b |
| `poe` | `FREE/CLOUD` | Poe | 139 | 3 | 3 | `POE_API_KEY` | [Docs/Portal](https://creator.poe.com/docs/external-applications/openai-compatible-api) | fireworks-ai/kimi-k2.5-fw, google/gemma-4-31b, openai/gpt-5.3-codex-spark |
| `poolside` | `FREE/CLOUD` | Poolside | 3 | 3 | 3 | `POOLSIDE_API_KEY` | [Docs/Portal](https://platform.poolside.ai) | poolside/laguna-m.1, poolside/laguna-xs-2.1, poolside/laguna-s-2.1 |
| `zai` | `FREE/CLOUD` | Z.AI | 21 | 3 | 3 | `ZHIPU_API_KEY` | [Docs/Portal](https://docs.z.ai/guides/overview/pricing) | glm-4.6v-flash, glm-4.7-flash, glm-4.5-flash |
| `zhipuai` | `FREE/CLOUD` | Zhipu AI | 19 | 3 | 3 | `ZHIPU_API_KEY` | [Docs/Portal](https://docs.bigmodel.cn/cn/guide/start/pricing) | glm-4.6v-flash, glm-4.7-flash, glm-4.5-flash |
| `zhipuai-coding-plan` | `PLAN/SUB` | Zhipu AI Coding Plan | 3 | 3 | 3 | `ZHIPU_API_KEY` | [Docs/Portal](https://docs.bigmodel.cn/cn/coding-plan/overview) | glm-5.4, glm-5.3-flash, glm-5.3 |
| `llmgateway` | `FREE/CLOUD` | DevPass (LLM Gateway) | 216 | 4 | 2 | `LLMGATEWAY_API_KEY` | [Docs/Portal](https://llmgateway.io/docs) | auto, custom |
| `bothub` | `FREE/CLOUD` | Bothub | 8 | 2 | 2 | `BOTHUB_API_KEY` | [Docs/Portal](https://bothub.ru/models) | gemma-4-31b-it:free, nemotron-3-ultra-550b-a55b:free |
| `edenai` | `FREE/CLOUD` | Eden AI | 263 | 2 | 2 | `EDENAI_API_KEY` | [Docs/Portal](https://docs.edenai.co) | command-a-vision-07-2025, command-a-translate-08-2025 |
| `google` | `GATED` | Google | 36 | 2 | 2 | `GOOGLE_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, GEMINI_API_KEY` | [Docs/Portal](https://ai.google.dev/gemini-api/docs/models) | gemma-4-26b-a4b-it, gemma-4-31b-it |
| `hetzner` | `FREE/CLOUD` | Hetzner | 5 | 2 | 2 | `HETZNER_API_KEY` | [Docs/Portal](https://experiments.hetzner.com/docs/inference) | Qwen3.8-27B, Qwen/Qwen3.6-35B-A3B-FP8 |
| `nan` | `FREE/CLOUD` | NaN | 11 | 2 | 2 | `NAN_API_KEY` | [Docs/Portal](https://nan.builders/docs/models) | qwen3.6, gemma4 |
| `nova` | `FREE/CLOUD` | Nova | 2 | 2 | 2 | `NOVA_API_KEY` | [Docs/Portal](https://nova.amazon.com/dev/documentation) | nova-2-pro-v1, nova-2-lite-v1 |
| `xiaomi-token-plan-ams` | `PLAN/SUB` | Xiaomi Token Plan (Europe) | 2 | 2 | 2 | `XIAOMI_API_KEY` | [Docs/Portal](https://platform.xiaomimimo.com/#/docs) | mimo-v2.6-pro, mimo-v2.6-flash |
| `xiaomi-token-plan-cn` | `PLAN/SUB` | Xiaomi Token Plan (China) | 2 | 2 | 2 | `XIAOMI_API_KEY` | [Docs/Portal](https://platform.xiaomimimo.com/#/docs) | mimo-v2.6-pro, mimo-v2.6-flash |
| `xiaomi-token-plan-sgp` | `PLAN/SUB` | Xiaomi Token Plan (Singapore) | 2 | 2 | 2 | `XIAOMI_API_KEY` | [Docs/Portal](https://platform.xiaomimimo.com/#/docs) | mimo-v2.6-pro, mimo-v2.6-flash |
| `zenmux` | `FREE/CLOUD` | ZenMux | 99 | 2 | 2 | `ZENMUX_API_KEY` | [Docs/Portal](https://docs.zenmux.ai) | z-ai/glm-4.6v-flash-free, z-ai/glm-4.7-flash-free |
| `nano-gpt` | `FREE/CLOUD` | NanoGPT | 613 | 4 | 1 | `NANO_GPT_API_KEY` | [Docs/Portal](https://docs.nano-gpt.com) | auto-model |
| `regolo-ai` | `FREE/CLOUD` | Regolo AI | 15 | 3 | 1 | `REGOLO_API_KEY` | [Docs/Portal](https://docs.regolo.ai/) | brick-v1-beta |
| `cheapllm` | `FREE/CLOUD` | cheapllm.shop | 1 | 1 | 1 | `CHEAPLLM_API_KEY` | [Docs/Portal](https://cheapllm.shop/docs) | deepseek-v4.1-flash-1017 |
| `commandcode` | `FREE/CLOUD` | CommandCode | 90 | 1 | 1 | `CMD_API_KEY` | [Docs/Portal](https://commandcode.ai/docs/provider) | stealth/glyph-cluster:free |
| `kuae-cloud-coding-plan` | `PLAN/SUB` | KUAE Cloud Coding Plan | 1 | 1 | 1 | `KUAE_API_KEY` | [Docs/Portal](https://docs.mthreads.com/kuaecloud/kuaecloud-doc-online/coding_plan/) | GLM-4.7 |
| `lynkr` | `LOCAL-BANNED` | Lynkr | 1 | 1 | 1 | `LYNKR_API_KEY` | [Docs/Portal](https://github.com/Fast-Editor/Lynkr) | lynkr-auto |
| `meganova` | `FREE/CLOUD` | Meganova | 18 | 1 | 1 | `MEGANOVA_API_KEY` | [Docs/Portal](https://docs.meganova.ai) | mistralai/Mistral-Small-3.2-24B-Instruct-2506 |
| `merge-gateway` | `FREE/CLOUD` | Merge Gateway | 216 | 1 | 1 | `MERGE_GATEWAY_API_KEY` | [Docs/Portal](https://docs.merge.dev/merge-gateway) | nvidia/nemotron-3.5-lightning-30b-a3b |
| `obscurify` | `FREE/CLOUD` | Obscurify.ai | 15 | 1 | 1 | `OBSCURIFY_API_KEY` | [Docs/Portal](https://obscurify.ai/api-docs) | deepseek/deepseek-v4-flash |
| `qiniu-ai` | `FREE/CLOUD` | Qiniu | 45 | 1 | 1 | `QINIU_API_KEY` | [Docs/Portal](https://developer.qiniu.com/aitokenapi) | meituan/longcat-flash-lite |
| `reflection` | `FREE/CLOUD` | Reflection | 1 | 1 | 1 | `REFLECTION_API_KEY` | [Docs/Portal](https://developers.reflection.ai/models) | Beam-1.0-501B-A23B |
| `tencent-coding-plan` | `PLAN/SUB` | Tencent Coding Plan (China) | 1 | 1 | 1 | `TENCENT_CODING_PLAN_API_KEY` | [Docs/Portal](https://cloud.tencent.com/document/product/1772/128947) | tc-code-latest |
| `tokenrouter` | `FREE/CLOUD` | TokenRouter | 1 | 1 | 1 | `TOKENROUTER_API_KEY` | [Docs/Portal](https://www.tokenrouter.com/docs/tokenrouter-feature-guide/) | z-ai/glm-5.3-free |
| `zeldoc` | `FREE/CLOUD` | Zeldoc | 1 | 1 | 1 | `ZELDOC_API_KEY` | [Docs/Portal](https://docs.zeldoc.ai) | zdev |
| `llmgateway-providers` | `FREE/CLOUD` | LLM Gateway | 513 | 4 | 0 | `LLMGATEWAY_API_KEY` | [Docs/Portal](https://llmgateway.io/docs) |  |
| `ovhcloud` | `FREE/CLOUD` | OVHcloud AI Endpoints | 19 | 3 | 0 | `OVHCLOUD_API_KEY` | [Docs/Portal](https://www.ovhcloud.com/en/public-cloud/ai-endpoints/catalog//) |  |
| `cortecs` | `FREE/CLOUD` | Cortecs | 111 | 2 | 0 | `CORTECS_API_KEY` | [Docs/Portal](https://api.cortecs.ai/v1/models) |  |
| `groq` | `FREE/CLOUD` | Groq | 13 | 1 | 0 | `GROQ_API_KEY` | [Docs/Portal](https://console.groq.com/docs/models) |  |
| `infomaniak` | `FREE/CLOUD` | Infomaniak | 10 | 1 | 0 | `INFOMANIAK_API_KEY, INFOMANIAK_PRODUCT_ID` | [Docs/Portal](https://www.infomaniak.com/en/hosting/ai-services/open-source-models) |  |

---

## 3. All Remaining Paid / BYOK / Enterprise Providers (253 Providers)

| Provider ID | Display Name | Total Models | Env Var(s) | Official Docs |
|---|---|---:|---|---|
| `302ai` | 302.AI | 127 | `302AI_API_KEY` | [Docs](https://doc.302.ai) |
| `abacus` | Abacus | 50 | `ABACUS_API_KEY` | [Docs](https://abacus.ai/help/api) |
| `abliteratedllm` | AbliteratedLLM | 16 | `ABLITERATEDLLM_API_KEY` | [Docs](https://abliteratedllm.dev/docs/models) |
| `abliteration-ai` | abliteration.ai | 4 | `ABLIT_KEY` | [Docs](https://docs.abliteration.ai/models) |
| `above` | above.dev | 10 | `ABOVE_API_KEY` | [Docs](https://above.dev/docs) |
| `adaption` | Adaption | 7 | `ADAPTION_API_KEY` | [Docs](https://docs.adaptionlabs.ai) |
| `adzuki` | Adzuki AI | 12 | `ADZUKI_API_KEY` | [Docs](https://adzukiai.com/docs) |
| `agentrouter` | AgentRouter | 5 | `AGENTROUTER_API_KEY` | [Docs](https://agentrouter.org/docs/opencode.html) |
| `aiand` | ai& | 12 | `AIAND_API_KEY` | [Docs](https://docs.aiand.com/) |
| `aigrow` | AIGROW | 9 | `AIGROW_API_KEY` | [Docs](https://aigrow.gg/ai-api/guide) |
| `aimlapi` | AI/ML API | 154 | `AIMLAPI_API_KEY` | [Docs](https://docs.aimlapi.com) |
| `ainetcafe` | ainetcafe | 1 | `AINETCAFE_API_KEY` | [Docs](https://ainetcafe.com/k3/guides/) |
| `aipg` | AI Power Grid | 2 | `AIPG_API_KEY` | [Docs](https://aipowergrid.io/docs/integrations) |
| `ai-router` | AI-ROUTER | 5 | `AI_ROUTER_API_KEY` | [Docs](https://ai-router.dev/openai-compatible-api-gateway/) |
| `aistupidlevel` | AI Stupid Level | 10 | `AISTUPIDLEVEL_API_KEY` | [Docs](https://aistupidlevel.info/router/docs) |
| `aixy` | Aixy | 13 | `AIXY_API_KEY` | [Docs](https://docs.aixy-gateway.com/integrations/overview) |
| `aki-io` | AKI.IO | 8 | `AKI_IO_API_KEY` | [Docs](https://aki.io/docs/) |
| `alibaba` | Alibaba | 48 | `DASHSCOPE_API_KEY` | [Docs](https://www.alibabacloud.com/help/en/model-studio/models) |
| `alibaba-cn` | Alibaba (China) | 60 | `DASHSCOPE_API_KEY` | [Docs](https://www.alibabacloud.com/help/en/model-studio/models) |
| `amazon-bedrock` | Amazon Bedrock | 213 | `AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION, AWS_BEARER_TOKEN_BEDROCK` | [Docs](https://docs.aws.amazon.com/bedrock/latest/userguide/models-supported.html) |
| `ambient` | Ambient | 9 | `AMBIENT_API_KEY` | [Docs](https://ambient.xyz) |
| `anonrouter` | AnonRouter | 3 | `ANONROUTER_API_KEY` | [Docs](https://docs.anonrouter.ai/models) |
| `anthropic` | Anthropic | 16 | `ANTHROPIC_API_KEY` | [Docs](https://docs.anthropic.com/en/docs/about-claude/models) |
| `anyapi` | AnyAPI | 30 | `ANYAPI_API_KEY` | [Docs](https://docs.anyapi.ai) |
| `apiko` | APIKO | 3 | `APIKO_API_KEY` | [Docs](https://apiko.app/docs/introduction) |
| `arcee` | Arcee | 11 | `ARCEE_API_KEY` | [Docs](https://docs.arcee.ai) |
| `augure` | Augure | 6 | `AUGURE_API_KEY` | [Docs](https://augureai.ca/docs/api) |
| `auriko` | Auriko | 15 | `AURIKO_API_KEY` | [Docs](https://docs.auriko.ai) |
| `autarcho` | Autarcho | 1 | `AUTARCHO_API_KEY` | [Docs](https://autarcho.com/use/) |
| `azure` | Azure | 101 | `AZURE_RESOURCE_NAME, AZURE_API_KEY` | [Docs](https://learn.microsoft.com/en-us/azure/ai-services/openai/concepts/models) |
| `azure-cognitive-services` | Azure Cognitive Services | 101 | `AZURE_COGNITIVE_SERVICES_RESOURCE_NAME, AZURE_COGNITIVE_SERVICES_API_KEY` | [Docs](https://learn.microsoft.com/en-us/azure/ai-services/openai/concepts/models) |
| `bailing` | Bailing | 5 | `BAILING_API_TOKEN` | [Docs](https://developer.ant-ling.com/zh-CN/docs) |
| `baseten` | Baseten | 19 | `BASETEN_API_KEY` | [Docs](https://docs.baseten.co/inference/model-apis/overview) |
| `bee` | Bee by HEOSSI | 6 | `BEE_API_KEY` | [Docs](https://bee.heossi.com/docs/sdks) |
| `berget` | Berget.AI | 4 | `BERGET_API_KEY` | [Docs](https://api.berget.ai) |
| `blueclaw` | Blue Claw | 1 | `BLUECLAW_API_KEY` | [Docs](https://blueclaw.network) |
| `boundless` | Boundless | 20 | `BOUNDLESS_API_KEY` | [Docs](https://inference.boundless.network/models) |
| `bumo` | Bumo Router | 20 | `BUMO_API_KEY` | [Docs](https://bumo.ai/docs/api) |
| `byteplus` | BytePlus ModelArk | 14 | `BYTEPLUS_API_KEY` | [Docs](https://docs.byteplus.com/en/docs/ModelArk/1529329) |
| `cedarllm` | CedarLLM | 1 | `CEDARLLM_API_KEY` | [Docs](https://cedarllm.com/docs) |
| `cerebras` | Cerebras | 2 | `CEREBRAS_API_KEY` | [Docs](https://inference-docs.cerebras.ai/models/overview) |
| `cheapaimodel` | cheapaimodel | 5 | `CHEAPAIMODEL_API_KEY` | [Docs](https://cheapaimodel.ai/docs) |
| `cheapest-token` | CheapestToken | 19 | `CHEAPEST_TOKEN_API_KEY` | [Docs](https://cheapest-token.com/docs/opencode) |
| `chutes` | Chutes | 27 | `CHUTES_API_KEY` | [Docs](https://llm.chutes.ai/v1/models) |
| `claudinio` | Claudinio | 3 | `CLAUDINIO_API_KEY` | [Docs](https://claudin.io) |
| `cline-pass` | ClinePass | 19 | `CLINE_API_KEY` | [Docs](https://docs.cline.bot/getting-started/clinepass) |
| `cloudcode` | CloudCode.ONE | 5 | `CLOUDCODE_API_KEY` | [Docs](https://cloudcode.one) |
| `cloudferro-sherlock` | CloudFerro Sherlock | 5 | `CLOUDFERRO_SHERLOCK_API_KEY` | [Docs](https://docs.cloudferro.com/en/latest/sherlock/sherlock.html) |
| `cloudflare-ai-gateway` | Cloudflare AI Gateway | 86 | `CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_GATEWAY_ID` | [Docs](https://developers.cloudflare.com/ai-gateway/) |
| `cloudflare-workers-ai` | Cloudflare Workers AI | 18 | `CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_KEY` | [Docs](https://developers.cloudflare.com/workers-ai/models/) |
| `concentrate` | Concentrate | 160 | `CONCENTRATE_API_KEY` | [Docs](https://concentrate.ai/docs) |
| `confidential-ai` | Confidential AI | 1 | `CONFIDENTIAL_API_KEY` | [Docs](https://confidential.ai/docs/inference-api/get-started) |
| `coralbricks` | CoralBricks | 1 | `CORAL_API_KEY` | [Docs](https://www.coralbricks.ai/docs) |
| `crossmodel` | CrossModel | 76 | `CROSSMODEL_API_KEY` | [Docs](https://www.crossmodel.ai/docs) |
| `crusoe` | Crusoe | 14 | `CRUSOE_API_KEY` | [Docs](https://docs.crusoe.ai/serverless-inference/overview/index.html) |
| `daoxe` | DaoXE | 9 | `DAOXE_API_KEY` | [Docs](https://daoxe.com/pricing) |
| `databricks` | Databricks | 62 | `DATABRICKS_HOST, DATABRICKS_TOKEN` | [Docs](https://docs.databricks.com/aws/en/machine-learning/foundation-models/) |
| `deepinfra` | Deep Infra | 80 | `DEEPINFRA_API_KEY` | [Docs](https://deepinfra.com/models) |
| `deepseek` | DeepSeek | 4 | `DEEPSEEK_API_KEY` | [Docs](https://api-docs.deepseek.com/quick_start/pricing) |
| `digitalocean` | DigitalOcean | 87 | `DIGITALOCEAN_ACCESS_TOKEN` | [Docs](https://docs.digitalocean.com/products/gradient-ai-platform/details/models/) |
| `dinference` | DInference | 3 | `DINFERENCE_API_KEY` | [Docs](https://dinference.com) |
| `dothoosh` | DotHoosh | 16 | `DOTHOOSH_API_KEY` | [Docs](https://gateway.dothoosh.com/docs) |
| `doubleword` | Doubleword | 18 | `DOUBLEWORD_API_KEY` | [Docs](https://docs.doubleword.ai/inference-api/models) |
| `drun` | D.Run (China) | 3 | `DRUN_API_KEY` | [Docs](https://www.d.run) |
| `ebcloud` | EBCloud | 4 | `EBCLOUD_API_KEY` | [Docs](https://docs.ebtech.com/ai/model-api.html) |
| `echo` | Echo | 1 | `ECHO_API_KEY` | [Docs](https://app.tracerml.ai/docs) |
| `engy` | engy | 11 | `ENGY_API_KEY` | [Docs](https://engy.ai/pricing) |
| `entrim` | Entrim | 4 | `ENTRIM_API_KEY` | [Docs](https://docs.entrim.ai/model-api/) |
| `evroc` | evroc | 16 | `EVROC_API_KEY` | [Docs](https://docs.evroc.com/products/think/think.html) |
| `ezkielyna` | Ezkielyna | 5 | `EZKIELYNA_API_KEY` | [Docs](https://ezkielyna.store/models) |
| `fastrouter` | FastRouter | 51 | `FASTROUTER_API_KEY` | [Docs](https://fastrouter.ai/models) |
| `fiftyx` | 50X | 1 | `FIFTYX_API_KEY` | [Docs](https://ai.50x.energy/docs) |
| `fireworks-ai` | Fireworks AI | 44 | `FIREWORKS_API_KEY` | [Docs](https://fireworks.ai/docs/) |
| `fortytwo` | Fortytwo | 2 | `FORTYTWO_API_KEY` | [Docs](https://docs.fortytwo.network/docs/models) |
| `freemodel` | FreeModel | 5 | `FREEMODEL_API_KEY` | [Docs](https://freemodel.dev) |
| `frequency` | Frequency | 1 | `FREQUENCY_API_KEY` | [Docs](https://docs.miraiminds.co/v2/llm) |
| `friendli` | Friendli | 5 | `FRIENDLI_TOKEN` | [Docs](https://friendli.ai/docs/guides/serverless_endpoints/introduction) |
| `frogbot` | FrogBot | 46 | `FROGBOT_API_KEY` | [Docs](https://docs.frogbot.ai) |
| `gisoo` | Gisoo | 16 | `GISOO_API_KEY` | [Docs](https://gisoo.pro/docs/models) |
| `github-copilot` | GitHub Copilot | 33 | `COPILOT_GITHUB_TOKEN` | [Docs](https://docs.github.com/en/copilot) |
| `gmicloud` | GMI Cloud | 17 | `GMICLOUD_API_KEY` | [Docs](https://docs.gmicloud.ai/inference-engine/api-reference/llm-api-reference) |
| `google-vertex` | Vertex | 53 | `GOOGLE_VERTEX_PROJECT, GOOGLE_VERTEX_LOCATION, GOOGLE_APPLICATION_CREDENTIALS` | [Docs](https://cloud.google.com/vertex-ai/generative-ai/docs/models) |
| `google-vertex-anthropic` | Vertex (Anthropic) | 17 | `GOOGLE_VERTEX_PROJECT, GOOGLE_VERTEX_LOCATION, GOOGLE_APPLICATION_CREDENTIALS` | [Docs](https://cloud.google.com/vertex-ai/generative-ai/docs/partner-models/claude) |
| `graphn` | GraphN | 7 | `GRAPHN_API_KEY` | [Docs](https://graphn.ai/docs/getting-started) |
| `greenpt` | GreenPT | 41 | `GREENPT_API_KEY` | [Docs](https://docs.greenpt.ai) |
| `helicone` | Helicone | 89 | `HELICONE_API_KEY` | [Docs](https://helicone.ai/models) |
| `hopper` | Hopper | 2 | `HOPPER_API_KEY` | [Docs](https://withhopper.com/agents/deepseek-v4.1-flash-1017) |
| `hostinger-router` | Hostinger Router | 7 | `HOSTINGER_ROUTER_API_KEY` | [Docs](https://www.hostinger.com/ai-router) |
| `hpc-ai` | HPC-AI | 6 | `HPC_AI_API_KEY` | [Docs](https://www.hpc-ai.com/doc/docs/quickstart/) |
| `huawei-maas` | Huawei Cloud MAAS | 8 | `MAAS_API_KEY` | [Docs](https://support.huaweicloud.com/model-call-maas/model-call-021.html) |
| `hubris` | Hubris | 16 | `HUBRIS_API_KEY` | [Docs](https://hubris.pro/models) |
| `huggingface` | Hugging Face | 106 | `HF_TOKEN` | [Docs](https://huggingface.co/docs/inference-providers) |
| `humain` | HUMAIN | 2 | `HUMAIN_API_KEY` | [Docs](https://platform.node.humain.com) |
| `hyper` | Charm Hyper | 20 | `HYPER_API_KEY` | [Docs](https://hyper.charm.land) |
| `impossibl` | Impossibl | 67 | `IMPOSSIBL_API_KEY` | [Docs](https://impossibl.com/docs/models) |
| `inception` | Inception | 4 | `INCEPTION_API_KEY` | [Docs](https://docs.inceptionlabs.ai/get-started/models) |
| `inceptron` | Inceptron | 6 | `INCEPTRON_API_KEY` | [Docs](https://docs.inceptron.io) |
| `inco` | Inco | 3 | `INCO_API_KEY` | [Docs](https://platform.inco.ai/docs) |
| `infer` | Infer by Flow7 | 10 | `INFER_API_KEY` | [Docs](https://infer.flow7.org/opencode) |
| `inference` | Inference | 3 | `INFERENCE_API_KEY` | [Docs](https://inference.net/models/) |
| `inferenceapis` | Inference APIs | 11 | `INFERENCEAPIS_API_KEY` | [Docs](https://inferenceapis.com/models) |
| `inference-coop` | Inference Cooperative | 8 | `INFERENCE_COOP_API_KEY` | [Docs](https://inference.coop) |
| `inferris` | Inferris | 4 | `INFERRIS_API_KEY` | [Docs](https://inferris.ai/developers.md) |
| `infersia` | Infersia | 6 | `INFERSIA_API_KEY` | [Docs](https://infersia.com/models) |
| `io-net` | IO.NET | 11 | `IOINTELLIGENCE_API_KEY` | [Docs](https://io.net/docs/guides/intelligence/io-intelligence) |
| `isoquant` | Isoquant | 2 | `ISOQUANT_API_KEY` | [Docs](https://isoquant.ai/docs) |
| `iteracompute` | IteraCompute | 22 | `ITERACOMPUTE_API_KEY` | [Docs](https://iteracompute.com/docs.html) |
| `jalapeno` | Jalapeno Cloud | 17 | `JALAPENO_API_KEY` | [Docs](https://www.jalapeno-cloud.ai/docs/) |
| `jiekou` | Jiekou.AI | 38 | `JIEKOU_API_KEY` | [Docs](https://docs.jiekou.ai/docs/support/quickstart?utm_source=github_models.dev) |
| `joingonka` | JoinGonka | 3 | `JOINGONKA_API_KEY` | [Docs](https://gate.joingonka.ai/docs/models) |
| `jzstoken` | JZSTOKEN | 22 | `JZSTOKEN_API_KEY` | [Docs](https://jzstoken.com) |
| `keln` | Keln | 13 | `KELN_API_KEY` | [Docs](https://docs.keln.ai/models-pricing/) |
| `kimchi` | Kimchi Inference | 12 | `KIMCHI_API_KEY` | [Docs](https://docs.kimchi.dev/docs/model-apis-pricing) |
| `klavo` | Klavo AI | 10 | `KLAVO_API_KEY` | [Docs](https://ai.klavo.ru/docs) |
| `klokintegration` | klokintegration.se | 3 | `KLOKINTEGRATION_API_KEY` | [Docs](https://klokintegration.se/docs/ai-api) |
| `korouter` | KoRouter | 19 | `KOROUTER_API_KEY` | [Docs](https://korouter.ai/docs) |
| `kosmik` | Kosmik Compute | 1 | `KOSMIK_API_KEY` | [Docs](https://api.koscompute.com/docs/) |
| `kunavo` | Kunavo | 19 | `KUNAVO_API_KEY` | [Docs](https://kunavo.com/docs/quickstart?utm_source=models.dev&utm_medium=directory) |
| `liquid` | Liquid Inference | 8 | `LIQUID_API_KEY` | [Docs](https://liquidinference.ai/docs) |
| `lithosai` | LithosAI | 3 | `LITHOSAI_API_KEY` | [Docs](https://docs.lithosai.com) |
| `llmtr` | LLMTR | 23 | `LLMTR_API_KEY` | [Docs](https://llmtr.com/docs) |
| `logits` | Logits | 2 | `LOGITS_API_KEY` | [Docs](https://logits.com/docs) |
| `longcat` | LongCat | 2 | `LONGCAT_API_KEY` | [Docs](https://longcat.chat/platform/docs/) |
| `lowrouter` | LowRouter | 45 | `LOWROUTER_API_KEY` | [Docs](https://lowrouter.ai/docs/models/available) |
| `lucidquery` | LucidQuery | 4 | `LUCIDQUERY_API_KEY` | [Docs](https://lucidquery.com/docs) |
| `lyceum` | Lyceum | 9 | `LYCEUM_API_KEY` | [Docs](https://docs.lyceum.technology/docs/inference/serverless) |
| `mallard` | Mallard AI | 1 | `MALLARD_API_KEY` | [Docs](https://mallardai.co.uk/docs/) |
| `melious` | Melious | 8 | `MELIOUS_API_KEY` | [Docs](https://melious.ai/docs/reference/models) |
| `meragpt` | meraGPT | 1 | `MERAGPT_API_KEY` | [Docs](https://meragpt.com/docs/models) |
| `meta` | Meta | 7 | `META_MODEL_API_KEY` | [Docs](https://dev.meta.ai/docs) |
| `minimax` | MiniMax (minimax.io) | 9 | `MINIMAX_API_KEY` | [Docs](https://platform.minimax.io/docs/guides/quickstart) |
| `minimax-cn` | MiniMax (minimax.cn) | 9 | `MINIMAX_API_KEY` | [Docs](https://platform.minimax.cn/docs/guides/quickstart-preparation) |
| `mistral` | Mistral | 25 | `MISTRAL_API_KEY` | [Docs](https://docs.mistral.ai/getting-started/models/) |
| `mixlayer` | Mixlayer | 5 | `MIXLAYER_API_KEY` | [Docs](https://docs.mixlayer.com) |
| `moark` | Moark | 8 | `MOARK_API_KEY` | [Docs](https://moark.com/docs/openapi/v1#tag/%E6%96%87%E6%9C%AC%E7%94%9F%E6%88%90) |
| `modal` | Modal | 10 | `MODAL_PROXY_TOKEN` | [Docs](https://modal.com/docs/guide/endpoints) |
| `modelis` | Modelis | 9 | `MODELIS_API_KEY` | [Docs](https://modelishub.com/pricing) |
| `model-oracle-ai` | Model Oracle AI | 14 | `MODEL_ORACLE_API_KEY` | [Docs](https://modeloracle.com/setup/) |
| `modular` | Modular | 8 | `MODULAR_API_KEY` | [Docs](https://docs.modular.com/models) |
| `moneo` | Moneo | 9 | `MONEO_API_KEY` | [Docs](https://moneo.one/api.html) |
| `moonshotai` | Moonshot AI | 6 | `MOONSHOT_API_KEY` | [Docs](https://platform.kimi.ai/docs/api/chat) |
| `moonshotai-cn` | Moonshot AI (China) | 6 | `MOONSHOT_API_KEY` | [Docs](https://platform.kimi.com/docs/api/chat) |
| `morph` | Morph | 14 | `MORPH_API_KEY` | [Docs](https://docs.morphllm.com/introduction) |
| `munito` | Munito AI | 5 | `MUNITO_API_KEY` | [Docs](https://docs.munito.ai/models) |
| `munito-eu` | Munito AI (EU) | 4 | `MUNITO_API_KEY` | [Docs](https://docs.munito.ai/regions) |
| `nearai` | NEAR AI Cloud | 61 | `NEARAI_API_KEY` | [Docs](https://docs.near.ai/) |
| `nebius` | Nebius Token Factory | 25 | `NEBIUS_API_KEY` | [Docs](https://docs.tokenfactory.nebius.com/) |
| `neon` | Neon | 57 | `NEON_AI_GATEWAY_BASE_URL, NEON_AI_GATEWAY_TOKEN` | [Docs](https://neon.com/docs) |
| `neosmith` | NeoSmith | 4 | `NEOSMITH_API_KEY` | [Docs](https://neosmith.ai/docs) |
| `neuralwatt` | Neuralwatt | 23 | `NEURALWATT_API_KEY` | [Docs](https://portal.neuralwatt.com/docs) |
| `nodecode` | Nodecode | 1 | `NODECODE_API_KEY` | [Docs](https://nodecode.ai/docs/cyber) |
| `nokeep` | nokeep | 3 | `NOKEEP_API_KEY` | [Docs](https://nokeep.ai/docs) |
| `novita-ai` | Novita AI | 73 | `NOVITA_API_KEY` | [Docs](https://novita.ai/docs/guides/introduction) |
| `oathbreaker` | Oathbreaker AI | 5 | `OATHBREAKER_API_KEY` | [Docs](https://oathbreaker.ai/docs) |
| `oci` | OCI Generative AI | 10 | `OCI_GENAI_API_KEY` | [Docs](https://docs.oracle.com/en-us/iaas/Content/generative-ai/pretrained-models.htm) |
| `ofox` | Ofox | 102 | `OFOX_API_KEY` | [Docs](https://ofox.ai/docs) |
| `ollama-cloud` | Ollama Cloud | 30 | `OLLAMA_API_KEY` | [Docs](https://docs.ollama.com/cloud) |
| `openai` | OpenAI | 43 | `OPENAI_API_KEY` | [Docs](https://platform.openai.com/docs/models) |
| `openreason` | OpenReason | 3 | `OPENREASON_API_KEY` | [Docs](https://openreason.app/docs) |
| `opper` | Opper | 54 | `OPPER_API_KEY` | [Docs](https://opper.ai/models) |
| `outerlabs` | Outer Labs | 18 | `OUTERLABS_API_KEY` | [Docs](https://outerlabs.ai/docs) |
| `paraloncloud` | ParalonCloud | 1 | `PARALONCLOUD_API_KEY` | [Docs](https://paraloncloud.com/docs/inference-api) |
| `pareto` | Pareto Inference | 2 | `PARETO_API_KEY` | [Docs](https://docs.paretoinference.com/) |
| `perplexity` | Perplexity | 4 | `PERPLEXITY_API_KEY` | [Docs](https://docs.perplexity.ai) |
| `perplexity-agent` | Perplexity Agent | 52 | `PERPLEXITY_API_KEY` | [Docs](https://docs.perplexity.ai/docs/agent-api/models) |
| `phala` | Phala | 19 | `PHALA_AI_API_KEY` | [Docs](https://docs.phala.com/phala-cloud/confidential-ai/confidential-model/confidential-ai-api) |
| `phase` | Phase Router | 2 | `PHASE_API_KEY` | [Docs](https://router.phase.xyz/models) |
| `pioneer` | Pioneer | 12 | `PIONEER_API_KEY` | [Docs](https://agent.fastino.ai/llms.txt) |
| `powerspring` | Powerspring | 7 | `POWERSPRING_API_KEY` | [Docs](https://powerspring.eu/models) |
| `primalabs` | PrimaLabs | 6 | `PRIMALABS_API_KEY` | [Docs](https://docs.primalabs.ai/inference/models) |
| `prime` | Prime Inference | 76 | `PRIME_API_KEY` | [Docs](https://docs.primeintellect.ai/inference/overview) |
| `privatemode-ai` | Privatemode | 9 | `PRIVATEMODE_API_KEY` | [Docs](https://docs.privatemode.ai/models/overview/) |
| `proxystacks` | ProxyStacks Relay | 4 | `RELAY_API_KEY` | [Docs](https://proxystacks.com/en/docs/opencode) |
| `qihang-ai` | QiHang | 5 | `QIHANG_API_KEY` | [Docs](https://www.qhaigc.net/docs) |
| `rayline` | Rayline | 2 | `RAYLINE_API_KEY` | [Docs](https://docs.rayline.ai/tools/opencode) |
| `refuseless` | Refuseless | 5 | `REFUSELESS_API_KEY` | [Docs](https://docs.refuseless.com/models) |
| `routing-run` | routing.run | 3 | `ROUTING_RUN_API_KEY` | [Docs](https://app.routing.run/docs) |
| `ruapi` | RuAPI | 10 | `RUAPI_API_KEY` | [Docs](https://www.ruapi.ai/pricing?lng=en) |
| `runcrate` | Runcrate | 11 | `RUNCRATE_API_KEY` | [Docs](https://www.runcrate.ai/docs/models/overview) |
| `runinfra` | RunInfra | 9 | `RUNINFRA_GATEWAY_KEY` | [Docs](https://www.rightnowai.co/docs/open-models) |
| `sagg` | SAGG | 1 | `SAGG_API_KEY` | [Docs](https://api.privatedeskai.com/docs) |
| `sakana` | Sakana AI | 4 | `SAKANA_API_KEY` | [Docs](https://console.sakana.ai/models) |
| `salad-cloud` | SaladCloud AI Gateway | 1 | `SALAD_CLOUD_API_KEY` | [Docs](https://docs.salad.com/ai-gateway/explanation/overview) |
| `sambanova` | SambaNova | 4 | `SAMBANOVA_API_KEY` | [Docs](https://docs.sambanova.ai/cloud/docs/get-started/supported-models) |
| `sandbase` | SandBase | 10 | `SANDBASE_API_KEY` | [Docs](https://www.sandbase.ai/docs/model-api-reference/llm-models) |
| `sap-ai-core` | SAP AI Core | 44 | `AICORE_SERVICE_KEY` | [Docs](https://help.sap.com/docs/sap-ai-core) |
| `sarvam` | Sarvam AI | 7 | `SARVAM_API_KEY` | [Docs](https://docs.sarvam.ai/api/token-factory/models) |
| `scaleway` | Scaleway | 17 | `SCALEWAY_API_KEY` | [Docs](https://www.scaleway.com/en/docs/generative-apis/) |
| `scx-ai` | SCX.ai | 12 | `SCX_API_KEY` | [Docs](https://platform.scx.ai/docs) |
| `siliconflow` | SiliconFlow | 57 | `SILICONFLOW_API_KEY` | [Docs](https://cloud.siliconflow.com/models) |
| `snowflake-cortex` | Snowflake Cortex | 25 | `SNOWFLAKE_ACCOUNT, SNOWFLAKE_CORTEX_PAT` | [Docs](https://docs.snowflake.com/en/user-guide/snowflake-cortex/cortex-rest-api) |
| `sokkan` | SOKKAN Router | 4 | `SOKKAN_API_KEY` | [Docs](https://router.sokkan.ch/docs) |
| `sparrowcodes` | SparrowCodes | 19 | `SPARROWCODES_API_KEY` | [Docs](https://sparrowcodes.com/models) |
| `stackit` | STACKIT | 7 | `STACKIT_API_KEY` | [Docs](https://docs.stackit.cloud/products/data-and-ai/ai-model-serving/basics/available-shared-models) |
| `standardcompute` | Standard Compute | 36 | `STANDARDCOMPUTE_API_KEY` | [Docs](https://docs.standardcompute.com/models) |
| `steadyrouter` | SteadyRouter | 20 | `STEADYROUTER_API_KEY` | [Docs](https://www.steadyrouter.com/site/docs.html?utm_source=models.dev) |
| `stepfun` | StepFun (China) | 10 | `STEPFUN_API_KEY` | [Docs](https://platform.stepfun.com/docs/zh/overview/concept) |
| `stepfun-ai` | StepFun (Global) | 9 | `STEPFUN_API_KEY` | [Docs](https://platform.stepfun.ai/docs/en/overview/concept) |
| `stepfun-ai-step-plan` | StepFun Step Plan (Global) | 5 | `STEPFUN_API_KEY` | [Docs](https://platform.stepfun.ai/docs/en/step-plan/integrations/reasoning-api) |
| `stepfun-step-plan` | StepFun Step Plan (China) | 7 | `STEPFUN_API_KEY` | [Docs](https://platform.stepfun.com/docs/zh/step-plan/integrations/reasoning-api) |
| `stepping-stone` | stepping stone AG | 15 | `STONEY_API_KEY` | [Docs](https://www.stepping-stone.ch/en/products/artificial-intelligence) |
| `subconscious` | Subconscious | 2 | `SUBCONSCIOUS_API_KEY` | [Docs](https://docs.subconscious.dev) |
| `submodel` | submodel | 9 | `SUBMODEL_INSTAGEN_ACCESS_KEY` | [Docs](https://submodel.gitbook.io) |
| `subq` | SubQ | 1 | `SUBQ_API_KEY` | [Docs](https://docs.subq.ai/) |
| `superbot-gg` | superbot | 2 | `SUPERBOT_API_KEY` | [Docs](https://superbot.gg/api) |
| `synthetic` | Synthetic | 7 | `SYNTHETIC_API_KEY` | [Docs](https://synthetic.new/pricing) |
| `synthorai` | Synthorai | 12 | `SYNTHORAI_API_KEY` | [Docs](https://synthorai.io/docs/) |
| `teamorouter` | TeamoRouter | 10 | `TEAMOROUTER_API_KEY` | [Docs](https://teamorouter.com/docs/api-integration) |
| `teapot-router` | Teapot Router | 7 | `TEAPOT_ROUTER_API_KEY` | [Docs](https://teapotrouter.com/docs) |
| `tencent-tokenhub` | Tencent TokenHub | 33 | `TENCENT_TOKENHUB_API_KEY` | [Docs](https://cloud.tencent.com/document/product/1823/130050) |
| `tencent-token-plan` | Tencent Token Plan | 24 | `TENCENT_TOKEN_PLAN_API_KEY` | [Docs](https://cloud.tencent.com/document/product/1823/130060) |
| `tencent-token-plan-intl` | Tencent Token Plan (International) | 13 | `TENCENT_TOKEN_PLAN_API_KEY` | [Docs](https://intl.cloud.tencent.com/document/product/1300/81315) |
| `tensorx` | TensorX | 25 | `TENSORX_API_KEY` | [Docs](https://docs.tensorx.ai/) |
| `tenstorrent` | Tenstorrent | 4 | `TENSTORRENT_API_KEY` | [Docs](https://console.tenstorrent.com) |
| `the-grid-ai` | The Grid AI | 17 | `THEGRID_API_KEY` | [Docs](https://thegrid.ai/docs) |
| `therouter` | TheRouter | 1 | `THEROUTER_API_KEY` | [Docs](https://therouter.ai/docs/quickstart/) |
| `thinkingmachines` | Thinking Machines | 40 | `TINKER_API_KEY` | [Docs](https://tinker-docs.thinkingmachines.ai/tinker/compatible-apis/anthropic/) |
| `tinfoil` | Tinfoil | 9 | `TINFOIL_API_KEY` | [Docs](https://docs.tinfoil.sh) |
| `toapis` | ToAPIs | 3 | `TOAPIS_API_KEY` | [Docs](https://docs.toapis.com) |
| `togetherai` | Together AI | 27 | `TOGETHER_API_KEY` | [Docs](https://docs.together.ai/docs/serverless-models) |
| `tokengo` | TokenGo | 13 | `TOKENGO_API_KEY` | [Docs](https://www.tokengo.com/docs) |
| `tokenify` | Tokenify | 5 | `TOKENIFY_API_KEY` | [Docs](https://www.tokenify.dev/docs/) |
| `tokenlab` | TokenLab | 1 | `TOKENLAB_API_KEY` | [Docs](https://tokenlab.sh/docs) |
| `tokenwatt` | TokenWatt | 1 | `TOKENWATT_API_KEY` | [Docs](https://www.tokenwatt.io/api.html) |
| `trustedrouter` | TrustedRouter | 7 | `TRUSTEDROUTER_API_KEY` | [Docs](https://trustedrouter.com/docs) |
| `trustedtokens` | TrustedTokens | 10 | `TRUSTEDTOKENS_API_KEY` | [Docs](https://trustedtokens.eu/docs) |
| `umans-ai` | Umans AI | 9 | `UMANS_AI_API_KEY` | [Docs](https://app.umans.ai/offers/code/docs/orgs) |
| `unbiased` | Pareto by Unbiased | 1 | `UNBIASED_API_KEY` | [Docs](https://unbiased.ai/developers/) |
| `uncensuredai` | UncensuredAI | 3 | `UNCENSURED_API_KEY` | [Docs](https://uncensuredai.com/en/api/reference) |
| `unrestricted` | Unrestricted | 3 | `UNRESTRICTED_API_KEY` | [Docs](https://unrestricted.sh/reference) |
| `uplinkswitch` | UplinkSwitch | 12 | `UPLINKSWITCH_API_KEY` | [Docs](https://uplinkswitch.ai/models) |
| `upstage` | Upstage | 2 | `UPSTAGE_API_KEY` | [Docs](https://developers.upstage.ai/docs/apis/chat) |
| `vancine` | Vancine | 8 | `VANCINE_API_KEY` | [Docs](https://vancine.com/docs) |
| `venice` | Venice AI | 128 | `VENICE_API_KEY` | [Docs](https://docs.venice.ai) |
| `verda` | Verda | 2 | `VERDA_INFERENCE_API_KEY` | [Docs](https://docs.verda.com/inference/quickstart/) |
| `vispark` | Vispark | 3 | `VISPARK_LAB_API_KEY` | [Docs](https://lab.vispark.in/#vision) |
| `vivgrid` | Vivgrid | 33 | `VIVGRID_API_KEY` | [Docs](https://docs.vivgrid.com/models) |
| `volcengine` | Volcengine Ark | 19 | `ARK_API_KEY` | [Docs](https://www.volcengine.com/docs/82379/1330310) |
| `vultr` | Vultr | 9 | `VULTR_API_KEY` | [Docs](https://api.vultrinference.com/) |
| `wafer.ai` | Wafer | 11 | `WAFER_API_KEY` | [Docs](https://docs.wafer.ai/serverless/models) |
| `wallaby` | Wallaby | 3 | `WALLABY_API_KEY` | [Docs](https://wallabytoken.com/docs) |
| `wally` | Wally | 9 | `WALLY_API_KEY` | [Docs](https://docs.runanywhere.ai/wally-cloud/api) |
| `wandb` | CoreWeave | 24 | `WANDB_API_KEY` | [Docs](https://docs.coreweave.com/products/inference/serverless) |
| `watsonx` | watsonx.ai | 5 | `WATSONX_AI_APIKEY, WATSONX_AI_PROJECT_ID` | [Docs](https://www.ibm.com/docs/en/watsonx/saas?topic=solutions-supported-foundation-models) |
| `watt` | Watt Cloud | 18 | `WATT_API_KEY` | [Docs](https://www.watt-cloud.com/docs/) |
| `xai` | xAI | 11 | `XAI_API_KEY` | [Docs](https://docs.x.ai/docs/models) |
| `xiaomi` | Xiaomi | 3 | `XIAOMI_API_KEY` | [Docs](https://platform.xiaomimimo.com/#/docs) |
| `xpersona` | Xpersona | 13 | `XPERSONA_API_KEY` | [Docs](https://www.xpersona.co/docs) |
| `xxapi` | xxapi | 16 | `XXAPI_API_KEY` | [Docs](https://docs.xxapi.ai/opencode) |
| `zenifra` | Zenifra | 13 | `ZENIFRA_AI_API_KEY, ZENIFRA_AI_KEY` | [Docs](https://docs.zenifra.com) |
| `zerogpu` | ZeroGPU | 9 | `ZEROGPU_API_KEY` | [Docs](https://docs.zerogpu.ai/docs/model-catalog) |
| `zro` | Zro | 5 | `ZRO_API_KEY` | [Docs](https://zro.moonmath.ai/) |

---

## 3. `v2.5` Provider Admission Registry, Candidates & Optional `omniroute` Gateway

Enforced fail-closed by `Get-ProviderAdmission` (`workflow/common.ps1`), `Test-AllowedModelRef`, `workflow/sync-providers.ps1`, and `06b-ProviderAdmission` (`workflow/health-check.ps1`). A provider may enter `admission: "admitted"` ONLY when **`tos_policy: "allowed"` AND `hard_stop_verified: true`**.

| Provider ID | `admission` | `tos_policy` | `hard_stop_verified` | Notes & Verified Limits |
|---|---|---|---|---|
| `vaaya` | `candidate` | `allowed` | `false` | `https://vaaya.ai/api/llm/v1` — **200K TPD / 30 RPM**, `:free` models only, GitHub account >= 90 days, non-mainland-China IP. Listed in `connect-free-providers.ps1` (Order 22). Needs live probe + hard stop check before admission. |
| `ovhcloud` | `candidate` | `allowed` | `false` | `https://oai.endpoints.kepler.ai.cloud.ovh.net/v1` — Keyless anonymous **2 req/min/IP/model** (`429` beyond). Send **NO** `Authorization` header (`send_authorization_header: false`). Emergency tail fallback only. Listed in `connect-free-providers.ps1` (Order 23). |
| `omniroute` | `candidate` *(opt-in)* | `allowed` | `false` | Optional local cloud proxy (`http://localhost:20128/v1`, MIT) — **NOT** a local GPU server. Connect via `.\workflow\connect-free-providers.ps1 -Group OmniRoute` with `OPENCODE_OMNIROUTE_FREE_CONFIRMED=true` + `freeAccessPolicy=strict` (or `$0` Free Stack combos only) + live `/v1/models` probe. |
| `cloudflare-ai` | `pending` | `unverified` | `false` | **10K Neurons/day** hard-stop; excludes the 7 Workers-Paid-only models. Listed in `connect-free-providers.ps1` (Order 24). Not yet live-probed with hard-stop proof; blocked fail-closed until verified. |
| `requesty` | `excluded` | `avoid` | `false` | Excluded in `v2.9.7`: live beta hit `"Your organization's balance is too low"`. |
| `llm7` | `excluded` | `avoid` | `false` | Removed by user request in `v2.9.7`. |
| `aihubmix` | `excluded` | `avoid` | `false` | Excluded in `v2.9.6`: unpaid accounts capped at 10 lifetime tries requiring top-up. |
| `kenari` | `admitted` | `allowed` | `true` | Live-verified `2026-12-29` via `--standalone` (**3** `:free` models `cost=0`, `~50 RPD` scarce reserve: `glm-4-7-flash:free`, `solar-mini-4-5:free`, `nemotron-3-nano-omni-30b-a3b-reasoning:free`). Excluded under `/private`. |
| `meganova` | `admitted` | `allowed` | `true` | Live-verified `2026-12-29` via `--standalone` (`mistralai/Mistral-Small-3.2-24B-Instruct-2506` 5.1s, `cost=0`, `32K ctx`, Tier-1 free `<100B`). Listed in `connect-free-providers.ps1` (Order 30). Excluded under `/private`. |
| `orcarouter`, `tokenrouter`, `zenmux`, `grexlabs`, `malibu`, `kitani` | `excluded` | Existing policy | `false` | Removed gateways. Previously saved keys are preserved. Provider discovery and fallback cannot select these IDs. |
| `bothub` | `excluded` | `avoid` | `false` | Excluded: requires prepaid credits. |
| `empiriolabs`, `amd`, `hetzner`, `opencode-go`, `gonka-broker` | `pending` | `unverified` | `false` | Not yet live-probed with hard-stop proof; blocked fail-closed until verified. |
| `modelscope` | `excluded` | `avoid` | `false` | OpenCode targets `api-inference.modelscope.cn/v1`, which requires Mainland China Alibaba Cloud real-name KYC. |
| `runcrate` | `rejected` | `avoid` | `false` | Sources describe prepaid pay-as-you-go pricing without a verified free tier/hard stop. |
| `axforge`, `aion`, `siliconflow-cn`, `mistral`, `huggingface`, `ollama-cloud`, `cerebras`, `github-models`, `agy`, `kiro`, `t3-web`, `logfare` | `excluded` | `avoid` | `false` | Permanently excluded (card/KYC, expired, retired, or `tos: avoid`). Verified in `06b-ProviderAdmission` and Suite 40. |

### Optional Multi-Key Pool (`lib/cooldown-fallback.js`)
For providers whose terms allow multiple keys, define `OPENCODE_KEY_POOL_<PROVIDER>` (comma/semicolon-separated) or `<BASE>_1`, `<BASE>_2`, ... env vars. Cooldowns are tracked per hashed `keyId` (`k_<sha256-prefix>`) inside the existing flat `factory-auto-cooldown.state.json` schema — zero raw API keys are ever persisted or logged, and single-key behavior remains unchanged.
