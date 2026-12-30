# Complete OpenCode Provider & Services Catalog

- **Generated from**: local OpenCode cache `models.json` (`opencode v2.4.5`)
- **Total providers in catalog**: **327** (**74** with `$0/0` entries, **253** paid/BYOK/enterprise)
- **Links Verified**: Live HTTP check completed on `2026-12-05` (see status column; `403 Browser-Only` indicates anti-bot challenge that works in a normal browser)
- **See Also**: [MODEL-BENCHMARKS-GUIDE.md](./MODEL-BENCHMARKS-GUIDE.md) (ranked 3-stage model tables) & [SKILLS-AND-PLUGINS-GUIDE.md](./SKILLS-AND-PLUGINS-GUIDE.md) (skills & plugins efficiency guide)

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
| 1 | ``opencode`` | ``OPENCODE_API_KEY`` *(optional)* | [Portal](https://opencode.ai/console) | [Console](https://opencode.ai/console) | [Models](https://opencode.ai/docs/console/models/) | HTTP 200 Verified | Built-in free tier works out of the box (``56`` ``$0/0`` tool-call models, resets ``00:00 UTC``). API key optional for console tracking. |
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
| 13 | ``amd-tokenlab`` / ``inferall`` / ``pendra`` | ``AMD_TOKENLAB_API_KEY`` / ``INFERALL_API_KEY`` / ``PENDRA_API_KEY`` | [AMD Token Lab](https://notebooks.amd.com/tokenlab) / [InferAll](https://inferall.ai/) / [Pendra](https://pendra.ai/) | Same portals -> API Keys | [InferAll Docs](https://inferall.ai/docs) / [Pendra Docs](https://pendra.ai/docs/integrations/opencode) | HTTP 200 Verified | ``amd-tokenlab``: zero-card Developer Program (**30-day points budget, ~20 RPM**, `tl-...`). ``inferall``: zero-card **25 trial calls -> 25–50/day** open NIM cap (`HTTP 402` if exhausted). ``pendra``: **personal-use restricted** & per-account workers (`deepseek-v4-flash` failed live `3/3`). |
| 14 | ``qwen`` *(OAuth plugin — v1 SDK)* | OAuth *(no API key)* | [Qwen Chat](https://chat.qwen.ai/) | [Plugin Repo](https://github.com/foxswat/opencode-qwen-auth) | [README](https://github.com/foxswat/opencode-qwen-auth) | HTTP 200 Verified | **Compatibility Note**: ``opencode-qwen-auth`` v0.3.4 targets OpenCode v1 SDK (``@opencode-ai/plugin ^1.0.150``); wait for a V2 plugin release before adding to OpenCode v2.4.5 ``opencode.json``. |
| Gated | ``google`` / ``github-copilot`` | ``GEMINI_API_KEY`` / GitHub OAuth | [AI Studio](https://aistudio.google.com/apikey) / [Copilot](https://github.com/settings/copilot) | [AI Studio Keys](https://aistudio.google.com/apikey) / [Copilot](https://github.com/settings/copilot) | [Gemini Docs](https://aistudio.google.com/docs/models) | HTTP 200 Verified *(redirects to login)* | **Fail-closed by default**: ``google`` (`-Group GoogleOnly` in wizard) requires **GCP Billing DISABLED** + ``OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`` (free-tier data may be used by Google to improve products); ``github-copilot`` requires ``OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true`` + ``$0.00`` AI Credits budget. |

---

## 1B. Provider Policy & Free-Tier Classification Audit (2026-12-13)

> **Taxonomy**: `permanent_zero_billing` | `free_daily_quota` | `free_trial_credit` | `developer_free_tier` | `subscription_entitlement` | `prepaid_or_paid` | `personal_use_restricted`

| Provider ID | Official Classification | Repo `cost_class` | Card Required? | Current Verified Limits & Restrictions | Routing Eligibility |
|---|---|---|---|---|---|
| `opencode` | `free_daily_quota` | `zero_billing` | No | Built-in free models; dynamic quota & hourly/daily bursts reset `00:00 UTC`. | Active default |
| `nvidia` | `developer_free_tier` | `zero_billing` | No | Developer Program prototyping tier; **credit system replaced by dynamic `~40 RPM` limit**; non-commercial evaluation; triggers `429` under heavy concurrent agent loops. | Active (`allowlist.json`) |
| `tokenharbor` | `free_daily_quota` | `zero_billing` | No | Free gateway `:free` routes (`deepseek-v4.1-flash:free`, `deepseek-v4-flash:free`); per-model rate windows. | Active (`allowlist.json`) |
| `openrouter` | `free_daily_quota` | `zero_billing` | No | Strict `:free` suffix only: **20 RPM / 50 RPD** without `$10` lifetime credit (`1,000 RPD` after `$10`); failed calls can count toward pool; resets `00:00 UTC`. | Active (`allowlist.json`) |
| `kilo` | `free_daily_quota` | `zero_billing` | No | Free gateway routes; `kilo/recursive/flint-v1.1:free` & `nemotron-3-ultra:free` timed out `3/3` in live Stage 1 screening. | Demoted by latency |
| `inferx` | `free_daily_quota` | `zero_billing` | No | Free gateway models; `inferx/Qwen3.6-35B-A3B-FP8` timed out `3/3` in live Stage 1 screening. | Demoted by latency |
| `amd-tokenlab` | `free_trial_credit` / `developer_free_tier` | `zero_billing` | No | AMD AI Developer Program (`notebooks.amd.com/tokenlab`): **30-day access period with points budget, `~20 RPM`**, `tl-` key prefix. Not unlimited. | Active (`allowlist.json`, trial-window aware) |
| `inferall` | `free_trial_credit` + `free_daily_quota` | `zero_billing` | No | **25 initial free trial calls** on open NIM models, then **25–50 chat requests/day** resetting `00:00 UTC`; returns **HTTP 402** on trial/billing lock. | Active (`allowlist.json`, tight RPD) |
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
| `kitani` | Kitani | 9 | `KITANI_API_KEY` | [Docs](https://kitani.ai/docs) |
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
| `tokenrouter`, `zenmux` | `candidate` | `allowed` | `false` | Zero-card OpenCode catalog candidates in `connect-free-providers.ps1` (Orders 25, 27). Failed initial live probe (`unavailable`/`timeout`/`max_tokens`). |
| `bothub` | `excluded` | `avoid` | `false` | Excluded: requires prepaid credits. |
| `empiriolabs`, `amd`, `hetzner`, `opencode-go`, `gonka-broker` | `pending` | `unverified` | `false` | Not yet live-probed with hard-stop proof; blocked fail-closed until verified. |
| `modelscope` | `excluded` | `avoid` | `false` | OpenCode targets `api-inference.modelscope.cn/v1`, which requires Mainland China Alibaba Cloud real-name KYC. |
| `runcrate` | `rejected` | `avoid` | `false` | Sources describe prepaid pay-as-you-go pricing without a verified free tier/hard stop. |
| `axforge`, `aion`, `siliconflow-cn`, `mistral`, `huggingface`, `ollama-cloud`, `cerebras`, `github-models`, `agy`, `kiro`, `t3-web`, `logfare` | `excluded` | `avoid` | `false` | Permanently excluded (card/KYC, expired, retired, or `tos: avoid`). Verified in `06b-ProviderAdmission` and Suite 40. |

### Optional Multi-Key Pool (`lib/cooldown-fallback.js`)
For providers whose terms allow multiple keys, define `OPENCODE_KEY_POOL_<PROVIDER>` (comma/semicolon-separated) or `<BASE>_1`, `<BASE>_2`, ... env vars. Cooldowns are tracked per hashed `keyId` (`k_<sha256-prefix>`) inside the existing flat `factory-auto-cooldown.state.json` schema — zero raw API keys are ever persisted or logged, and single-key behavior remains unchanged.
