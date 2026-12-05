# Complete OpenCode v2.4.4 Provider & Services Catalog

- **Generated from**: local OpenCode cache `models.json` (`opencode v2.4.4`)
- **Total providers in catalog**: **327** (**74** with `/0` entries, **253** paid/BYOK/enterprise)
- **Auto-adaptation command**: Run ``.\workflow\sync-providers.ps1 -ProbeLive`` after connecting any new provider via ``opencode-cli.exe auth login`` (or ``/connect``) to admit live-verified ``$0/0`` tool-call models automatically into ``allowlist.json`` and rebuild provider-interleaved fallback chains.

---

## 1. Top Recommended Zero-Card Providers to Connect First

| Priority | Provider ID | Best Coding / Agentic Models | Auth / Account Type | Cost Guarantee Notes |
|---|---|---|---|---|
| 1 | ``opencode`` | ``deepseek-v4.1-flash-free``, ``flint-40b-free``, ``iceman-free``, ``nemotron-3.5-super-vl-free``, ``hy4-flash-free`` | Built-in free / ``OPENCODE_API_KEY`` | Reset daily ``00:00 UTC`` |
| 2 | ``nvidia`` | ``moonshotai/kimi-k3.1-pro``, ``z-ai/glm-5.3-flash``, ``minimaxai/minimax-m3.1-flash``, ``mistralai/mistral-large-4-1t-a52b``, ``nvidia/nemotron-3-ultra-550b-a55b`` | Free account on ``build.nvidia.com`` (no card, ~40 RPM) | **31** ``$0/0`` entries (**12** tool-call) |
| 3 | ``openrouter`` | ``nvidia/nemotron-3.5-super-vl:free``, ``nvidia/nemotron-3-ultra-550b-a55b:free`` | Free account on ``openrouter.ai`` (no card) | Only ``:free`` suffix (50 req/day without $10 credit) |
| 4 | ``kilo`` | ``kilo-auto/free``, ``nvidia/nemotron-3-ultra-550b-a55b:free``, ``recursive/flint-v1.1:free`` | Free account on ``kilo.ai`` | **19** ``$0/0`` entries (**16** tool-call) |
| 5 | ``modelscope`` | ``Qwen/Qwen3-Coder-30B-A3B-Instruct``, ``ZhipuAI/GLM-4.6``, ``ZhipuAI/GLM-4.5`` | Free account (``MODELSCOPE_API_KEY``) | **7** ``$0/0`` entries (**7** tool-call) |
| 6 | ``aihubmix`` | ``qwen3.8-max-free``, ``coding-glm-5.2-free``, ``gemma-4-26b-a4b-it-free`` | Free account (``AIHUBMIX_API_KEY``) | **15** ``$0/0`` entries (**15** tool-call) |
| 7 | ``zai`` | ``glm-4.7-flash``, ``glm-4.6v-flash``, ``glm-4.5-flash`` | Account key (``ZHIPU_API_KEY``) | **3** ``$0/0`` entries |
| 8 | ``cohere`` | ``command-a-plus-05-2026``, ``north-mini-code-1.0`` | Free Trial key (no card) | **5** ``$0/0`` entries (**3** tool-call) |
| 9 | ``groq`` / ``cerebras`` | Developer free tiers (Llama / Qwen / GPT-OSS, ultra-fast) | Free Developer key (no card) | Listed non-``0/0`` in catalog; verify free developer plan rate limits before adding |
| 10 | ``qwen`` (OAuth plugin) | ``qwen3-coder`` / ``qwen3.5-plus`` | Community OAuth plugin ``foxswat/opencode-qwen-auth`` | ~2,000 free req/day via Qwen OAuth |
| Gated | ``github-copilot`` | ``gpt-5.4-nano``, ``mai-code-2-flash``, ``gemini-3.8-flash`` | GitHub OAuth | **AI Credits usage billing (June 2026+)**: requires ``OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true`` + ``$0`` stop-usage budget |
| Gated | ``google`` | ``gemini-3.5-flash-lite``, ``gemini-3.8-flash``, ``gemma-4-31b-it`` | AI Studio API key | Requires ``OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`` confirming unbilled project |

---

## 2. All Providers with `/0` Cost Entries (74 Providers)

> **Caution on Coding Plans**: Providers named ``*-token-plan`` or ``*-coding-plan`` show ``$0/0`` per-token API pricing because they sit behind a bundled monthly plan/key. Only connect providers where you hold a genuinely free zero-card tier or prepaid plan you intend to use.

| Provider ID | Display Name | Total Models | ``$0/0`` Models | ``$0/0`` Tool-Call | Env Var(s) | Sample Tool-Call Models |
|---|---|---:|---:|---:|---|---|
| `opencode` | OpenCode | 147 | 56 | 56 | `OPENCODE_API_KEY` | qwen4-max-free, fledge-alpha-free, glm-5-free, hy4-flash-free |
| `gitlab` | GitLab Duo | 28 | 28 | 28 | `GITLAB_TOKEN` | duo-chat-gpt-6-sol, duo-chat-gpt-5-6-luna, duo-chat-gpt-5-2, duo-chat-gpt-5-4-mini |
| `alibaba-token-plan` | Alibaba Token Plan | 27 | 27 | 20 | `ALIBABA_TOKEN_PLAN_API_KEY` | kimi-k2.5, qwen3.7-plus, deepseek-v4.1-flash, glm-5.1 |
| `alibaba-token-plan-cn` | Alibaba Token Plan (China) | 27 | 27 | 20 | `ALIBABA_TOKEN_PLAN_API_KEY` | kimi-k2.5, qwen3.7-plus, deepseek-v4.1-flash, glm-5.1 |
| `scnet-token-plan` | SCNet Token Plan | 19 | 19 | 19 | `SCNET_API_KEY` | MiniMax-M3, Kimi-K2.7-Code, GLM-5.3-Flash, Kimi-K2.5 |
| `kilo` | Kilo Gateway | 462 | 19 | 16 | `KILO_API_KEY` | stealth/glyph-cluster, kilo-auto/free, liquid/lfm-3-1.7b:free, recursive/flint-v1.1:free |
| `aihubmix` | AIHubMix | 147 | 15 | 15 | `AIHUBMIX_API_KEY` | gemma-4-26b-a4b-it-free, qwen3.8-max-free, coding-glm-5.1-free, coding-glm-5.2-free |
| `volcengine-coding-plan` | Volcengine Ark Coding Plan | 14 | 14 | 14 | `ARK_CODING_PLAN_API_KEY` | doubao-seed-2.1-lite, deepseek-v4.1-flash, kimi-k3.1-pro, glm-5.4 |
| `nvidia` | Nvidia | 31 | 31 | 12 | `NVIDIA_API_KEY` | moonshotai/kimi-k3.1-pro, poolside/laguna-xs-2.1, minimaxai/minimax-m3.1-flash, z-ai/glm-5.3-flash |
| `openrouter` | OpenRouter | 372 | 14 | 12 | `OPENROUTER_API_KEY` | liquid/lfm-3-1.7b:free, google/gemma-4-31b-it:free, google/gemma-4-26b-a4b-it:free, recursive/flint-v1.1:free |
| `inferx` | InferX | 12 | 12 | 11 | `INFERX_API_KEY` | Qwen3.6-35B-A3B-FP8, Qwen3.6-27B-FP8, Qwen3-Coder-Next-FP8-no-thinking, Agents-A1 |
| `amd` | AMD | 11 | 11 | 11 | `AMD_API_KEY` | MiMo-V2.6-Flash, Qwen3.8-27B, GLM-5.3-Flash, MiniCPM-V-4.7-1B |
| `minimax-cn-coding-plan` | MiniMax Token Plan (minimax.cn) | 10 | 10 | 10 | `MINIMAX_API_KEY` | MiniMax-M3, MiniMax-M2.7, MiniMax-M2.7-highspeed, MiniMax-M2.1 |
| `minimax-coding-plan` | MiniMax Token Plan (minimax.io) | 10 | 10 | 10 | `MINIMAX_API_KEY` | MiniMax-M3, MiniMax-M2.7, MiniMax-M2.7-highspeed, MiniMax-M2.1 |
| `opencode-go` | OpenCode Go | 47 | 10 | 10 | `OPENCODE_API_KEY` | beam-free, longcat-2.5-free, beam-contributor, minimax-m3.1-flash-free |
| `umans-ai-coding-plan` | Umans AI Coding Plan | 10 | 10 | 10 | `UMANS_AI_CODING_PLAN_API_KEY` | umans-glm-5.3, umans-kimi-k3.1-pro, umans-deepseek-v4-flash-0731, umans-coder |
| `qvac` | QVAC | 8 | 8 | 8 | `QVAC_API_KEY` | qwen3.5-9b, qwen3.6-27b, gemma4-31b, qwen3.5-4b |
| `zai-coding-plan` | Z.AI Coding Plan | 8 | 8 | 8 | `ZHIPU_API_KEY` | glm-5-turbo, glm-5.4, glm-5.2-highspeed, glm-5.3-flash |
| `amd-tokenlab` | AMD Token Lab | 7 | 7 | 7 | `AMD_TOKENLAB_API_KEY` | Qwen3.8-27B, MiniCPM-V-4.7-1B, MiniCPM5-2B, DeepSeek-V4-Flash |
| `modelscope` | ModelScope | 7 | 7 | 7 | `MODELSCOPE_API_KEY` | ZhipuAI/GLM-4.6, ZhipuAI/GLM-4.5, Qwen/Qwen3-Coder-30B-A3B-Instruct, Qwen/Qwen3-30B-A3B-Instruct-2507 |
| `alibaba-coding-plan` | Alibaba Coding Plan | 6 | 6 | 6 | `ALIBABA_CODING_PLAN_API_KEY` | kimi-k2.5, qwen3.7-plus, qwen3.5-plus, glm-5 |
| `alibaba-coding-plan-cn` | Alibaba Coding Plan (China) | 6 | 6 | 6 | `ALIBABA_CODING_PLAN_API_KEY` | kimi-k2.5, qwen3.7-plus, qwen3.5-plus, glm-5 |
| `kimi-code-plan-cn` | Kimi For Coding (kimi.com) | 6 | 6 | 6 | `KIMI_API_KEY` | k3-256k, kimi-for-coding-highspeed, k3.1-pro, kimi-for-coding |
| `kimi-code-plan-global` | Kimi For Coding (kimi.ai) | 6 | 6 | 6 | `KIMI_API_KEY` | k3-256k, kimi-for-coding-highspeed, k3.1-pro, kimi-for-coding |
| `pendra` | Pendra | 6 | 6 | 6 | `PENDRA_API_KEY` | gpt-oss:120b, qwen3-coder:30b, llama3.3:70b, qwen3.6:27b |
| `sensenova` | SenseNova (China) | 6 | 6 | 6 | `SENSENOVA_API_KEY` | deepseek-v4-pro, kimi-k3, glm-5.2, sensenova-6.8-flash-lite |
| `orcarouter` | OrcaRouter | 138 | 5 | 5 | `ORCAROUTER_API_KEY` | orcarouter/auto, orcarouter/free, tencent/hy3-free, z-ai/glm-5.3-flash-free |
| `unorouter` | UnoRouter | 14 | 5 | 5 | `UNOROUTER_API_KEY` | gemma-4-31b-it:free, glm-4.5-flash:free, nemotron-3-ultra-550b-a55b:free, step-3.7-flash:free |
| `vercel` | Vercel AI Gateway | 423 | 5 | 5 | `AI_GATEWAY_API_KEY` | stealth/glyph-cluster, recursive/flint-v1.1, scaledown/toolcall, nvidia/nemotron-3.5-lightning-free |
| `inferall` | InferAll | 4 | 4 | 4 | `INFERALL_API_KEY` | z-ai/glm-5.3-flash, nvidia/nemotron-3.5-super-vl-120b-a12b, nvidia/nemotron-3-ultra-550b-a55b, nvidia/nemotron-3.5-lightning-30b-a3b |
| `requesty` | Requesty | 208 | 4 | 4 | `REQUESTY_API_KEY` | nemotron-3-nano-omni-30b-a3b-reasoning, nemotron-3-ultra-550b-a55b, gemma-4-31b-it, nemotron-3.5-lightning-30b-a3b |
| `tokenharbor` | Token Harbor | 91 | 4 | 4 | `TOKENHARBOR_API_KEY` | deepseek-v4.1-flash:free, mimo-v2.5:free, deepseek-v4-flash:free, mimo-v2.6-flash:free |
| `atomic-chat` | Atomic Chat | 5 | 5 | 3 | `ATOMIC_CHAT_API_KEY` | Qwen3_5-9B-Q4_K_M, Meta-Llama-3_1-8B-Instruct-GGUF, Qwen3_5-9B-MLX-4bit |
| `cohere` | Cohere | 19 | 5 | 3 | `COHERE_API_KEY` | command-a-plus-05-2026, north-mini-code-1-0, north-mini-code-1.0 |
| `siliconflow-cn` | SiliconFlow (China) | 39 | 5 | 3 | `SILICONFLOW_CN_API_KEY` | Qwen/Qwen2.5-7B-Instruct, Qwen/Qwen3-8B, Qwen/Qwen3.5-4B |
| `agnes` | Agnes AI | 4 | 3 | 3 | `AGNES_API_KEY` | agnes-2.0-flash, agnes-2.5-flash, agnes-3.0-flash |
| `empiriolabs` | EmpirioLabs AI | 68 | 3 | 3 | `EMPIRIOLABS_API_KEY` | glm-4-6v-flash, glm-4-5-flash, glm-4-7-flash |
| `kenari` | Kenari | 83 | 3 | 3 | `KENARI_API_KEY` | glm-4-6v-flash:free, glm-4-7-flash:free, nemotron-3-ultra-550b-a55b:free |
| `lmstudio` | LMStudio | 3 | 3 | 3 | `LMSTUDIO_API_KEY` | qwen/qwen3-coder-30b, qwen/qwen3-30b-a3b-2507, openai/gpt-oss-20b |
| `poe` | Poe | 139 | 3 | 3 | `POE_API_KEY` | fireworks-ai/kimi-k2.5-fw, google/gemma-4-31b, openai/gpt-5.3-codex-spark |
| `poolside` | Poolside | 3 | 3 | 3 | `POOLSIDE_API_KEY` | poolside/laguna-m.1, poolside/laguna-xs-2.1, poolside/laguna-s-2.1 |
| `zai` | Z.AI | 21 | 3 | 3 | `ZHIPU_API_KEY` | glm-4.6v-flash, glm-4.7-flash, glm-4.5-flash |
| `zhipuai` | Zhipu AI | 19 | 3 | 3 | `ZHIPU_API_KEY` | glm-4.6v-flash, glm-4.7-flash, glm-4.5-flash |
| `zhipuai-coding-plan` | Zhipu AI Coding Plan | 3 | 3 | 3 | `ZHIPU_API_KEY` | glm-5.4, glm-5.3-flash, glm-5.3 |
| `llmgateway` | DevPass (LLM Gateway) | 216 | 4 | 2 | `LLMGATEWAY_API_KEY` | auto, custom |
| `bothub` | Bothub | 8 | 2 | 2 | `BOTHUB_API_KEY` | gemma-4-31b-it:free, nemotron-3-ultra-550b-a55b:free |
| `edenai` | Eden AI | 263 | 2 | 2 | `EDENAI_API_KEY` | command-a-vision-07-2025, command-a-translate-08-2025 |
| `google` | Google | 36 | 2 | 2 | `GOOGLE_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, GEMINI_API_KEY` | gemma-4-26b-a4b-it, gemma-4-31b-it |
| `hetzner` | Hetzner | 5 | 2 | 2 | `HETZNER_API_KEY` | Qwen3.8-27B, Qwen/Qwen3.6-35B-A3B-FP8 |
| `nan` | NaN | 11 | 2 | 2 | `NAN_API_KEY` | qwen3.6, gemma4 |
| `nova` | Nova | 2 | 2 | 2 | `NOVA_API_KEY` | nova-2-pro-v1, nova-2-lite-v1 |
| `xiaomi-token-plan-ams` | Xiaomi Token Plan (Europe) | 2 | 2 | 2 | `XIAOMI_API_KEY` | mimo-v2.6-pro, mimo-v2.6-flash |
| `xiaomi-token-plan-cn` | Xiaomi Token Plan (China) | 2 | 2 | 2 | `XIAOMI_API_KEY` | mimo-v2.6-pro, mimo-v2.6-flash |
| `xiaomi-token-plan-sgp` | Xiaomi Token Plan (Singapore) | 2 | 2 | 2 | `XIAOMI_API_KEY` | mimo-v2.6-pro, mimo-v2.6-flash |
| `zenmux` | ZenMux | 99 | 2 | 2 | `ZENMUX_API_KEY` | z-ai/glm-4.6v-flash-free, z-ai/glm-4.7-flash-free |
| `nano-gpt` | NanoGPT | 613 | 4 | 1 | `NANO_GPT_API_KEY` | auto-model |
| `regolo-ai` | Regolo AI | 15 | 3 | 1 | `REGOLO_API_KEY` | brick-v1-beta |
| `cheapllm` | cheapllm.shop | 1 | 1 | 1 | `CHEAPLLM_API_KEY` | deepseek-v4.1-flash-1017 |
| `commandcode` | CommandCode | 90 | 1 | 1 | `CMD_API_KEY` | stealth/glyph-cluster:free |
| `kuae-cloud-coding-plan` | KUAE Cloud Coding Plan | 1 | 1 | 1 | `KUAE_API_KEY` | GLM-4.7 |
| `lynkr` | Lynkr | 1 | 1 | 1 | `LYNKR_API_KEY` | lynkr-auto |
| `meganova` | Meganova | 18 | 1 | 1 | `MEGANOVA_API_KEY` | mistralai/Mistral-Small-3.2-24B-Instruct-2506 |
| `merge-gateway` | Merge Gateway | 216 | 1 | 1 | `MERGE_GATEWAY_API_KEY` | nvidia/nemotron-3.5-lightning-30b-a3b |
| `obscurify` | Obscurify.ai | 15 | 1 | 1 | `OBSCURIFY_API_KEY` | deepseek/deepseek-v4-flash |
| `qiniu-ai` | Qiniu | 45 | 1 | 1 | `QINIU_API_KEY` | meituan/longcat-flash-lite |
| `reflection` | Reflection | 1 | 1 | 1 | `REFLECTION_API_KEY` | Beam-1.0-501B-A23B |
| `tencent-coding-plan` | Tencent Coding Plan (China) | 1 | 1 | 1 | `TENCENT_CODING_PLAN_API_KEY` | tc-code-latest |
| `tokenrouter` | TokenRouter | 1 | 1 | 1 | `TOKENROUTER_API_KEY` | z-ai/glm-5.3-free |
| `zeldoc` | Zeldoc | 1 | 1 | 1 | `ZELDOC_API_KEY` | zdev |
| `llmgateway-providers` | LLM Gateway | 513 | 4 | 0 | `LLMGATEWAY_API_KEY` |  |
| `ovhcloud` | OVHcloud AI Endpoints | 19 | 3 | 0 | `OVHCLOUD_API_KEY` |  |
| `cortecs` | Cortecs | 111 | 2 | 0 | `CORTECS_API_KEY` |  |
| `groq` | Groq | 13 | 1 | 0 | `GROQ_API_KEY` |  |
| `infomaniak` | Infomaniak | 10 | 1 | 0 | `INFOMANIAK_API_KEY, INFOMANIAK_PRODUCT_ID` |  |

---

## 3. All Remaining Paid / BYOK / Enterprise Providers (253 Providers)

| Provider ID | Display Name | Total Models | Env Var(s) |
|---|---|---:|---|
| `302ai` | 302.AI | 127 | `302AI_API_KEY` |
| `abacus` | Abacus | 50 | `ABACUS_API_KEY` |
| `abliteratedllm` | AbliteratedLLM | 16 | `ABLITERATEDLLM_API_KEY` |
| `abliteration-ai` | abliteration.ai | 4 | `ABLIT_KEY` |
| `above` | above.dev | 10 | `ABOVE_API_KEY` |
| `adaption` | Adaption | 7 | `ADAPTION_API_KEY` |
| `adzuki` | Adzuki AI | 12 | `ADZUKI_API_KEY` |
| `agentrouter` | AgentRouter | 5 | `AGENTROUTER_API_KEY` |
| `aiand` | ai& | 12 | `AIAND_API_KEY` |
| `aigrow` | AIGROW | 9 | `AIGROW_API_KEY` |
| `aimlapi` | AI/ML API | 154 | `AIMLAPI_API_KEY` |
| `ainetcafe` | ainetcafe | 1 | `AINETCAFE_API_KEY` |
| `aipg` | AI Power Grid | 2 | `AIPG_API_KEY` |
| `ai-router` | AI-ROUTER | 5 | `AI_ROUTER_API_KEY` |
| `aistupidlevel` | AI Stupid Level | 10 | `AISTUPIDLEVEL_API_KEY` |
| `aixy` | Aixy | 13 | `AIXY_API_KEY` |
| `aki-io` | AKI.IO | 8 | `AKI_IO_API_KEY` |
| `alibaba` | Alibaba | 48 | `DASHSCOPE_API_KEY` |
| `alibaba-cn` | Alibaba (China) | 60 | `DASHSCOPE_API_KEY` |
| `amazon-bedrock` | Amazon Bedrock | 213 | `AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION, AWS_BEARER_TOKEN_BEDROCK` |
| `ambient` | Ambient | 9 | `AMBIENT_API_KEY` |
| `anonrouter` | AnonRouter | 3 | `ANONROUTER_API_KEY` |
| `anthropic` | Anthropic | 16 | `ANTHROPIC_API_KEY` |
| `anyapi` | AnyAPI | 30 | `ANYAPI_API_KEY` |
| `apiko` | APIKO | 3 | `APIKO_API_KEY` |
| `arcee` | Arcee | 11 | `ARCEE_API_KEY` |
| `augure` | Augure | 6 | `AUGURE_API_KEY` |
| `auriko` | Auriko | 15 | `AURIKO_API_KEY` |
| `autarcho` | Autarcho | 1 | `AUTARCHO_API_KEY` |
| `azure` | Azure | 101 | `AZURE_RESOURCE_NAME, AZURE_API_KEY` |
| `azure-cognitive-services` | Azure Cognitive Services | 101 | `AZURE_COGNITIVE_SERVICES_RESOURCE_NAME, AZURE_COGNITIVE_SERVICES_API_KEY` |
| `bailing` | Bailing | 5 | `BAILING_API_TOKEN` |
| `baseten` | Baseten | 19 | `BASETEN_API_KEY` |
| `bee` | Bee by HEOSSI | 6 | `BEE_API_KEY` |
| `berget` | Berget.AI | 4 | `BERGET_API_KEY` |
| `blueclaw` | Blue Claw | 1 | `BLUECLAW_API_KEY` |
| `boundless` | Boundless | 20 | `BOUNDLESS_API_KEY` |
| `bumo` | Bumo Router | 20 | `BUMO_API_KEY` |
| `byteplus` | BytePlus ModelArk | 14 | `BYTEPLUS_API_KEY` |
| `cedarllm` | CedarLLM | 1 | `CEDARLLM_API_KEY` |
| `cerebras` | Cerebras | 2 | `CEREBRAS_API_KEY` |
| `cheapaimodel` | cheapaimodel | 5 | `CHEAPAIMODEL_API_KEY` |
| `cheapest-token` | CheapestToken | 19 | `CHEAPEST_TOKEN_API_KEY` |
| `chutes` | Chutes | 27 | `CHUTES_API_KEY` |
| `claudinio` | Claudinio | 3 | `CLAUDINIO_API_KEY` |
| `cline-pass` | ClinePass | 19 | `CLINE_API_KEY` |
| `cloudcode` | CloudCode.ONE | 5 | `CLOUDCODE_API_KEY` |
| `cloudferro-sherlock` | CloudFerro Sherlock | 5 | `CLOUDFERRO_SHERLOCK_API_KEY` |
| `cloudflare-ai-gateway` | Cloudflare AI Gateway | 86 | `CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_GATEWAY_ID` |
| `cloudflare-workers-ai` | Cloudflare Workers AI | 18 | `CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_KEY` |
| `concentrate` | Concentrate | 160 | `CONCENTRATE_API_KEY` |
| `confidential-ai` | Confidential AI | 1 | `CONFIDENTIAL_API_KEY` |
| `coralbricks` | CoralBricks | 1 | `CORAL_API_KEY` |
| `crossmodel` | CrossModel | 76 | `CROSSMODEL_API_KEY` |
| `crusoe` | Crusoe | 14 | `CRUSOE_API_KEY` |
| `daoxe` | DaoXE | 9 | `DAOXE_API_KEY` |
| `databricks` | Databricks | 62 | `DATABRICKS_HOST, DATABRICKS_TOKEN` |
| `deepinfra` | Deep Infra | 80 | `DEEPINFRA_API_KEY` |
| `deepseek` | DeepSeek | 4 | `DEEPSEEK_API_KEY` |
| `digitalocean` | DigitalOcean | 87 | `DIGITALOCEAN_ACCESS_TOKEN` |
| `dinference` | DInference | 3 | `DINFERENCE_API_KEY` |
| `dothoosh` | DotHoosh | 16 | `DOTHOOSH_API_KEY` |
| `doubleword` | Doubleword | 18 | `DOUBLEWORD_API_KEY` |
| `drun` | D.Run (China) | 3 | `DRUN_API_KEY` |
| `ebcloud` | EBCloud | 4 | `EBCLOUD_API_KEY` |
| `echo` | Echo | 1 | `ECHO_API_KEY` |
| `engy` | engy | 11 | `ENGY_API_KEY` |
| `entrim` | Entrim | 4 | `ENTRIM_API_KEY` |
| `evroc` | evroc | 16 | `EVROC_API_KEY` |
| `ezkielyna` | Ezkielyna | 5 | `EZKIELYNA_API_KEY` |
| `fastrouter` | FastRouter | 51 | `FASTROUTER_API_KEY` |
| `fiftyx` | 50X | 1 | `FIFTYX_API_KEY` |
| `fireworks-ai` | Fireworks AI | 44 | `FIREWORKS_API_KEY` |
| `fortytwo` | Fortytwo | 2 | `FORTYTWO_API_KEY` |
| `freemodel` | FreeModel | 5 | `FREEMODEL_API_KEY` |
| `frequency` | Frequency | 1 | `FREQUENCY_API_KEY` |
| `friendli` | Friendli | 5 | `FRIENDLI_TOKEN` |
| `frogbot` | FrogBot | 46 | `FROGBOT_API_KEY` |
| `gisoo` | Gisoo | 16 | `GISOO_API_KEY` |
| `github-copilot` | GitHub Copilot | 33 | `COPILOT_GITHUB_TOKEN` |
| `gmicloud` | GMI Cloud | 17 | `GMICLOUD_API_KEY` |
| `google-vertex` | Vertex | 53 | `GOOGLE_VERTEX_PROJECT, GOOGLE_VERTEX_LOCATION, GOOGLE_APPLICATION_CREDENTIALS` |
| `google-vertex-anthropic` | Vertex (Anthropic) | 17 | `GOOGLE_VERTEX_PROJECT, GOOGLE_VERTEX_LOCATION, GOOGLE_APPLICATION_CREDENTIALS` |
| `graphn` | GraphN | 7 | `GRAPHN_API_KEY` |
| `greenpt` | GreenPT | 41 | `GREENPT_API_KEY` |
| `helicone` | Helicone | 89 | `HELICONE_API_KEY` |
| `hopper` | Hopper | 2 | `HOPPER_API_KEY` |
| `hostinger-router` | Hostinger Router | 7 | `HOSTINGER_ROUTER_API_KEY` |
| `hpc-ai` | HPC-AI | 6 | `HPC_AI_API_KEY` |
| `huawei-maas` | Huawei Cloud MAAS | 8 | `MAAS_API_KEY` |
| `hubris` | Hubris | 16 | `HUBRIS_API_KEY` |
| `huggingface` | Hugging Face | 106 | `HF_TOKEN` |
| `humain` | HUMAIN | 2 | `HUMAIN_API_KEY` |
| `hyper` | Charm Hyper | 20 | `HYPER_API_KEY` |
| `impossibl` | Impossibl | 67 | `IMPOSSIBL_API_KEY` |
| `inception` | Inception | 4 | `INCEPTION_API_KEY` |
| `inceptron` | Inceptron | 6 | `INCEPTRON_API_KEY` |
| `inco` | Inco | 3 | `INCO_API_KEY` |
| `infer` | Infer by Flow7 | 10 | `INFER_API_KEY` |
| `inference` | Inference | 3 | `INFERENCE_API_KEY` |
| `inferenceapis` | Inference APIs | 11 | `INFERENCEAPIS_API_KEY` |
| `inference-coop` | Inference Cooperative | 8 | `INFERENCE_COOP_API_KEY` |
| `inferris` | Inferris | 4 | `INFERRIS_API_KEY` |
| `infersia` | Infersia | 6 | `INFERSIA_API_KEY` |
| `io-net` | IO.NET | 11 | `IOINTELLIGENCE_API_KEY` |
| `isoquant` | Isoquant | 2 | `ISOQUANT_API_KEY` |
| `iteracompute` | IteraCompute | 22 | `ITERACOMPUTE_API_KEY` |
| `jalapeno` | Jalapeno Cloud | 17 | `JALAPENO_API_KEY` |
| `jiekou` | Jiekou.AI | 38 | `JIEKOU_API_KEY` |
| `joingonka` | JoinGonka | 3 | `JOINGONKA_API_KEY` |
| `jzstoken` | JZSTOKEN | 22 | `JZSTOKEN_API_KEY` |
| `keln` | Keln | 13 | `KELN_API_KEY` |
| `kimchi` | Kimchi Inference | 12 | `KIMCHI_API_KEY` |
| `kitani` | Kitani | 9 | `KITANI_API_KEY` |
| `klavo` | Klavo AI | 10 | `KLAVO_API_KEY` |
| `klokintegration` | klokintegration.se | 3 | `KLOKINTEGRATION_API_KEY` |
| `korouter` | KoRouter | 19 | `KOROUTER_API_KEY` |
| `kosmik` | Kosmik Compute | 1 | `KOSMIK_API_KEY` |
| `kunavo` | Kunavo | 19 | `KUNAVO_API_KEY` |
| `liquid` | Liquid Inference | 8 | `LIQUID_API_KEY` |
| `lithosai` | LithosAI | 3 | `LITHOSAI_API_KEY` |
| `llmtr` | LLMTR | 23 | `LLMTR_API_KEY` |
| `logits` | Logits | 2 | `LOGITS_API_KEY` |
| `longcat` | LongCat | 2 | `LONGCAT_API_KEY` |
| `lowrouter` | LowRouter | 45 | `LOWROUTER_API_KEY` |
| `lucidquery` | LucidQuery | 4 | `LUCIDQUERY_API_KEY` |
| `lyceum` | Lyceum | 9 | `LYCEUM_API_KEY` |
| `mallard` | Mallard AI | 1 | `MALLARD_API_KEY` |
| `melious` | Melious | 8 | `MELIOUS_API_KEY` |
| `meragpt` | meraGPT | 1 | `MERAGPT_API_KEY` |
| `meta` | Meta | 7 | `META_MODEL_API_KEY` |
| `minimax` | MiniMax (minimax.io) | 9 | `MINIMAX_API_KEY` |
| `minimax-cn` | MiniMax (minimax.cn) | 9 | `MINIMAX_API_KEY` |
| `mistral` | Mistral | 25 | `MISTRAL_API_KEY` |
| `mixlayer` | Mixlayer | 5 | `MIXLAYER_API_KEY` |
| `moark` | Moark | 8 | `MOARK_API_KEY` |
| `modal` | Modal | 10 | `MODAL_PROXY_TOKEN` |
| `modelis` | Modelis | 9 | `MODELIS_API_KEY` |
| `model-oracle-ai` | Model Oracle AI | 14 | `MODEL_ORACLE_API_KEY` |
| `modular` | Modular | 8 | `MODULAR_API_KEY` |
| `moneo` | Moneo | 9 | `MONEO_API_KEY` |
| `moonshotai` | Moonshot AI | 6 | `MOONSHOT_API_KEY` |
| `moonshotai-cn` | Moonshot AI (China) | 6 | `MOONSHOT_API_KEY` |
| `morph` | Morph | 14 | `MORPH_API_KEY` |
| `munito` | Munito AI | 5 | `MUNITO_API_KEY` |
| `munito-eu` | Munito AI (EU) | 4 | `MUNITO_API_KEY` |
| `nearai` | NEAR AI Cloud | 61 | `NEARAI_API_KEY` |
| `nebius` | Nebius Token Factory | 25 | `NEBIUS_API_KEY` |
| `neon` | Neon | 57 | `NEON_AI_GATEWAY_BASE_URL, NEON_AI_GATEWAY_TOKEN` |
| `neosmith` | NeoSmith | 4 | `NEOSMITH_API_KEY` |
| `neuralwatt` | Neuralwatt | 23 | `NEURALWATT_API_KEY` |
| `nodecode` | Nodecode | 1 | `NODECODE_API_KEY` |
| `nokeep` | nokeep | 3 | `NOKEEP_API_KEY` |
| `novita-ai` | Novita AI | 73 | `NOVITA_API_KEY` |
| `oathbreaker` | Oathbreaker AI | 5 | `OATHBREAKER_API_KEY` |
| `oci` | OCI Generative AI | 10 | `OCI_GENAI_API_KEY` |
| `ofox` | Ofox | 102 | `OFOX_API_KEY` |
| `ollama-cloud` | Ollama Cloud | 30 | `OLLAMA_API_KEY` |
| `openai` | OpenAI | 43 | `OPENAI_API_KEY` |
| `openreason` | OpenReason | 3 | `OPENREASON_API_KEY` |
| `opper` | Opper | 54 | `OPPER_API_KEY` |
| `outerlabs` | Outer Labs | 18 | `OUTERLABS_API_KEY` |
| `paraloncloud` | ParalonCloud | 1 | `PARALONCLOUD_API_KEY` |
| `pareto` | Pareto Inference | 2 | `PARETO_API_KEY` |
| `perplexity` | Perplexity | 4 | `PERPLEXITY_API_KEY` |
| `perplexity-agent` | Perplexity Agent | 52 | `PERPLEXITY_API_KEY` |
| `phala` | Phala | 19 | `PHALA_AI_API_KEY` |
| `phase` | Phase Router | 2 | `PHASE_API_KEY` |
| `pioneer` | Pioneer | 12 | `PIONEER_API_KEY` |
| `powerspring` | Powerspring | 7 | `POWERSPRING_API_KEY` |
| `primalabs` | PrimaLabs | 6 | `PRIMALABS_API_KEY` |
| `prime` | Prime Inference | 76 | `PRIME_API_KEY` |
| `privatemode-ai` | Privatemode | 9 | `PRIVATEMODE_API_KEY` |
| `proxystacks` | ProxyStacks Relay | 4 | `RELAY_API_KEY` |
| `qihang-ai` | QiHang | 5 | `QIHANG_API_KEY` |
| `rayline` | Rayline | 2 | `RAYLINE_API_KEY` |
| `refuseless` | Refuseless | 5 | `REFUSELESS_API_KEY` |
| `routing-run` | routing.run | 3 | `ROUTING_RUN_API_KEY` |
| `ruapi` | RuAPI | 10 | `RUAPI_API_KEY` |
| `runcrate` | Runcrate | 11 | `RUNCRATE_API_KEY` |
| `runinfra` | RunInfra | 9 | `RUNINFRA_GATEWAY_KEY` |
| `sagg` | SAGG | 1 | `SAGG_API_KEY` |
| `sakana` | Sakana AI | 4 | `SAKANA_API_KEY` |
| `salad-cloud` | SaladCloud AI Gateway | 1 | `SALAD_CLOUD_API_KEY` |
| `sambanova` | SambaNova | 4 | `SAMBANOVA_API_KEY` |
| `sandbase` | SandBase | 10 | `SANDBASE_API_KEY` |
| `sap-ai-core` | SAP AI Core | 44 | `AICORE_SERVICE_KEY` |
| `sarvam` | Sarvam AI | 7 | `SARVAM_API_KEY` |
| `scaleway` | Scaleway | 17 | `SCALEWAY_API_KEY` |
| `scx-ai` | SCX.ai | 12 | `SCX_API_KEY` |
| `siliconflow` | SiliconFlow | 57 | `SILICONFLOW_API_KEY` |
| `snowflake-cortex` | Snowflake Cortex | 25 | `SNOWFLAKE_ACCOUNT, SNOWFLAKE_CORTEX_PAT` |
| `sokkan` | SOKKAN Router | 4 | `SOKKAN_API_KEY` |
| `sparrowcodes` | SparrowCodes | 19 | `SPARROWCODES_API_KEY` |
| `stackit` | STACKIT | 7 | `STACKIT_API_KEY` |
| `standardcompute` | Standard Compute | 36 | `STANDARDCOMPUTE_API_KEY` |
| `steadyrouter` | SteadyRouter | 20 | `STEADYROUTER_API_KEY` |
| `stepfun` | StepFun (China) | 10 | `STEPFUN_API_KEY` |
| `stepfun-ai` | StepFun (Global) | 9 | `STEPFUN_API_KEY` |
| `stepfun-ai-step-plan` | StepFun Step Plan (Global) | 5 | `STEPFUN_API_KEY` |
| `stepfun-step-plan` | StepFun Step Plan (China) | 7 | `STEPFUN_API_KEY` |
| `stepping-stone` | stepping stone AG | 15 | `STONEY_API_KEY` |
| `subconscious` | Subconscious | 2 | `SUBCONSCIOUS_API_KEY` |
| `submodel` | submodel | 9 | `SUBMODEL_INSTAGEN_ACCESS_KEY` |
| `subq` | SubQ | 1 | `SUBQ_API_KEY` |
| `superbot-gg` | superbot | 2 | `SUPERBOT_API_KEY` |
| `synthetic` | Synthetic | 7 | `SYNTHETIC_API_KEY` |
| `synthorai` | Synthorai | 12 | `SYNTHORAI_API_KEY` |
| `teamorouter` | TeamoRouter | 10 | `TEAMOROUTER_API_KEY` |
| `teapot-router` | Teapot Router | 7 | `TEAPOT_ROUTER_API_KEY` |
| `tencent-tokenhub` | Tencent TokenHub | 33 | `TENCENT_TOKENHUB_API_KEY` |
| `tencent-token-plan` | Tencent Token Plan | 24 | `TENCENT_TOKEN_PLAN_API_KEY` |
| `tencent-token-plan-intl` | Tencent Token Plan (International) | 13 | `TENCENT_TOKEN_PLAN_API_KEY` |
| `tensorx` | TensorX | 25 | `TENSORX_API_KEY` |
| `tenstorrent` | Tenstorrent | 4 | `TENSTORRENT_API_KEY` |
| `the-grid-ai` | The Grid AI | 17 | `THEGRID_API_KEY` |
| `therouter` | TheRouter | 1 | `THEROUTER_API_KEY` |
| `thinkingmachines` | Thinking Machines | 40 | `TINKER_API_KEY` |
| `tinfoil` | Tinfoil | 9 | `TINFOIL_API_KEY` |
| `toapis` | ToAPIs | 3 | `TOAPIS_API_KEY` |
| `togetherai` | Together AI | 27 | `TOGETHER_API_KEY` |
| `tokengo` | TokenGo | 13 | `TOKENGO_API_KEY` |
| `tokenify` | Tokenify | 5 | `TOKENIFY_API_KEY` |
| `tokenlab` | TokenLab | 1 | `TOKENLAB_API_KEY` |
| `tokenwatt` | TokenWatt | 1 | `TOKENWATT_API_KEY` |
| `trustedrouter` | TrustedRouter | 7 | `TRUSTEDROUTER_API_KEY` |
| `trustedtokens` | TrustedTokens | 10 | `TRUSTEDTOKENS_API_KEY` |
| `umans-ai` | Umans AI | 9 | `UMANS_AI_API_KEY` |
| `unbiased` | Pareto by Unbiased | 1 | `UNBIASED_API_KEY` |
| `uncensuredai` | UncensuredAI | 3 | `UNCENSURED_API_KEY` |
| `unrestricted` | Unrestricted | 3 | `UNRESTRICTED_API_KEY` |
| `uplinkswitch` | UplinkSwitch | 12 | `UPLINKSWITCH_API_KEY` |
| `upstage` | Upstage | 2 | `UPSTAGE_API_KEY` |
| `vancine` | Vancine | 8 | `VANCINE_API_KEY` |
| `venice` | Venice AI | 128 | `VENICE_API_KEY` |
| `verda` | Verda | 2 | `VERDA_INFERENCE_API_KEY` |
| `vispark` | Vispark | 3 | `VISPARK_LAB_API_KEY` |
| `vivgrid` | Vivgrid | 33 | `VIVGRID_API_KEY` |
| `volcengine` | Volcengine Ark | 19 | `ARK_API_KEY` |
| `vultr` | Vultr | 9 | `VULTR_API_KEY` |
| `wafer.ai` | Wafer | 11 | `WAFER_API_KEY` |
| `wallaby` | Wallaby | 3 | `WALLABY_API_KEY` |
| `wally` | Wally | 9 | `WALLY_API_KEY` |
| `wandb` | CoreWeave | 24 | `WANDB_API_KEY` |
| `watsonx` | watsonx.ai | 5 | `WATSONX_AI_APIKEY, WATSONX_AI_PROJECT_ID` |
| `watt` | Watt Cloud | 18 | `WATT_API_KEY` |
| `xai` | xAI | 11 | `XAI_API_KEY` |
| `xiaomi` | Xiaomi | 3 | `XIAOMI_API_KEY` |
| `xpersona` | Xpersona | 13 | `XPERSONA_API_KEY` |
| `xxapi` | xxapi | 16 | `XXAPI_API_KEY` |
| `zenifra` | Zenifra | 13 | `ZENIFRA_AI_API_KEY, ZENIFRA_AI_KEY` |
| `zerogpu` | ZeroGPU | 9 | `ZEROGPU_API_KEY` |
| `zro` | Zro | 5 | `ZRO_API_KEY` |
