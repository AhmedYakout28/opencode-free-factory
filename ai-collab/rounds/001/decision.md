# Round 001 Decision Log — OpenCode Free Factory v2 (`ai/round-001`, PR #1)

- **PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Date**: 2026-12-04
- **CLI Version**: `opencode v2.4.4` (`409` catalog models, SHA-256 `0e2f46f12cd4049e01eb8a288d27cb780e6555bfbdc695600cdbad7c1a947519`)
- **Policy Summary**: Every ChatGPT Plan Review point (7) and every Codex inline finding (7) is **ACCEPTED** and implemented before push. Zero points required escalation.

---

## 1. Review Point Decisions (14 / 14 Accepted)

### A. ChatGPT Plan Review (`ai-collab/rounds/001/chatgpt-review.md`)

| ID | Point Summary | Decision | 1-Line Reason & Implementation |
|---|---|---|---|
| **BLOCKER 1** | "Zero-paid-spend" not enforced for every retained provider (`google/*`, `github-copilot/*`) | **ACCEPTED** | Enforced explicit `workflow/allowlist.json` with per-model `cost_class` (`zero_billing`, `copilot_entitlement`, `google_free_tier_only`), honest preset contracts, and fail-closed `health-check.ps1` + `switch-models.ps1` validation. |
| **BLOCKER 2** | Acceptance criteria did not prove configured routes actually work live | **ACCEPTED** | Added `workflow/smoke-test.ps1` running bounded 1-word probes on all 5 primaries (`cost=0`), `executor` `read` tool-call verification, and controlled failure -> `opencode-runtime-fallback` log dispatch proof. |
| **SHOULD FIX 1** | Resolve `#high` effort suffix semantics before writing chains | **ACCEPTED** | Verified `opencode-runtime-fallback@0.3.1` compares full strings including `#variant`, normalized `BaseId` via `Split-ModelRef`, excluded each agent's own primary `BaseId` from its fallback chain, and smoke-tested `#high` models live (`maestro`, `planner`, `executor`). |
| **SHOULD FIX 2** | Make fallback budget deterministic per agent (`5-step` vs pool size conflict) | **ACCEPTED** | Generated deterministic arrays via `New-PresetFallbackConfig` (10 global, 8 per-agent, `max_fallback_attempts: 10`), rejected duplicate `BaseId`s, and verified preset compliance for both `free-plus-copilot` and `strict-free-no-copilot`. |
| **SHOULD FIX 3** | Treat deployment as a reversible migration (`-WhatIf`, external backup, rollback, survival test) | **ACCEPTED** | Implemented `workflow/deploy.ps1` with pre-deploy `health-check.ps1`, `-WhatIf`, external timestamped backups under `~/.config/opencode-backups`, `-Rollback latest`, and `workflow/test-deploy.ps1` proving `service.json` and `node_modules/` survival. |
| **OPTIONAL 1** | Pin catalog snapshot and separate upstream drift from config defects | **ACCEPTED** | Pinned `cli_version`, `captured_at_utc`, `model_count`, and `sha256` in `workflow/allowlist.json`; `health-check.ps1` emits `[FAIL]` for missing configured models and `[WARN]` (`12b-CatalogDrift`) for catalog hash drift. |
| **OPTIONAL 2** | Scan tracked git index as well as working tree for secrets | **ACCEPTED** | `health-check.ps1` Check `10-SecretAndGitHygiene` scans both `git ls-files` and untracked non-ignored files plus `.gitignore` coverage and worktree forbidden artifacts (`service.json`, `*.log`, `*.state.json`, `.env*`). |

### B. Codex Inline Findings (`ai-collab/rounds/001/codex-review.md`)

| ID | Location | Finding Summary | Decision | 1-Line Reason & Implementation |
|---|---|---|---|---|
| **P1 #1** | `plan.md:30` | Fail closed on `google/*` unless key billing status is confirmed | **ACCEPTED** | Excluded `google/*` from `free-plus-copilot` and `strict-free-no-copilot`; gated `free-plus-copilot-and-google` strictly behind `$env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED='true'` in `allowlist.json`, `switch-models.ps1`, and `health-check.ps1`. |
| **P1 #2** | `plan.md:16` | Ensure `max_fallback_attempts` reaches all configured provider tiers | **ACCEPTED** | Raised `max_fallback_attempts` to `10` (`>=` 10-model global chain and 8-model per-agent chains) and added Check `08-FallbackReachability` in `health-check.ps1`. |
| **P2 #3** | `plan.md:53` | Smoke-test completions and `executor` read-only tool calls | **ACCEPTED** | `workflow/smoke-test.ps1` tests all 5 primary completions at `cost=0`, `executor` `read` tool-call execution (`FACTORY_TOOL_OK_2026`), and controlled fallback dispatch. |
| **P2 #4** | `plan.md:45` | Remove deleted router file refs from `start-factory.ps1` | **ACCEPTED** | Rewrote `workflow/start-factory.ps1` to read only `opencode.json`, `opencode-fallback.jsonc`, `workflow/allowlist.json`, and `agents/*.md` frontmatter (zero Ollama or deleted router references). |
| **P2 #5** | `plan.md:56` | Scope forbidden-provider checks to runtime config/scripts | **ACCEPTED** | Scoped `health-check.ps1` Check `09-ForbiddenRuntimeScan` to `opencode.json`, `opencode-fallback.jsonc`, `agents/*.md`, `commands/*.md`, and operational `workflow/*.ps1` (excluding `ai-collab/**`, `.gitignore`, `README.md`). |
| **P2 #6** | `plan.md:55` | Explicitly assert `strict-free-no-copilot` omits Copilot and Google | **ACCEPTED** | Added Check `05-StrictFreeContract` in `health-check.ps1` statically verifying `strict-free-no-copilot` allows only `zero_billing` and runtime-asserting zero `github-copilot/*` and `google/*` entries when active. |
| **P2 #7** | `plan.md:49` | Add temporary-home test proving `service.json` and `node_modules/` survive deploy | **ACCEPTED** | Added `workflow/test-deploy.ps1` using isolated temp directories with sentinel `service.json` and `node_modules/` files verified across `-WhatIf`, `deploy`, and `-Rollback latest`. |

---

## 2. Empirical Runtime & Provider Observations (`2026-12-04`)

- **All 7 live-verified `opencode/*` free models (`cost: 0`)**:
  - `opencode/deepseek-v4.1-flash-free#high` (`maestro`, default)
  - `opencode/nemotron-3.5-super-vl-free#high` (`planner`)
  - `opencode/iceman-free` (`critic`)
  - `opencode/flint-40b-free#high` (`executor`, `read` tool-call verified)
  - `opencode/hy4-flash-free` (`verifier`)
  - `opencode/nemotron-3.5-lightning-free` (`small_model`, fallback)
  - `opencode/mimo-v2.6-flash-free` (global fallback)
- **Excluded broken/non-ZDR models**: `opencode/seaglass-alpha-free` (timed out >15s), `opencode/tidepool-alpha-free` (HTTP 400 `Model is unavailable` — used as deterministic fallback trigger in `smoke-test.ps1`), `opencode/big-pickle` (excluded per privacy/ZDR contradiction).
- **OpenRouter `:free`**: Account without $10 credit hits `free-models-per-day` (50/day) rate limit; kept in Tier 2 fallback (`openrouter/*:free` only) and removed from all primary agent roles. `opencode-runtime-fallback` skips remaining `openrouter/*` candidates when `isProviderWideRateLimitError` fires.
- **GitHub Copilot**: Kept as Tier 3 safety net in `free-plus-copilot` per user decision. On this host's dummy OAuth account (`AhmedYakout28`), `opencode.log` previously showed `ModelUnavailableError` because no Copilot subscription is active; `opencode-runtime-fallback` skips unavailable models cleanly.
- **Google AI Studio**: Excluded by default (`fail-closed`); enabled only under preset `free-plus-copilot-and-google` when `$env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED -eq 'true'`.
- **Fallback plugin nuance inspected in `chunk-7t89ck77.js` (`opencode-runtime-fallback@0.3.1`)**: Plugin resolves `~/.config/opencode/opencode-fallback.jsonc` via `process.env.HOME`, so `workflow/common.ps1` sets `HOME = USERPROFILE` if unset. Also, JSONC parsing in `common.ps1` uses a string-aware state machine so URL strings like `"https://opencode.ai/config.json"` are preserved.

---

## 3. Verbatim Verification Outputs (Stage B)

### 3.1 Isolated Deploy, Survival & Rollback Test (`workflow/test-deploy.ps1`)
```text
[PASS] -WhatIf exited 0
[PASS] -WhatIf created no backup directory
[PASS] -WhatIf left v1 opencode.json untouched
[PASS] Created backup snapshot '...\backups\backup-20261204-211804-448' (7 existing files archived; service.json & node_modules/ untouched in place).
[PASS] Deployed 19 v2 files to '...\target'.
[PASS] service.json survived deployment intact
[PASS] node_modules survived deployment intact
[PASS] Obsolete v1 file removed on deploy: opencode.jsonc
[PASS] Obsolete v1 file removed on deploy: opencode-model-router.overrides.jsonc
[PASS] Obsolete v1 file removed on deploy: free-model-router.json
[PASS] Obsolete v1 file removed on deploy: plugins\free-model-router.ts
[PASS] Obsolete v1 file removed on deploy: commands\free.md
[PASS] Obsolete v1 file removed on deploy: workflow\setup-local-models.ps1
[PASS] Exactly 1 external timestamped backup created
[PASS] service.json was NOT copied into backup folder
[PASS] deploy.ps1 -Rollback latest exited 0
[PASS] service.json survived rollback intact
[PASS] node_modules survived rollback intact
[PASS] Original v1 opencode.json restored by rollback
[PASS] Original v1 free-model-router.json restored by rollback
[PASS] All isolated deploy and rollback assertions succeeded.
TEST_DEPLOY_EXIT=0
```

### 3.2 `switch-models.ps1` Guard & Preset Round-Trip Tests
```text
[PASS] Updated executor (opencode/flint-40b-free#high -> opencode/deepseek-v4.1-flash-free) and rebuilt fallback chains for preset 'free-plus-copilot'.
[PASS] Updated executor (opencode/deepseek-v4.1-flash-free -> opencode/flint-40b-free#high) and rebuilt fallback chains for preset 'free-plus-copilot'.
[FAIL] Model rejected before editing any file: OpenRouter model 'openrouter/anthropic/claude-3.5-haiku' does not end with ':free'.
NEG_PAID_OPENROUTER_EXIT=1
[FAIL] Model rejected before editing any file: Model 'ollama/qwen3-coder-30b' uses forbidden prefix 'ollama/'.
NEG_OLLAMA_EXIT=1
[FAIL] Preset 'free-plus-copilot-and-google' blocked: set $env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED = 'true' to confirm zero-billing Google project.
NEG_UNCONFIRMED_GOOGLE_EXIT=1
[PASS] Switched fallback preset to 'strict-free-no-copilot' -> health-check SUMMARY: PASS=13 WARN=0 FAIL=0
[PASS] Switched fallback preset to 'free-plus-copilot' -> health-check SUMMARY: PASS=13 WARN=0 FAIL=0
```

### 3.3 Live Deployment (`deploy.ps1 -ReloadService`) & Live Target Health Check
```text
[PASS] Created backup snapshot 'C:\Users\Administrator\.config\opencode-backups\backup-20261204-211839-875' (20 existing files archived; service.json & node_modules/ untouched in place).
[INFO] Removed obsolete v1 file: opencode.jsonc
[INFO] Removed obsolete v1 file: opencode-model-router.overrides.jsonc
[INFO] Removed obsolete v1 file: free-model-router.json
[INFO] Removed obsolete v1 file: plugins\free-model-router.ts
[INFO] Removed obsolete v1 file: commands\free.md
[INFO] Removed obsolete v1 file: workflow\setup-local-models.ps1
[PASS] Deployed 19 v2 files to 'C:\Users\Administrator\.config\opencode'.
=== OPENCODE FREE FACTORY v2 HEALTH CHECK (C:\Users\Administrator\.config\opencode) ===
[PASS] 01-RequiredFiles: All 17 v2 files present.
[PASS] 02-ObsoleteV1Files: Zero obsolete v1 files found.
[PASS] 03-ConfigSyntaxAndPlugin: Valid JSON/JSONC; single plugin opencode-runtime-fallback enabled.
[PASS] 04-PresetAndGoogleGate: Preset 'free-plus-copilot' valid; zero unverified google/* routes.
[PASS] 05-StrictFreeContract: strict-free-no-copilot contract verified in allowlist.json (current preset: free-plus-copilot).
[PASS] 06-AllowlistCompliance: All 73 configured model references passed allowlist and cost_class checks.
[PASS] 07-ChainUniqueness: Zero duplicate BaseIds and zero primary-model self-fallbacks.
[PASS] 08-FallbackReachability: max_fallback_attempts (10) >= max chain length (10 on 'global').
[PASS] 09-ForbiddenRuntimeScan: Scanned 13 runtime files; zero ollama/lmstudio/vllm/anthropic/big-pickle hits.
[PASS] 10-SecretAndGitHygiene: Live/temp target (non-git). service.json preserved=True.
[PASS] 11-OpenCodeCli: Resolved 'C:\Users\Administrator\AppData\Roaming\ai.opencode.desktop\cli\2.4.4-x64\opencode-cli.exe' (opencode v2.4.4).
[PASS] 12-LiveCatalogCheck: All 11 unique configured BaseIds verified present in live catalog (409 models).
[PASS] 12b-CatalogDrift: Live catalog matches pinned snapshot (409 models).
SUMMARY: PASS=13 WARN=0 FAIL=0
LIVE_SERVICE_JSON_PRESENT=True LIVE_NODE_MODULES_PRESENT=True
```

### 3.4 Live Smoke, Tool-Call & Controlled Fallback Proof (`workflow/smoke-test.ps1`)
```text
=== LIVE SMOKE SUITE (CLI=C:\Users\Administrator\AppData\Roaming\ai.opencode.desktop\cli\2.4.4-x64\opencode-cli.exe, ConfigRoot=C:\Users\Administrator\.config\opencode) ===

[1/3] Primary Agent Completion Probes (bounded 1-word prompt):
[PASS] agent=maestro   requested=opencode/deepseek-v4.1-flash-free#high     base=opencode/deepseek-v4.1-flash-free    exit=0 ms=1544 cost=0 reply=PONG
[PASS] agent=planner   requested=opencode/nemotron-3.5-super-vl-free#high   base=opencode/nemotron-3.5-super-vl-free  exit=0 ms=1464 cost=0 reply=PONG
[PASS] agent=critic    requested=opencode/iceman-free                       base=opencode/iceman-free                 exit=0 ms=2197 cost=0 reply=PONG
[PASS] agent=executor  requested=opencode/flint-40b-free#high               base=opencode/flint-40b-free              exit=0 ms=1389 cost=0 reply=PONG
[PASS] agent=verifier  requested=opencode/hy4-flash-free                    base=opencode/hy4-flash-free              exit=0 ms=3007 cost=0 reply=PONG

[2/3] Executor Read-Only Tool-Call Probe:
[PASS] executor=opencode/flint-40b-free#high tools=[read:completed] ms=3417 cost=0 reply=FACTORY_TOOL_OK_2026

[3/3] Controlled Failure -> Runtime Fallback Probe:
[PASS] Controlled trigger 'opencode/tidepool-alpha-free' errored (cli_exit=1) and fell back cleanly (ms=4154, cost=0, reply=FALLBACK_OK)
       LOG: [2026-12-04T19:20:04.645Z] [INFO] [opencode-fallback] [pid=6088] Planned fallback for session ses_dbd802917ffeXMo2aVG2qs6E7G: opencode/tidepool-alpha-free -> opencode/nemotron-3.5-lightning-free (will be attempt 1)
       LOG: [2026-12-04T19:20:04.667Z] [INFO] [opencode-fallback] [pid=6088] V2 fallback dispatched {"sessionID":"ses_dbd802917ffeXMo2aVG2qs6E7G","from":"opencode/tidepool-alpha-free","model":"opencode/nemotron-3.5-lightning-free"}

[PASS] All live smoke, tool-call, and fallback probes succeeded at cost=0.
```


---

## 1.C Stage B Follow-Up Review (5 / 5 Accepted After Commit `ab99302`)

| ID | Location | Finding Summary | Decision | 1-Line Reason & Fix |
|---|---|---|---|---|
| **P2 #8** | `workflow/common.ps1:6` | Inherited custom `$env:HOME` can diverge from `$env:USERPROFILE\.config\opencode` | **ACCEPTED** | Added `Get-OpenCodeHomeDir` and updated `Initialize-OpenCodeEnv -TargetConfigRoot` to align `$env:HOME` unconditionally with the target `<home>\.config\opencode` or `USERPROFILE`. |
| **P2 #9** | `workflow/deploy.ps1:184` | `deploy.ps1` only checked some source paths during copy after backup/v1 cleanup | **ACCEPTED** | Added `workflow/test-deploy.ps1` and `workflow/smoke-test.ps1` to `health-check.ps1` `01-RequiredFiles` (`19` files) and added preflight `$missingManaged` guard at the top of `deploy.ps1` before `-WhatIf`/backup/deletion. |
| **P2 #10** | `workflow/common.ps1:532` | Plugin expects `retry_on_errors` rather than `retryable_status_codes` | **ACCEPTED** | Switched `New-PresetFallbackConfig` and `opencode-fallback.jsonc` to `retry_on_errors` (`[401,402,408,429,500,502,503,504,529]`), asserted it in `health-check.ps1` Check `03`, and proved status-only HTTP 400 fallback in `smoke-test.ps1` with `retryable_error_patterns = @()`. |
| **P2 #11** | `workflow/health-check.ps1:328` | Secret scan omitted GitHub OAuth `gho_` prefix | **ACCEPTED** | Updated Check `10` secret regex to include `gh[pousr]_[A-Za-z0-9]{20,}` (covering `gho_`, `ghp_`, `ghu_`, `ghs_`, `ghr_`), `github_pat_`, `sk-or-v1-`, `AIza`, `gsk_`, and `nvapi-`, and verified `gho_` detection in `test-deploy.ps1`. |
| **P2 #12** | `workflow/common.ps1:38` | Lexical `Sort-Object FullName` sorts `2.9.x` ahead of `2.10.x` | **ACCEPTED** | Added semantic `[version]` key sorting (`Get-CliVersionKey`) in `Resolve-OpenCodeCli` and verified `2.10.0 > 2.9.9` in `test-deploy.ps1`. |

---

## 4. Stage B Patch 2 Verbatim Verification Outputs (`2026-12-05`)

### 4.1 `workflow/test-deploy.ps1` (Deploy, Rollback, `HOME`, Semver, Missing-Source Abort, & `gho_` Secret Gate)
```text
[PASS] -WhatIf exited 0
[PASS] -WhatIf created no backup directory
[PASS] -WhatIf left v1 opencode.json untouched
[PASS] deploy.ps1 exited 0
[PASS] service.json survived deployment intact
[PASS] node_modules survived deployment intact
[PASS] deploy.ps1 -Rollback latest exited 0
[PASS] service.json survived rollback intact
[PASS] node_modules survived rollback intact
[PASS] Original v1 opencode.json restored by rollback
[PASS] Original v1 free-model-router.json restored by rollback
[PASS] Initialize-OpenCodeEnv aligns HOME to custom .config/opencode target home
[PASS] Initialize-OpenCodeEnv overrides stale HOME with USERPROFILE
[PASS] Semantic CLI sort orders 2.10.0 > 2.9.9 (2.10.0 > 2.9.9)
[FAIL] Managed source file(s) missing before deploy: workflow\smoke-test.ps1
[PASS] deploy.ps1 aborts non-zero when a managed source file (smoke-test.ps1) is missing
[PASS] Missing-managed-file abort created zero backups
[PASS] Missing-managed-file abort left target completely untouched
[PASS] health-check.ps1 Check 10 detects synthetic gho_ GitHub OAuth token and exits non-zero

[PASS] All isolated deploy, rollback, HOME, semver, preflight, and secret assertions succeeded.
```

### 4.2 Live Target Deploy (`deploy.ps1 -ReloadService`) + `health-check.ps1` + Status-Only `smoke-test.ps1`
```text
[PASS] Created backup snapshot 'C:\Users\Administrator\.config\opencode-backups\backup-20261205-022112-989' (19 existing files archived; service.json & node_modules/ untouched in place).
[PASS] Deployed 19 v2 files to 'C:\Users\Administrator\.config\opencode'.
=== OPENCODE FREE FACTORY v2 HEALTH CHECK (C:\Users\Administrator\.config\opencode) ===
[PASS] 01-RequiredFiles: All 19 v2 files present.
[PASS] 02-ObsoleteV1Files: Zero obsolete v1 files found.
[PASS] 03-ConfigSyntaxAndPlugin: Valid JSON/JSONC; single plugin opencode-runtime-fallback; retry_on_errors=401,402,408,429,500,502,503,504,529.
[PASS] 10-SecretAndGitHygiene: Live/temp target (non-git). service.json preserved=True.
[PASS] 12-LiveCatalogCheck: All 11 unique configured BaseIds verified present in live catalog (408 models).
[WARN] 12b-CatalogDrift: Upstream catalog drift detected (live count=408 sha=d55cc671320f; pinned count=409 sha=0e2f46f12cd4). Not a config failure.
SUMMARY: PASS=12 WARN=1 FAIL=0
[PASS] OpenCode background service reloaded cleanly (1416ms).

=== LIVE SMOKE SUITE (CLI=...\opencode-cli.exe, ConfigRoot=C:\Users\Administrator\.config\opencode) ===
[PASS] agent=maestro   requested=opencode/deepseek-v4.1-flash-free#high     base=opencode/deepseek-v4.1-flash-free    exit=0 ms=1778 cost=0 reply=PONG
[PASS] agent=planner   requested=opencode/nemotron-3.5-super-vl-free#high   base=opencode/nemotron-3.5-super-vl-free  exit=0 ms=1448 cost=0 reply=PONG
[PASS] agent=critic    requested=opencode/iceman-free                       base=opencode/iceman-free                 exit=0 ms=1929 cost=0 reply=PONG
[PASS] agent=executor  requested=opencode/flint-40b-free#high               base=opencode/flint-40b-free              exit=0 ms=1305 cost=0 reply=PONG
[PASS] agent=verifier  requested=opencode/hy4-flash-free                    base=opencode/hy4-flash-free              exit=0 ms=3380 cost=0 reply=PONG
[PASS] executor=opencode/flint-40b-free#high tools=[read:completed] ms=9446 cost=0 reply=FACTORY_TOOL_OK_2026
[PASS] Controlled trigger 'opencode/tidepool-alpha-free' errored (cli_exit=1) and fell back cleanly (ms=5664, cost=0, reply=FALLBACK_OK)
       LOG: [2026-12-05T00:21:41.358Z] [INFO] [opencode-fallback] [pid=8044] Planned fallback for session ses_dbc6c0cebffecju3hPV02WvtPb: opencode/tidepool-alpha-free -> opencode/nemotron-3.5-lightning-free (will be attempt 1)
       LOG: [2026-12-05T00:21:41.445Z] [INFO] [opencode-fallback] [pid=8044] V2 fallback dispatched {"sessionID":"ses_dbc6c0cebffecju3hPV02WvtPb","from":"opencode/tidepool-alpha-free","model":"opencode/nemotron-3.5-lightning-free"}

[PASS] All live smoke, tool-call, and fallback probes succeeded at cost=0.
```
