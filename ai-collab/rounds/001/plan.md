# Round 001 Plan — OpenCode Free Factory v2 (Clean Cloud-Only Edition)

## Goal
Replace the broken 3-plugin / 11-provider v1 baseline with a verified, zero-paid-spend, 4-provider cloud setup (`opencode` free + `openrouter/*:free` + `google/*` + `github-copilot/*` Tier 4 safety net; zero Ollama/local models) backed by working PowerShell scripts and a quota-efficient agent loop.

## User-Locked Decisions
1. **Public GitHub repo (`AhmedYakout28/opencode-free-factory`)** with strict exclusion of `service.json`, logs, state files, and `.env*`.
2. **Keep `github-copilot/*`** in the fallback chain as Tier 4 safety net (after `opencode/*-free` -> `openrouter/*:free` -> `google/*`), prioritizing lightweight/fast Copilot models (`gpt-5.4-nano`, `mai-code-2-flash`, `gemini-3.8-flash`, `gpt-5.3-codex`) that actually exist in `opencode-cli.exe models --standalone`.
3. **Remove `ollama/*` (and `lmstudio/*`, `vllm/*`) completely** from OpenCode agent configurations and scripts due to GTX 1650 (4 GB VRAM) + 16 GB RAM limits.

## Planned Stage B Changes (Pending ChatGPT Review)

### 1. Simplify Plugins (`opencode.json` & removals)
- Keep **only** `opencode-runtime-fallback` in `opencode.json` plugins (remove `opencode-model-router` and local `free-model-router.ts` to eliminate competing routers, paid `advisory` presets, and the `big-pickle` / `zdrBlock` contradiction).
- Remove `opencode-model-router.overrides.jsonc`, `free-model-router.json`, `plugins/free-model-router.ts`, and `commands/free.md`.
- Reduce `max_fallback_attempts` in `opencode-fallback.jsonc` from `15` to `5` (`cooldown_seconds: 180`).

### 2. Catalog-Verified Model Assignments (`agents/*.md` & `opencode-fallback.jsonc`)
Every model ID must exist verbatim in `opencode-cli.exe models --standalone`:
- **Primary Agent Models** (cross-family diversity):
  - `maestro`: `opencode/deepseek-v4.1-flash-free#high`
  - `planner`: `opencode/nemotron-3.5-super-vl-free#high`
  - `critic`: `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` (independent high-capacity critic)
  - `executor`: `opencode/flint-40b-free#high`
  - `verifier`: `opencode/mimo-v2.6-flash-free`
- **Per-Agent 5-Step Fallback Chains** (Tier 1 -> Tier 4):
  - Tier 1 (`opencode/*-free`): `deepseek-v4.1-flash-free`, `flint-40b-free`, `nemotron-3.5-super-vl-free`, `mimo-v2.6-flash-free`, `hy4-flash-free`, `iceman-free`
  - Tier 2 (`openrouter/*:free` strictly matching `:free$`): `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free`, `openrouter/nvidia/nemotron-3.5-super-vl:free`, `openrouter/google/gemma-4-31b-it:free`, `openrouter/recursive/flint-v1.1:free`
  - Tier 3 (`google/*`): `google/gemini-3.8-flash`, `google/gemini-3.5-flash-lite`
  - Tier 4 (`github-copilot/*` safety net): `github-copilot/gpt-5.4-nano`, `github-copilot/mai-code-2-flash`, `github-copilot/gemini-3.8-flash`, `github-copilot/gpt-5.3-codex`
- **Hard Bans**: Zero `openrouter/anthropic/*` or non-`:free` OpenRouter models, zero direct `anthropic/*` / `openai/*`, zero unconnected providers (`groq`, `requesty`, `unorouter`, `kilo`, `nvidia`, `cloudflare`), and zero `ollama/*` / `lmstudio/*` / `vllm/*`.

### 3. Quota-Conscious `agents/maestro.md` Loop
- Preserve strict `edit: deny` permissions on `maestro`, `planner`, `critic`, `verifier` and disk checkpoints (`.opencode/work/<slug>/STATE.md`) for `/resume`.
- Streamline debate from "at least 2 rounds" to **1 mandatory critique round** (`planner` -> `critic` critique -> `planner` final plan; run a 2nd critique only if `critic` returns `REVISE`).
- After `executor` + `verifier`, run **1 post-phase review** by `critic` (instead of dual `critic` + `planner` calls) to cut per-task request volume by ~60% and protect daily free quotas.

### 4. Fixed & Validated PowerShell Workflow (`workflow/`)
- **`workflow/common.ps1`**: Shared helpers `Resolve-OpenCodeCli` (locates `opencode-cli.exe` across Desktop/LocalAppData or `PATH`), `Get-AgentFrontmatterModel`, `Set-AgentFrontmatterModel` (preserves CRLF/LF and YAML structure), `Get-LiveCatalogModels` (parses `opencode-cli.exe models --standalone`), and `Test-IsAllowedFreeModel`.
- **`workflow/switch-models.ps1`**:
  - `-List` reads frontmatter from `agents/*.md` and shows `opencode-fallback.jsonc` chain lengths.
  - `-Agent <name> -Model <id>` updates `agents/<name>.md` frontmatter directly (never writes `$cfg.agent`), validating against live `opencode-cli.exe models --standalone` and blocking paid/non-free IDs.
  - `-Preset <free-plus-copilot | strict-free-no-copilot>` rewrites global & per-agent fallback chains in `opencode-fallback.jsonc` (allowing instant toggling of Copilot fallback).
- **`workflow/start-factory.ps1`**:
  - Uses `Resolve-OpenCodeCli`, reads frontmatter models, checks Google AI Studio via `x-goog-api-key` header (not `Authorization: Bearer`), removes Ollama and `-LocalOnly`, and prints clear non-ZDR notice (`strict-free`, not ZDR).
- **`workflow/health-check.ps1`**:
  - Removes broken `$cfg.providers -and $cfg.agent` and `'100% GPU'` checks.
  - Validates JSON/JSONC syntax, `Resolve-OpenCodeCli` reachability, every primary + fallback model against live `opencode-cli.exe models --standalone`, absence of paid patterns (`^openrouter/(?!.+:free$)`, `^anthropic/`, `^openai/`), presence of `service.json` in `.gitignore`, and provider auth status (`opencode-cli.exe auth list`).
- **`workflow/deploy.ps1`**: Safely backs up `~/.config/opencode` (preserving `service.json` and `node_modules/`) and deploys validated repo configs + agents + commands + workflow scripts.
- **Remove `workflow/setup-local-models.ps1`**, update `workflow/README.md` honestly (documenting `strict-free` cloud retention caveats rather than claiming ZDR).

## Acceptance Criteria & Verification Tests (Stage B)
1. `.\workflow\health-check.ps1` exits `0` with all assertions passing against real `opencode-cli.exe v2.4.4`.
2. `.\workflow\switch-models.ps1 -Agent executor -Model opencode/deepseek-v4.1-flash-free` updates `agents/executor.md` frontmatter cleanly (then restores `opencode/flint-40b-free#high`); testing a non-existent or paid model ID exits non-zero without modifying files.
3. `.\workflow\switch-models.ps1 -Preset strict-free-no-copilot` removes all `github-copilot/*` entries, and `-Preset free-plus-copilot` restores them; verified by `health-check.ps1`.
4. Repo-wide regex check confirms zero `service.json`, zero API keys, zero `ollama/`, and zero paid `openrouter/` models without `:free`.

## Risks & Open Questions for ChatGPT Reviewer
1. **`#high` effort suffix & `opencode-runtime-fallback` matching**: In `opencode-fallback.log` (line 9–12), `opencode/nemotron-3.5-super-vl-free` matched fallback; when primary has `#high` (e.g. `opencode/deepseek-v4.1-flash-free#high`), does `opencode-runtime-fallback` (`0.3.1`) compare stripped IDs cleanly or could a `#high` primary fall back to the same base model without `#high`?
2. **Primary placement of `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` on `critic`**: OpenRouter `:free` allows 50 requests/day (without $10 lifetime credit). Should `critic` start on `openrouter/...:free` for maximum cross-family strength, or start on `opencode/nemotron-3.5-super-vl-free` / `opencode/iceman-free` with `openrouter/...:free` in Tier 2 fallback?
3. **Copilot quota safety**: Among verified `github-copilot/*` models (`gpt-5.4-nano`, `mai-code-2-flash`, `gemini-3.8-flash`, `gpt-5.3-codex`), which ones are safest as Tier 4 fallbacks to avoid burning premium Copilot requests?
4. **Windows PowerShell 5.1 compatibility**: Any edge cases with `ConvertFrom-Json` comment stripping on JSONC or UTF-8 BOM / CRLF preservation when updating `agents/*.md` frontmatter?
