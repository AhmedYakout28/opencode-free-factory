# Round 002 Decision Log — Lean 3-Role Orch + `opencode-dcp` + Provider Interleaving

- **PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Date**: 2026-12-05
- **Plugins Verified Active (`opencode-cli.exe plugin list`)**:
  - `opencode-fallback 0.3.1 (opencode-runtime-fallback)`
  - `opencode.dcp 2.0.6 (opencode-dcp)`

---

## Architecture & Policy Decisions (Implemented)

1. **Lean 3-Role Crew (`maestro`, `executor`, `auditor`)**:
   - Combined `maestro` + `planner` into `agents/maestro.md` (`opencode/deepseek-v4.1-flash-free#high`, `edit: deny` outside `.opencode/work/**`, `shell: deny`).
   - Combined `critic` + `verifier` into `agents/auditor.md` (`opencode/iceman-free`, `edit: deny` outside `.opencode/work/**`, `PLAN_AUDIT` + `PHASE_AUDIT` modes with `git status` cleanliness gate).
   - Retired `agents/planner.md`, `agents/critic.md`, and `agents/verifier.md` cleanly from both repo (`git rm`) and live target (`deploy.ps1` backup + cleanup + `health-check.ps1` `02-ObsoleteV1Files`).
2. **Dynamic Context Pruning (`opencode-dcp@2.0.6`)**:
   - Installed via `opencode-cli.exe plugin add opencode-dcp`, configured in `opencode.json` with `allowSubAgents: true`, `maxContextLimit: "65%"`, `protectedFilePatterns: [".opencode/work/**"]`, and enabled `prune` permission on all 3 roles.
3. **The 3 Golden Rules Enforced**:
   - Adaptive Triage (`FAST-TRACK` vs `FULL-2-GATE`, max 1 plan audit + max 1 fix round per phase).
   - Artifact Size Caps (`01-plan.md <= 150 lines`, reports `<= 80-100 lines`).
   - Cross-family diversity enforced in `switch-models.ps1` + `health-check.ps1`, plus round-robin provider interleaving in `workflow/common.ps1` (`Build-ChainForPool`).

---

## Verbatim Verification Outputs (`2026-12-05`)

### 1. Health Check, Cross-Family Guard & `test-deploy.ps1`
```text
[FAIL] Cross-family diversity rule: 'executor' already uses 'opencode/flint-40b-free'. Pass -AllowSharedPrimary to override.
CROSS_FAMILY_GUARD_EXIT=1
```
```text
=== OPENCODE FREE FACTORY v2 HEALTH CHECK (C:\AIClipAgent\opencode-free-factory) ===
[PASS] 01-RequiredFiles: All 17 v2.1 files present.
[PASS] 02-ObsoleteV1Files: Zero obsolete v1 files found.
[PASS] 03-ConfigSyntaxAndPlugin: Valid JSON/JSONC; plugins=[opencode-runtime-fallback, opencode-dcp]; retry_on_errors=401,402,408,429,500,502,503,504,529
[PASS] 04-PresetAndGoogleGate: Preset 'free-plus-copilot' valid; zero unverified google/* routes.
[PASS] 05-StrictFreeContract: strict-free-no-copilot contract verified in allowlist.json (current preset: free-plus-copilot).
[PASS] 06-AllowlistCompliance: All 55 configured model references passed allowlist and cost_class checks.
[PASS] 07-ChainUniqueness: Cross-family primaries distinct, chains provider-interleaved, zero duplicate BaseIds or self-fallbacks.
[PASS] 08-FallbackReachability: max_fallback_attempts (10) >= max chain length (10 on 'global').
[PASS] 09-ForbiddenRuntimeScan: Scanned 11 runtime files; zero ollama/lmstudio/vllm/anthropic/big-pickle hits.
[PASS] 10-SecretAndGitHygiene: Git index and worktree clean: zero service.json, logs, state files, or token patterns.
[PASS] 11-OpenCodeCli: Resolved 'C:\Users\Administrator\AppData\Roaming\ai.opencode.desktop\cli\2.4.4-x64\opencode-cli.exe' (opencode v2.4.4).
[PASS] 12-LiveCatalogCheck: All 11 unique configured BaseIds verified present in live catalog (408 models).
[WARN] 12b-CatalogDrift: Upstream catalog drift detected (live count=408 sha=d55cc671320f; pinned count=409 sha=0e2f46f12cd4). Not a config failure.
SUMMARY: PASS=12 WARN=1 FAIL=0
```
- `workflow/test-deploy.ps1` exited `0` (verified `-WhatIf`, removal of retired `planner.md`/`critic.md`/`verifier.md`, restoration on `-Rollback latest`, `service.json` & `node_modules/` survival, `HOME` alignment, semantic CLI sort `2.10.0 > 2.9.9`, missing-source preflight abort, and `gho_` detection).

### 2. Live Deploy, Dashboard, Plugin List & Smoke Suite
```text
[PASS] Created backup snapshot 'C:\Users\Administrator\.config\opencode-backups\backup-20261205-030329-419' (17 existing files archived; service.json & node_modules/ untouched in place).
[PASS] Deployed 17 v2 files to 'C:\Users\Administrator\.config\opencode'.
[PASS] OpenCode background service reloaded cleanly (732ms).

=== LIVE SMOKE SUITE (CLI=...\opencode-cli.exe, ConfigRoot=C:\Users\Administrator\.config\opencode) ===
[PASS] agent=maestro   requested=opencode/deepseek-v4.1-flash-free#high     base=opencode/deepseek-v4.1-flash-free    exit=0 ms=1760 cost=0 reply=PONG
[PASS] agent=executor  requested=opencode/flint-40b-free#high               base=opencode/flint-40b-free              exit=0 ms=1955 cost=0 reply=PONG
[PASS] agent=auditor   requested=opencode/iceman-free                       base=opencode/iceman-free                 exit=0 ms=1992 cost=0 reply=PONG
[PASS] executor=opencode/flint-40b-free#high tools=[read:completed] ms=9454 cost=0 reply=FACTORY_TOOL_OK_2026
[PASS] Controlled trigger 'opencode/tidepool-alpha-free' errored (cli_exit=1) and fell back cleanly (ms=8140, cost=0, reply=FALLBACK_OK)
       LOG: [2026-12-05T01:03:54.010Z] [INFO] [opencode-fallback] [pid=8044] Planned fallback for session ses_dbc456179ffeHq2lOICC9hi0iU: opencode/tidepool-alpha-free -> opencode/nemotron-3.5-lightning-free (will be attempt 1)
       LOG: [2026-12-05T01:03:54.032Z] [INFO] [opencode-fallback] [pid=8044] V2 fallback dispatched {"sessionID":"ses_dbc456179ffeHq2lOICC9hi0iU","from":"opencode/tidepool-alpha-free","model":"opencode/nemotron-3.5-lightning-free"}

[PASS] All live smoke, tool-call, and fallback probes succeeded at cost=0.

=== LIVE AGENTS & PLUGINS ===
ID                 VERSION  SOURCE
opencode-fallback  0.3.1    opencode-runtime-fallback
opencode.dcp       2.0.6    opencode-dcp
Name: auditor.md, executor.md, maestro.md
```


---

## Round 002 Patch — 5 Codex Review Findings Resolved (`5 / 5 ACCEPTED`) + Dynamic Provider Sync

| ID | Finding Summary | Decision | 1-Line Reason & Implementation |
|---|---|---|---|
| **P1 #1** | Copilot entitlement does not guarantee zero AI Credits overage billing | **ACCEPTED** | Switched default `active_preset` to `strict-free-no-copilot`; gated `copilot_entitlement` behind `OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true` (`$0` stop-usage budget), emitted `[WARN] 04b-AccountBillingUnverifiable`, and added negative/positive test in `test-deploy.ps1`. |
| **P1 #2** | Cross-provider fallback (`opencode -> openrouter`) not smoke-tested | **ACCEPTED** | Added Stages `[4/5]` & `[5/5]` in `workflow/smoke-test.ps1` proving live dispatch from `opencode/tidepool-alpha-free` to `openrouter/nvidia/nemotron-3.5-super-vl:free` (`CROSS_OK`, `cost=0`) and multi-hop skip of unavailable Copilot to `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free` (`MULTIHOP_OK`, `cost=0`); documented Copilot live status as `UNVERIFIED` unless opted in. |
| **P2 #3** | Chain interleaving check verified only first pair `(0,1)` | **ACCEPTED** | Added `Test-RoundRobinProviderOrder` in `workflow/common.ps1` checking every index of global and per-agent chains in `health-check.ps1`, plus a regression test at index 3 in `test-deploy.ps1`. |
| **P2 #4** | Secret scan skipped silently when `git` is unavailable | **ACCEPTED** | Updated `health-check.ps1` Check `10-SecretAndGitHygiene` to fail closed if `.git` exists and `git` is missing or `git ls-files` fails, verified by stripped-`PATH` test in `test-deploy.ps1`. |
| **P2 #5** | No automated Windows CI | **ACCEPTED** | Added `.github/workflows/ci.yml` on `windows-latest` using Windows PowerShell 5.1 running `health-check.ps1 -OfflineCatalogOnly` and `test-deploy.ps1` with zero credentials. |

### User Expansion Added
- Created `workflow/sync-providers.ps1` (auto-discovers newly connected `$0/0` tool-call providers via `models.json` + live `models --standalone`, optional `-ProbeLive`, updates `allowlist.json` and rebuilds round-robin chains) and `workflow/PROVIDERS-CATALOG.md` (covering all **327** OpenCode v2.4.4 providers).

---

## Verbatim Verification Outputs (Round 002 Patch)

### 1. `workflow/health-check.ps1` (`strict-free-no-copilot` Default)
```text
=== OPENCODE FREE FACTORY v2 HEALTH CHECK (C:\AIClipAgent\opencode-free-factory) ===
[PASS] 01-RequiredFiles: All 19 v2.1 files present.
[PASS] 02-ObsoleteV1Files: Zero obsolete v1 files found.
[PASS] 03-ConfigSyntaxAndPlugin: Valid JSON/JSONC; plugins=[opencode-runtime-fallback, opencode-dcp]; retry_on_errors=401,402,408,429,500,502,503,504,529
[PASS] 04-PresetAndBillingGates: Preset 'strict-free-no-copilot' valid (zero gated Copilot/Google routes).
[PASS] 05-StrictFreeContract: strict-free-no-copilot active: zero github-copilot/* and zero google/* entries verified.
[PASS] 06-AllowlistCompliance: All 55 configured model references passed allowlist and cost_class checks.
[PASS] 07-ChainUniqueness: Cross-family primaries distinct, chains provider-interleaved, zero duplicate BaseIds or self-fallbacks.
[PASS] 08-FallbackReachability: max_fallback_attempts (10) >= max chain length (10 on 'global').
[PASS] 09-ForbiddenRuntimeScan: Scanned 12 runtime files; zero ollama/lmstudio/vllm/anthropic/big-pickle hits.
[PASS] 10-SecretAndGitHygiene: Git index and worktree clean: zero service.json, logs, state files, or token patterns.
[PASS] 11-OpenCodeCli: Resolved 'C:\Users\Administrator\AppData\Roaming\ai.opencode.desktop\cli\2.4.4-x64\opencode-cli.exe' (opencode v2.4.4).
[PASS] 12-LiveCatalogCheck: All 11 unique configured BaseIds verified present in live catalog (408 models).
[PASS] 12b-CatalogDrift: Live catalog matches pinned snapshot (408 models).

SUMMARY: PASS=13 WARN=0 FAIL=0
```

### 2. `workflow/test-deploy.ps1` (11 Regression Assertion Groups)
```text
[PASS] free-plus-copilot fails closed when OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED is unset
[PASS] free-plus-copilot succeeds when OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true
[PASS] health-check.ps1 emits 04b-AccountBillingUnverifiable WARN when Copilot gate is active
[PASS] health-check.ps1 rejects misordered later segment at index 3
[PASS] health-check.ps1 fails closed when git executable is missing

[PASS] All 11 isolated deploy, rollback, HOME, semver, preflight, secret, billing-gate, interleaving, and missing-git assertions succeeded.
```

### 3. Live 5-Stage Cross-Provider Smoke Suite (`workflow/smoke-test.ps1`)
```text
[1/5] Primary Agent Completion Probes (bounded 1-word prompt):
[PASS] agent=maestro   requested=opencode/deepseek-v4.1-flash-free#high     base=opencode/deepseek-v4.1-flash-free    exit=0 ms=2058 cost=0 reply=PONG
[PASS] agent=executor  requested=opencode/flint-40b-free#high               base=opencode/flint-40b-free              exit=0 ms=1230 cost=0 reply=PONG
[PASS] agent=auditor   requested=opencode/iceman-free                       base=opencode/iceman-free                 exit=0 ms=2096 cost=0 reply=PONG

[2/5] Executor Read-Only Tool-Call Probe:
[PASS] executor=opencode/flint-40b-free#high tools=[read:completed] ms=3300 cost=0 reply=FACTORY_TOOL_OK_2026

[3/5] Same-Provider Status-Only retry_on_errors Fallback Probe:
[PASS] requested=opencode/tidepool-alpha-free -> selected=opencode/nemotron-3.5-lightning-free cli_exit=1 ms=10855 cost=0 reply=FALLBACK_OK
       LOG: [2026-12-05T01:42:49.643Z] [INFO] [opencode-fallback] [pid=8044] Planned fallback for session ses_dbc21be07ffeiHOWdvwyWASpLK: opencode/tidepool-alpha-free -> opencode/nemotron-3.5-lightning-free (will be attempt 1)
       LOG: [2026-12-05T01:42:49.666Z] [INFO] [opencode-fallback] [pid=8044] V2 fallback dispatched {"sessionID":"ses_dbc21be07ffeiHOWdvwyWASpLK","from":"opencode/tidepool-alpha-free","model":"opencode/nemotron-3.5-lightning-free"}

[4/5] Cross-Provider Fallback Probe (opencode -> openrouter/*:free):
[PASS] requested_provider=opencode requested_model=opencode/tidepool-alpha-free -> selected_provider=openrouter selected_model=openrouter/nvidia/nemotron-3.5-super-vl:free zero_billing=True cli_exit=1 ms=2079 cost=0 reply=CROSS_OK
       LOG: [2026-12-05T01:43:01.023Z] [INFO] [opencode-fallback] [pid=8044] Planned fallback for session ses_dbc21918affeR4f47ryQDzXsQ0: opencode/tidepool-alpha-free -> openrouter/nvidia/nemotron-3.5-super-vl:free (will be attempt 1)
       LOG: [2026-12-05T01:43:01.046Z] [INFO] [opencode-fallback] [pid=8044] V2 fallback dispatched {"sessionID":"ses_dbc21918affeR4f47ryQDzXsQ0","from":"opencode/tidepool-alpha-free","model":"openrouter/nvidia/nemotron-3.5-super-vl:free"}

[5/5] Multi-Hop Chain (Unavailable/429 Simulation -> Zero-Billing OpenRouter) & Copilot Gate:
[PASS] requested_provider=opencode -> final_provider=openrouter final_model=openrouter/nvidia/nemotron-3-ultra-550b-a55b:free cli_exit=1 ms=3332 cost=0 reply=MULTIHOP_OK
       LOG: [2026-12-05T01:43:03.677Z] [INFO] [opencode-fallback] [pid=8044] Planned fallback for session ses_dbc218710ffeI6SJndk5x797oh: opencode/tidepool-alpha-free -> openrouter/nvidia/nemotron-3-ultra-550b-a55b:free (will be attempt 1)
       LOG: [2026-12-05T01:43:03.699Z] [INFO] [opencode-fallback] [pid=8044] V2 fallback dispatched {"sessionID":"ses_dbc218710ffeI6SJndk5x797oh","from":"opencode/tidepool-alpha-free","model":"openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"}
[INFO] github-copilot/* live completion UNVERIFIED by design (default preset strict-free-no-copilot disables Copilot; set OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true with $0 stop-usage budget to test).

[PASS] All live primary, tool-call, status-only, and cross-provider smoke probes succeeded at cost=0.
```

---

## Round 002 Patch 2 — Live Multi-Provider Expansion, Benchmark Role Ranking & Efficiency Skills (`2026-12-05`)

1. **Multi-Provider Live Expansion & Probe Isolation (`workflow/sync-providers.ps1`, `workflow/common.ps1`)**:
   - Connected 10 external free providers cleanly on host (`opencode`, `openrouter`, `nvidia`, `kilo`, `cohere`, `zai`, plus `aihubmix`, `modelscope`, `groq`, `sambanova`, `mistral`); removed `cerebras` from zero-card batch wizard after discovering it requires credit card setup.
   - Live `sync-providers.ps1 -ProbeLive` admitted **19 additional `$0/0` tool-call models** across **`nvidia`**, **`kilo`**, **`cohere`**, **`zai`**, and **`openrouter`** (totaling **31** verified `$0/0` models in `workflow/allowlist.json` and expanding `strict-free-no-copilot` to **15** interleaved global / **14** per-agent fallbacks across **6** independent zero-billing providers).
   - Fixed Windows PS 5.1 temp-file lock race in `Invoke-OpenCodeCaptured` (`Read-SharedTempText` using `FileShare.ReadWrite`) and isolated `sync-providers.ps1 -ProbeLive` probes in a disposable `.opencode/opencode-fallback.jsonc` (`{"enabled":false}`) workspace so `opencode-runtime-fallback` cannot intercept candidate health probes.
2. **Honest Live Probe Results on Additional Routes**:
   - `google/gemini-3.5-flash-lite`: live-verified `PASS_PONG (3563ms)` under `free-plus-google` (kept **opt-in only** on live host via `OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true`; repo default remains `strict-free-no-copilot`).
   - `github-copilot/*`: all 4 configured models returned `provider.no-route: Model unavailable` on live probes -> kept disabled.
   - `groq`: live free tier returned `Request too large` against OpenCode's system/tool prompt (`on_demand` TPM cap); `aihubmix`: selected `*-free` slugs returned HTTP 404.
   - `foxswat/opencode-qwen-auth` v0.3.4: verified `package.json` targets OpenCode v1 SDK (`@opencode-ai/plugin ^1.0.150` + `"plugin"` key) -> **not** installed into OpenCode v2.4.5 `opencode.json` (documented transparently in `workflow/PROVIDERS-CATALOG.md` and `workflow/SKILLS-AND-PLUGINS-GUIDE.md`).
   - Added 4 extra HTTP-200 verified `$0/0` gateways (`inferx`, `tokenharbor`, `orcarouter`, `unorouter`) under `.\workflow\connect-free-providers.ps1 -Group ExtraGateways`.
3. **Benchmark-Weighted Per-Role Chains & 3 Bundled Efficiency Skills**:
   - Added `family`, `efficiency`, and `role_scores` (`maestro`, `executor`, `auditor`) to `allowlist.json` + `Get-ModelRoleScore` / role-aware `Build-ChainForPool` in `common.ps1` + [MODEL-BENCHMARKS-GUIDE.md](../../../workflow/MODEL-BENCHMARKS-GUIDE.md).
   - Bundled 3 OpenCode-native skills under `skills/` (`concise-output`, `systematic-debugging`, `strict-verification`) deployed to `~/.config/opencode/skills/`, plus [SKILLS-AND-PLUGINS-GUIDE.md](../../../workflow/SKILLS-AND-PLUGINS-GUIDE.md) and **14-group** regression suite (`workflow/test-deploy.ps1`).


---

## Round 002 Patch 3 — Codex Final Review Fixes & `opencode/auto` Smart Role + Effort Router (`2026-12-05`)

1. **Codex P1 #1 — Executor Primary Alignment, Family Diversity & Read+Edit Smoke Probe**:
   - Restored `agents/executor.md` to `opencode/flint-40b-free#high` (eliminating mismatch with `workflow/README.md`, `workflow/MODEL-BENCHMARKS-GUIDE.md`, and restoring out-of-the-box built-in 3-family diversity: `maestro`=`deepseek`, `executor`=`flint`, `auditor`=`iceman`).
   - Enforced distinct `family` across fixed primaries and banned opaque `is_auto_router: true` models (`kilo/kilo-auto/free`, `kilo/openrouter/free`, `orcarouter/*`) from fixed primary slots in `workflow/health-check.ps1` Check 07 and `workflow/switch-models.ps1`.
   - Upgraded `workflow/smoke-test.ps1` `[2/5]` to verify **both `read` and `edit`/`write` tool calls** + actual disk mutation + `cost=0`.
   - Honest live probe evidence on host:
     - Built-in `opencode/*-free` endpoints hit temporary daily quota (`429 FreeUsageLimitError`, `retryAfterMs ~34163000`) during the re-run; `opencode-runtime-fallback` automatically recovered `[2/5]` via executor fallback and completed `tools=[read:completed,edit:completed]` with `file_edited=True`.
     - Direct isolated Read+Edit probe on #1 executor fallback `inferx/Qwen3-Coder-Next-FP8` passed cleanly (`EXIT=0 MS=5465 tools=[read:completed,edit:completed] FILE_AFTER=FACTORY_TOOL_OK_2026\nFACTORY_EDIT_OK_2026 cost=0`).
     - Earlier Read+Edit probe on `kilo/kilo-auto/free` also passed (`exit=0 ms=5609 tools=[read:completed,edit:completed] cost=0`).

2. **Codex P1 #2 — Full-Cost Validation, Mandatory `-ProbeLive`, Pending Separation & Atomic Sync**:
   - Added recursive `Test-ZeroCostMetadata` in `workflow/common.ps1` validating `input`, `output`, `cache_read`, `cache_write`, `reasoning`, `input_audio`, `output_audio`, `context_over_200k.*`, and `tiers[].*` (skipping only threshold metadata descriptors like `tier: { type: "context", size: 272000 }`).
   - Made `-ProbeLive` mandatory in `workflow/sync-providers.ps1` before admitting any model into `allowlist.models` / `opencode-fallback.jsonc`; non-probed discovery writes only to `allowlist.pending_unverified_candidates` (never read by `Build-ChainForPool` or `Test-AllowedModelRef`).
   - Added atomic snapshot+rollback around `allowlist.json` write and `New-PresetFallbackConfig` regeneration so any generation failure restores prior files verbatim.
   - Added CI-safe offline regression Tests 15–17 in `workflow/test-deploy.ps1`.

3. **Codex P2 #3 — Benchmark Score Provenance Clarity**:
   - Added `score_provenance` (`type`, `published_benchmark`, `live_probe`, `role_score_basis = heuristic_routing_weight_not_measured_benchmark`) to all **54** model entries in `workflow/allowlist.json`.
   - Renamed `Get-BenchmarkRoleScores` to `Get-HeuristicRoleScores` in `workflow/sync-providers.ps1` documenting the exact scoring formula, and added provenance separation legends and columns to `workflow/MODEL-BENCHMARKS-GUIDE.md`.

4. **New Feature — `opencode/auto` Smart Role & Thinking Effort Router (`plugins/factory-auto-router.js`)**:
   - Added global auto-discovered v2 plugin (`plugins/factory-auto-router.js`, `"type": "module"` in `package.json`), deployed cleanly via `workflow/deploy.ps1` (`26` managed files) and audited by `workflow/health-check.ps1` Check 01 & Check 09.
   - Exposes `Auto (Free Factory - Best per Role & Effort)` (`opencode/auto`) directly in OpenCode's **Models** picker alongside `build` / `plan` / `maestro`.
   - Routes per active role + prompt complexity (`simple`/`standard`/`complex`) + `efficiency` quota protection (`medium` cap on verbose models) + live-verified `variants` fail-safe guard via `ctx.session.hook("prompt")` + `ctx.session.switchModel`, while tracking retry cooldowns via `ctx.session.hook("retry")` and enforcing fail-closed billing gates.
   - Verified `opencode/auto` appears in live `opencode-cli.exe models`, tested live `--agent plan` + `--agent build` auto-routing with cooldown avoidance (`inferx/Qwen3-Coder-Next-FP8` tool-call completion `exit=0 cost=0`), and added Node unit tests (Test 18).
