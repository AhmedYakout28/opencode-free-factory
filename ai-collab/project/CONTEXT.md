# Project Context (`opencode-free-factory`)

> All facts below were directly verified from the host machine and extracted v1 baseline files (`main` @ `79208d4`) on **2026-12-04**. Unverified items are explicitly marked `UNVERIFIED`.

## 1. Host Environment & OpenCode Runtime
- **OS & Hardware**: Windows 10/11 x64 (`OS=Windows/10.0.26300`), Intel Core i5-10400F, 16 GB RAM, NVIDIA GTX 1650 (4 GB VRAM).
- **OpenCode CLI**: `opencode v2.4.4` installed at:
  - `C:\Users\Administrator\AppData\Roaming\ai.opencode.desktop\cli\2.4.4-x64\opencode-cli.exe`
  - `C:\Users\Administrator\AppData\Local\OpenCode\opencode-cli.exe`
  - **Important**: `opencode` is **not** on `PATH` by default (`opencode` command fails with `CommandNotFoundException`), and the binary filename is `opencode-cli.exe`.
- **Live Config Directory**: `C:\Users\Administrator\.config\opencode`
  - Contains `service.json` (64-byte local background daemon credential/config file — must remain locally on disk for OpenCode Desktop/CLI, and must strictly stay out of git/zips via `.gitignore`).
  - Installed npm plugins in `~/.config/opencode`: `opencode-model-router` (`2.13.2`), `opencode-runtime-fallback` (`0.3.1`), plus local TypeScript plugin `plugins/free-model-router.ts`.

## 2. Connected Providers (`opencode-cli.exe auth list`)
1. `opencode` (built-in free tier — 10 models active without separate auth entry)
2. `OpenRouter` (`API key stored`)
3. `Google` (`API key stored`)
4. `GitHub Copilot` (`OAuth stored`)

*(Providers referenced in v1 configs that have NO credentials stored: `groq`, `requesty`, `unorouter`, `kilo`, `nvidia`, `cloudflare`.)*

## 3. Verified Live Model Catalog (`opencode-cli.exe models --standalone` — 405 models total)
- **`opencode/*` (10 models)**:
  - `opencode/big-pickle`
  - `opencode/deepseek-v4.1-flash-free`
  - `opencode/flint-40b-free`
  - `opencode/hy4-flash-free`
  - `opencode/iceman-free`
  - `opencode/mimo-v2.6-flash-free`
  - `opencode/nemotron-3.5-lightning-free`
  - `opencode/nemotron-3.5-super-vl-free`
  - `opencode/seaglass-alpha-free`
  - `opencode/tidepool-alpha-free`
  - *Missing/removed vs v1 configs*: `opencode/glm-5.3-flash-free`, `opencode/beam-free`, `opencode/longcat-2.5-free`.
- **`openrouter/*:free` (11 models)**:
  - `openrouter/baidu/ernie-5.5-flash-preview:free`
  - `openrouter/google/gemma-4-26b-a4b-it:free`
  - `openrouter/google/gemma-4-31b-it:free`
  - `openrouter/liquid/lfm-3-1.7b:free`
  - `openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`
  - `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free`
  - `openrouter/nvidia/nemotron-3.5-lightning:free`
  - `openrouter/nvidia/nemotron-3.5-super-vl:free`
  - `openrouter/particle-ai/particle-1:free`
  - `openrouter/recursive/flint-v1.1:free`
  - `openrouter/scaledown/toolcall:free`
  - *Missing/removed vs v1 configs*: `openrouter/qwen/qwen3-coder:free`, `openrouter/meta-llama/llama-3.1-405b:free`, `openrouter/google/gemini-3.8-flash:free`, `openrouter/deepseek/deepseek-v4.1-flash:free`, `openrouter/zai/glm-5.3-flash:free`, `openrouter/mistralai/mistral-large:free`.
- **`google/*` (18 models, relevant subset)**:
  - `google/gemini-3.8-flash`, `google/gemini-3.6-flash`, `google/gemini-3.5-flash-lite`, `google/gemini-2.5-flash-lite`, `google/gemma-4-31b-it`, `google/gemma-4-26b-a4b-it` (plus preview/latest aliases).
  - *Missing vs v1*: `google/gemma-4-12b` does not exist.
- **`github-copilot/*` (33 models, relevant subset)**:
  - Lightweight/fast: `github-copilot/gpt-5.4-nano`, `github-copilot/mai-code-2-flash`, `github-copilot/gemini-3.8-flash`, `github-copilot/claude-haiku-5.5`, `github-copilot/claude-haiku-4.5`, `github-copilot/grok-4.5`, `github-copilot/gpt-5.3-codex`, `github-copilot/claude-sonnet-5.5`.
  - *Missing vs v1*: `github-copilot/claude-3.5-sonnet`, `github-copilot/gpt-4o`, `github-copilot/gemini-1.5-pro`.
- **Ollama (`ollama 0.33.3`)**: Running `ollama list` in a background shell failed to bind/start the desktop instance (`timed out waiting for server to start`). Model compatibility for 64K-context coding agents on GTX 1650 (4 GB VRAM) + 16 GB RAM is rejected by hardware constraints (`qwen3:4b` previously overflowed 4 GB VRAM even at `16K` context).

## 4. Verified v1 Baseline Defects (`main` @ `79208d4`)
1. **Unintended paid spend exposure**: `opencode-model-router.overrides.jsonc:19` sets `heavy` in `ultimate-free-factory` to `openrouter/anthropic/claude-3.5-haiku` (paid) with `enforcement.mode: "advisory"` (line 287); `opencode-fallback.jsonc` includes paid `github-copilot/claude-3.5-sonnet`, `openrouter/anthropic/claude-3.5-sonnet`, `anthropic/claude-3.5-sonnet`, and `anthropic/claude-3.5-haiku` across agent chains (lines 84–176) with `max_fallback_attempts: 15`.
2. **Self-contradicting ZDR router**: `free-model-router.json` assigns `opencode/big-pickle` as primary preference for `critic` (line 24) while blocking `"big-pickle"` in `zdrBlock` (line 60) under `"mode": "zdr-only"` (line 50). OpenCode docs also clarify that free subsidized models retain request data, so ZDR claims on free tiers are misleading.
3. **Broken PowerShell scripts**:
   - `workflow/health-check.ps1:46` checks `$cfg.providers -and $cfg.agent`, which always fails on the 186-byte `opencode.json` (which only has `$schema`, `model`, `plugins`), and line 77 requires `'100% GPU'` from `ollama ps`.
   - `workflow/switch-models.ps1:281` writes `$cfg.agent.$Agent.model = $Model` instead of updating `agents/*.md` frontmatter, line 134 reads nonexistent `$opencodeJson.providers`, and line 249 reads nonexistent `$fallback.fallback.global.$Preset`.
   - `workflow/start-factory.ps1:136` tests Google Gemini REST API using `Authorization: Bearer` instead of `x-goog-api-key`, line 170 reads `$cfg.agent.$a.model` instead of frontmatter, line 194 (`-LocalOnly`) fails to disable cloud fallback, and line 198 checks `Get-Command opencode` (not `opencode-cli.exe`).
4. **Quota burn in `agents/maestro.md`**: Step 2 mandates at least 2 debate rounds + Step 5 mandates dual post-phase reviews by `critic` and `planner`, causing excessive API calls per phase against OpenRouter's 50 req/day `:free` limit.
5. **Live model execution status**: Actual live chat completion across each free provider model via `opencode-cli.exe` is `UNVERIFIED` until runtime checks in Stage B.
