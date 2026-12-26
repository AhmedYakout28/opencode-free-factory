# Round 008 — Independent Codex Audits & Remediation Log (`v2.5`)

- **Round**: `008` (`v2.5`)
- **PR Stack**:
  - `#22` — `feat/v2.5-phase1-output-compression` -> `main`
  - `#23` — `feat/v2.5-phase2-verified-free-providers` -> `#22`
  - `#24` — `fix/v2.5-readonly-declared-roots` -> `#23`
  - `#25` — `feat/v2.5-phase3-omniroute-multikey` -> `#24`
  - `#26` — `feat/v2.5-phase4-quota-bench-docs` -> `#25`
- **Audited HEAD**: `430ee6060a3c814a5edb90041c5a36d659d92abc` (`v2.5` baseline `main` @ `313b935`)
- **Working-Tree Status**: Pass 1–4 remediated (uncommitted pending Codex Re-Audit `#4`)
- **Related Records**: [Plan](./plan.md) · [Decision Log](./decision.md) · [Feature Proof & Stress Report](./v24-feature-proof-and-stress-report.md)

---

## 1. Codex Audit #1 (Initial Review on `430ee606`)

- **Verdict**: `NEEDS FIXES (2 P0, 5 P1, 3 P2)`
- **Scope**: End-to-end security, `$0` billing safety, runtime integration, compression integrity, telemetry accuracy, and PowerShell 5.1/7 compatibility across Phases 1–4.

| ID | Scope / Files | Confirmed Issue | Pass 1 Remediation | Verification |
|---|---|---|---|---|
| `P0-01` | `lib/cooldown-fallback.js`, `plugins/factory-auto-router.js` | `planUnifiedFallback` accepted forbidden/unverified models (`mistral/demo`, `omniroute/demo`, `ollama/demo`, `cloudflare-ai/demo`, `ovhcloud/demo`) via synthetic fallback config or catalog match. | Centralized runtime admission validation across primary routing, fallback planning, replanning, and dispatch; enforced provider policies, explicit model allowlisting, preset cost class, env confirmations, and forbidden prefixes. | Suites `39`–`43` upgraded + Suite `44` |
| `P0-02` | `workflow/common.ps1`, `workflow/allowlist.json`, `workflow/sync-providers.ps1`, `workflow/connect-free-providers.ps1`, `workflow/health-check.ps1` | Unknown and legacy providers failed open as `Admitted`; SambaNova admitted despite `card_required=true` / `billing_required=true`; string `"true"` accepted as boolean verification. | Switched `Get-ProviderAdmission` to default-deny with strict typed boolean fields, `tos_policy=allowed`, `hard_stop_verified=true`, permanent exclusion enforcement, SambaNova excluded, and `06b-ProviderAdmission` health check. | Suite `44` + `06b-ProviderAdmission` |
| `P1-01` | `lib/output-compressor.js` | Lossy compression dropped `Makefile:37`, `file:45`, `exit 137`, `exit: 2`, standalone `@@`, collapsed duplicate error lines, and truncated large diffs / nonzero-exit diagnostics. | Replaced `Set`-only check with ordered, occurrence-aware protection preserving extensionless paths, exit formats, diff hunks/additions/deletions, ANSI safety, and nonzero-exit conservatism. | Suites `39`–`43` + Suite `44` |
| `P1-02` | `plugins/factory-auto-router.js`, `lib/cooldown-fallback.js` | Multi-key pool helpers existed without live runtime binding, credential propagation, or per-key cooldown isolation. | Connected pool discovery and request-scoped credential selection via OpenCode V2 `model.request` hook (`event.headers`), hashed-only cooldown persistence, sibling-key 429 retry, and zero `process.env` mutation. | Suite `44` |
| `P1-03` | `workflow/factory-status.ps1`, `lib/telemetry.js`, `plugins/factory-auto-router.js` | PS 7 ISO-to-`DateTime` conversion broke day-prefix matching; fallback events emitted `model` while aggregators read `newModel`/`target`; 5,000-line tail undercounted busy days. | Added UTC calendar-day normalization, unified `provider`/`model`/`target`/`newModel` extraction, full rotated file streaming, and `coverageComplete=false` reporting on malformed/incomplete logs. | Suite `44` |
| `P1-04` | `workflow/allowlist.json`, `workflow/connect-free-providers.ps1` | Cloudflare Paid-only exclusions and OVHcloud anonymous transport protections were declarative only. | Recorded 10 official Cloudflare Workers-Paid-only `excluded_paid_models` (provider kept pending) and added OVHcloud `send_authorization_header:false` / `allow_primary:false` emergency-tail enforcement. | Suite `44a` loopback HTTP mock |
| `P1-05` | `lib/output-compressor.js`, `plugins/factory-auto-router.js` | Invalid `OPENCODE_RTK_BIN=.` produced a broken rewritten command without reliable fallback. | Validated resolved RTK executable files (rejecting directories/missing paths), safe quoting, strict opt-in read-only rewriting, and kill switch `OPENCODE_OUTPUT_COMPRESSION=off`. | Suite `44` |
| `P2-01` | `workflow/test-deploy.ps1` | Test gaps across real hooks, sentinel leakage, provider rejections, multi-key concurrency, and quota rollover. | Upgraded Suites `39`–`43` and added Suite `44` (`44a`–`44d`) with short disposable temp paths and `APPDATA`/`LOCALAPPDATA` isolation. | Suites `39`–`44` (PS 5.1 & PS 7) |
| `P2-02` | `README.md`, `lib/skill-router.js`, `workflow/install-community-skills.ps1`, `workflow/deploy.ps1` | Hillclimb skills (`design-hillclimb`, `anthropic-hillclimb`) needed synchronized deployment and companion-file preservation. | Synchronized installer, deployment, skill discovery, routing, and documentation while preserving companion directories. | Verified in Codex Re-Audit `#1` |
| `P2-03` | `workflow/model-benchmark-tasks/executor-ps51/check-env.ps1`, `workflow/MODEL-BENCHMARKS-GUIDE.md` | Intentional negative PS 5.1 benchmark fixture needed explicit distinction from production script parsing. | Documented the exact single-path exception in `MODEL-BENCHMARKS-GUIDE.md` without blanket directory exclusions. | Verified in Codex Re-Audit `#1` |

---

## 2. Codex Re-Audit #1 (Adversarial Review of Pass 1)

- **Verdict**: `NEEDS FIXES (3 P0, 5 P1, 2 P2)`

### Items Independently Verified as Resolved in Pass 1
- Hillclimb deployment, discovery, and companion-file preservation.
- Production PowerShell 5.1 and 7 parsing and ASCII-only compatibility.
- Intentional negative benchmark fixture exact-path exception.
- Basic multi-key rotation and hashed-only cooldown persistence.
- Basic provider admission and permanent exclusion enforcement.
- JS/PS daily quota aggregation parity on populated synthetic data.

### Pass 2 Findings & Remediation

| ID | Scope / Files | Confirmed Adversarial Reproduction | Pass 2 Remediation | Verification |
|---|---|---|---|---|
| `P0-A` | `plugins/factory-auto-router.js`, `lib/cooldown-fallback.js` | Adaptive executor effort switched forbidden models (`mistral/demo`, `omniroute/demo`, `ollama/demo`, `cloudflare-ai/demo`, `ovhcloud/demo`) to `high`; missing/corrupt allowlist bypassed routing without blocking. | Added `AdmissionBlockedError`, `validateRuntimeModelAdmission`, fail-closed `readFactoryState` (missing/invalid allowlist, `models`, `presets`, `provider_policies`, or corrupt global fallback config), strict `selectOptimalRoute` preset validation, and centralized `safeSwitchModel` gating all 4 `ctx.session.switchModel` sites (`adaptive_effort`, `prompt_route`, `fallback_dispatch`, `compaction`) with `swErr.switchFailed = true`. | Suite `45a` |
| `P0-B` | `workflow/common.ps1`, `workflow/sync-providers.ps1` | Regex `$probe.StdOut -match '"cost":0'` matched `{"text":"PONG","cost":0.12}` and admitted a paid synthetic model as `zero_billing`. | Removed regex cost matching (`0` hits repo-wide); added `Test-StrictNumericZero` and `Test-LiveProbeZeroCostResult` in `workflow/common.ps1` parsing strict OpenCode V2 NDJSON events, checking non-zero/scientific underflow tokens, rejecting `error` events, verifying candidate `provider`/`modelID` identity, requiring assistant-only `PONG`, and enforcing strict numeric `0` across all cost fields. | Suite `45b` |
| `P0-C` | `lib/cooldown-fallback.js`, `workflow/common.ps1`, `workflow/sync-providers.ps1` | Excluded `test-1.2` / `test-1.2.3` bypassed via hyphenated alias `test-1-2` / `test-1-2-3` across JS and PS checks. | Implemented identical iterative `(\d)-(\d)` -> `$1.$2` canonicalizers (`canonicalizeModelAlias` in JS, `ConvertTo-CanonicalModelAlias` in PS) preserving provider, nested namespace, and `:suffix`; enforced exclusion-first precedence (`excluded_broken_models`, `excluded_paid_models`) and `AMBIGUOUS_MODEL_ALIAS` rejection across admission, lookup, availability, and sync. | Suite `45c` |
| `P1-A` | `lib/cooldown-fallback.js` | Project-local fallback config overrode global `enabled=false` to `true`, `max_fallback_attempts=1` to string `"99"`, and `max_total_fallback_seconds=1` to `999`. | Replaced unrestricted spread in `readFallbackConfig` with strict constrained merging; corrupt global config fails closed (`_globalConfigCorrupt=true`), global `enabled=false` stays disabled, strict integer/finite validators reject strings/booleans/zero/negatives, per-agent overrides are clamped, and `planUnifiedFallback` enforces ceilings (`invalid_safety_config`). | Suite `45d` |
| `P1-B` | `lib/output-compressor.js` | Trailing whitespace was stripped before protected-line inventory, and diagnostic context lines were removed before establishing the `±3` protection window. | Added `splitExactLines` preserving raw lines and CRLF/LF/missing final newline semantics; computed `isProt` and `±3` `pinned` indices before filtering/dedup/trim; added `Binary files `, `GIT binary patch`, and `\ No newline at end of file` markers; verified against unmodified original content in `verifyProtectedSubsequence`. | Suite `45e` |
| `P1-C` | `plugins/factory-auto-router.js` | `session.deleted` before `step.started` hit early `!st` exit and leaked `sessionSelectedKeys`; concurrent `Promise.all` prompts read the same cursor before `await switchModel`. | Added `sessionGeneration` and centralized `cleanupSessionState` invoked before the early `!st` branch on `session.deleted` and in `dispose()`; reserved `providerKeyCursor` synchronously before `await safeSwitchModel` while keeping `sessionSelectedKeys` binding transactional; cleaned mid-session removed credentials in `applyRequestScopedAuth` and verified provider-matched `keyId`. | Suite `45f` |
| `P1-D` | `lib/telemetry.js`, `plugins/factory-auto-router.js`, `workflow/factory-status.ps1` | Completed `session.step.ended` dropped `inputTokens`, `outputTokens`, and `totalTokens` (`12/34/46`). | Extended `SAFE_NUMERIC_METRIC_KEY_RE` strictly for finite numeric camelCase token counters; added `extractNormalizedTokenUsage` normalizing OpenCode V2 usage shapes without fabricating missing values or losing confirmed `0`; added `assistantMessageID` dedupe in `session.step.ended`; preserved exact JS/PS parity in `workflow/factory-status.ps1` (`ConvertTo-UtcDayString`, full rotated `ReadLines` streaming, `coverageComplete=false` on malformed lines or slot saturation). | Suite `45g` |
| `P1-E` | `lib/output-compressor.js`, `plugins/factory-auto-router.js` | Successful `exit=0` command returning `"commit: Permission denied"` triggered duplicate RTK fallback execution. | Added `RTK_FORBIDDEN_FLAG_RE` (`--output`, `-o`, `-c`, `--config-env`, `--exec`, `--ext-diff`, `--textconv`) and `isConfirmedRtkLaunchFailure` requiring structured spawn/host metadata; never retries `exit=0`, stdout/stderr text, or bare `126`/`127`/`9009`. | Suite `45h` |
| `P2-A` | `workflow/test-deploy.ps1` | Required dedicated behavioral regression coverage for every Pass 2 finding without weakening Suites `1`–`44`. | Preserved Suites `1`–`44` and added Suite `45` (`45a`–`45h`) using fresh disposable directories, short temp paths, and isolated `APPDATA`/`LOCALAPPDATA`. | `45 / 45` suites (PS 5.1 & PS 7) |
| `P2-B` | `README.md`, `workflow/compression-benchmark.mjs` | Documented shell reduction (`95.4%`) drifted from latest measurement after compressor safety fixes. | Re-ran `node .\workflow\compression-benchmark.mjs --json` post-Pass-2 (`94.3%` shell / `77.2%` `caveman-mode`, `allProtectedLinesKept=true`) and updated `README.md` while keeping historical baseline report dates intact. | Benchmark JSON output |

---

## 3. Pre-Final-Audit Verification Matrix (Pass 2)

| Command | Runtime | Exit Code | Exact Summary |
|---|---|---|---|
| `.\workflow\test-deploy.ps1` | Windows PowerShell `5.1.26100.10248` | `0` | `45 / 45` suites PASS |
| `.\workflow\test-deploy.ps1` | PowerShell `7.7.1` | `0` | `45 / 45` suites PASS |
| Suite `45` standalone (`45a`–`45h`) | PS `5.1` & PS `7.7.1` | `0` / `0` | PASS on both editions |
| `.\workflow\health-check.ps1 -OfflineCatalogOnly` | PS `5.1` & PS `7.7.1` | `0` / `0` | `SUMMARY: PASS=12 WARN=1 FAIL=0` |
| `.\workflow\health-check.ps1` (live, sequential) | PS `5.1` & PS `7.7.1` | `1` / `1` | `SUMMARY: PASS=12 WARN=1 FAIL=1` (`12-LiveCatalogCheck`, see caveat below) |
| `.\workflow\v24-feature-proof.ps1` | PS `5.1` & PS `7.7.1` | `0` / `0` | PASS on both editions |
| `node .\workflow\compression-benchmark.mjs --json` | Node `v24.15.0` | `0` | `allProtectedLinesKept=true`, `shellSummary.reductionPct=94.3`, `cavemanComparison.reductionPct=77.2` |
| Production `.ps1` parser + ASCII scan | PS `5.1` & PS `7.7.1` | `0` | `TOTAL=13 PROD_ERRS=0 NON_ASCII=0`; intentional negative fixture retains `NEG_FIXTURE_PS51_ERRS=3` |
| `node --check` (4 modified JS modules) | Node `v24.15.0` | `0` | `0,0,0,0` |
| `git diff --check` | Git | `0` | Clean |
| Secret / personal-path / `"cost":0` regex scans | PowerShell | `0` | `COST_REGEX_CLEAN=0_HITS`, `SCAN_CLEAN=0_HITS` |

### Honest Caveats / External Observations
1. **Live `12-LiveCatalogCheck` (`exit 1`, external catalog drift)**: Both PS 5.1 (`sha=e4a5b577ddf0`) and PS 7 (`sha=a74da7b1ff3b`) returned `1,352` live models from `opencode v2.5.1` without timeout when run sequentially; `fallback:global='opencode/subq-savant-1.4-free'` is absent from the current upstream catalog (pinned snapshot had `1,347` models). This is upstream catalog drift, not a code defect.
2. **Live CLI outbound `model.request` header forwarding**: Verified against mocked OpenCode V2 host hooks (`45f`) and local loopback HTTP (`44a`). Live CLI outbound header forwarding was not probed externally without real provider credentials.

---

## 4. Codex Re-Audit #2 (Pass 2 Review) & Pass 3 Final Remediation

- **Codex Pass 2 Re-Audit Verdict**: `NEEDS FIXES (2 P0, 5 P1, 2 P2)`
- **Observed Baseline Before Pass 3**: Suites `39`–`45` passed independently on PS 5.1 and PS 7; shell compression `94.3%`; `caveman-mode` compression `77.2%`; protected lines `100%`; offline health `PASS=11 WARN=2 FAIL=0`; feature proof passed.

| ID | Scope / Files | Root Cause / Confirmed Reproduction | Pass 3 Remediation | RED -> GREEN Proof |
|---|---|---|---|---|
| `P0-A` | `lib/cooldown-fallback.js`, `plugins/factory-auto-router.js` | Stale `activePresetOverride` allowed one unauthorized switch after global preset tightened; missing/empty/object `active_preset` silently defaulted to `strict-free-no-copilot`. | `readFallbackConfig` fails closed on missing/non-string/empty `active_preset` and marks missing global file (`_globalConfigMissing`); `readFactoryState` throws `AdmissionBlockedError`; `safeSwitchModel` reloads fresh global policy immediately before every `switchModel` and intersects any `activePresetOverride` (override can never weaken global preset); `prompt_route` only passes downgrade-to-`strict-free-no-copilot`, `compaction` drops stale override. | RED: missing `active_preset` returned `strict-free-no-copilot` (`corrupt=undefined`). GREEN: Suite `46a` (`0` unauthorized switches; all 8 malformed `active_preset` shapes & missing config fail closed). |
| `P0-B` | `workflow/common.ps1`, `workflow/sync-providers.ps1` | 5 synthetic payloads passed: incomplete `text` with `cost:0`, `debug` event with `cost:0`, cross-session `A`/`B`, missing model identity, nested `model:{providerID:"other",id:"different"}`. | Added `Get-ProbeModelIdentities` & `Test-ProbeCostContainers`; restricted PONG strictly to assistant `text`/`message` events and zero-cost proof strictly to `step_finish`; enforced `sessionID`/`messageID` correlation and direct+nested candidate identity; `sync-providers.ps1` keeps `missing_model_identity` in `pending_unverified_candidates` (out of `models`/fallback) and rejects all others. | RED: all 5 returned `Valid=True Reason=verified_zero_cost_pong`. GREEN: Suite `46b` **19-case** real `sync-providers.ps1 -ProbeLive` matrix PASS on PS 5.1 & PS 7. |
| `P1` | `lib/cooldown-fallback.js`, `workflow/common.ps1`, `plugins/factory-auto-router.js`, `workflow/sync-providers.ps1`, `workflow/allowlist.json` | Uppercase colliding alias returned `AMBIGUOUS_MODEL_ALIAS` in JS while PS returned `True`; exact matches bypassed canonical collision detection; real `allowlist.json` held legacy duplicate `cohere/north-mini-code-1-0` alongside `1.0`. | Added `resolveCanonicalAllowlistModel` (JS) & `Resolve-CanonicalAllowlistModel` (PS) scanning the full provider-scoped canonical group before exact match; updated `validateRuntimeModelAdmission`, `isModelAvailableInMap`, `resolveAllowlistModelMeta`, `Test-AllowedModelRef`, and `sync-providers.ps1`; deduplicated legacy `cohere/north-mini-code-1-0` in `workflow/allowlist.json` (keeping benchmark-backed `1.0`, `COLLISIONS=0`). | RED: `PROVX/AMB-1.2.5` returned `Valid=True` in PS. GREEN: Suite `46c` JS/PS parity + `06-AllowlistCompliance` PASS (`104` model refs, `0` collisions). |
| `P1-A` | `lib/cooldown-fallback.js` | Project config with `fallback_models` only replaced inherited `agents` map with `{}`, wiping global `executor` safety ceilings (`1` attempt, `1s`). | Removed `replaceAgentsWithEmpty ? {}`; `clampAgentMap` strips only inherited `fallback_models` chains while preserving all inherited per-agent caps (`max_fallback_attempts`, `max_total_fallback_seconds`, `timeout_seconds`, `cooldown_seconds`, `max_recovery_dispatches_per_session`) with case-insensitive key matching. | RED: `agents` wiped to `{}`. GREEN: Suite `46d` (`attemptCount=1` -> `max_attempts_reached`; `elapsedFallbackMs=1500` -> `fallback_budget_exceeded`; stricter overrides preserved). |
| `P1-C` | `plugins/factory-auto-router.js` | `trySiblingKeyRetry` called `bindSessionKey` prematurely, exposing sibling key B in `model.request` before `switchModel` ran. | Removed premature `bindSessionKey` from `trySiblingKeyRetry`; reserved `providerKeyCursor` synchronously and carried `selectedKeyId`/`selectedKeyPoolLen`/`advanceCursor:false` in pending plan; revalidated live key presence & cooldown in `dispatchPlannedFallback` and `safeSwitchModel`; checked `disposed`/session generation before & after `await switchModel` before committing `sessionSelectedKeys`. | RED: key B bound prior to dispatch. GREEN: Suite `46e` (`Promise.all`, pre-dispatch non-exposure, post-dispatch exposure, failed switch, removed key, `dispose()`, zero secret leaks). |
| `P1-D` | `plugins/factory-auto-router.js` | `lastEmittedUsageMessageID` only stopped consecutive duplicates, so `m1 -> m2 -> m3 -> m1` double-counted `46` tokens as `92`. | Replaced single field with bounded per-session `accountedUsageKeys` `Set` (max `512`, FIFO eviction), keyed by `stepMsgId` (+ optional `::step:<id>`), updated only after valid non-null extraction (confirmed `0` deduped; malformed/unavailable not locked out), cleared on `session.deleted` and `dispose()`. | RED: delayed replay doubled `46` -> `92`. GREEN: Suite `46f` JS & PS `factory-status.ps1 -Json` exact `74` tokens (`t1` `46+10+3+5` + `t2` `10`, zero prompt sentinel leak). |
| `P1-E` | `lib/output-compressor.js`, `workflow/test-deploy.ps1` | Bare `{code:"ENOENT"}` and unrelated executable sharing `rtk` basename triggered duplicate execution. | Replaced `matchesExecutablePath` with `matchesExactExecutablePath` (requires absolute normalized path, platform case rules, never basename-only); `isConfirmedRtkLaunchFailure` requires `rtkPath`, structured launch code, `spawn*` syscall, and exact normalized executable identity. | RED: bare `ENOENT` & wrong-path `rtk.exe` returned `true`. GREEN: Suite `46g` (`12` single-execution cases + `1` two-execution confirmed spawn fallback + `--output=x` rejected + spaces + kill switch + Linux case sensitivity). |
| `P2-A` | `workflow/test-deploy.ps1` | Dedicated Pass 3 behavioral regression coverage required across all 8 defect classes without weakening Suites `1`–`45`. | Preserved Suites `1`–`45` (incl. Suite `39` `296` count & 14 original `45b` cases); added Suite `46` (`46a`–`46h`). Disclosed targeted test upgrades: Suite `33` line `4800` (canonical resolver), Suite `44` lines `7786`/`7788`/`7905` (structured spawn identity + negative bare-`ENOENT`), Suite `45d` line `8490` (`active_preset` in valid fixture), Suite `46e` dummy key string (`synth-nv-key-*`). | FULL `46 / 46` suites PASS on PS 5.1 (`441.6s`) & PS 7.7.1 (`428.7s`). |
| `P2-B` | `README.md`, `ai-collab/rounds/008/decision.md`, `ai-collab/rounds/008/codex-review.md` | Keep historical baseline dates intact while recording Pass 3 results, `46 / 46` count, and pending independent review status. | Updated current suite count to `46 / 46`, archived Pass 2 audit & Pass 3 evidence cleanly, preserved historical Round 008 report line untouched, marked Pass 3 re-audit **PENDING**. | `10-SecretAndGitHygiene` PASS; `git diff --check` clean. |

### Pass 3 Verification Matrix (Final Working Tree)

| Command | Runtime | Exit Code | Duration | Exact Summary |
|---|---|---|---|---|
| `.\workflow\test-deploy.ps1` (Suites `1`–`46`) | Windows PowerShell `5.1.26100.10248` | `0` | `441.6s` | `[PASS] All 46 isolated ... Pass-3 final remediation Suite 46 (46a-46h) assertions succeeded.` |
| `.\workflow\test-deploy.ps1` (Suites `1`–`46`) | PowerShell `7.7.1` | `0` | `428.7s` | `[PASS] All 46 isolated ... Pass-3 final remediation Suite 46 (46a-46h) assertions succeeded.` |
| `.\workflow\health-check.ps1 -OfflineCatalogOnly` | PS `5.1` & PS `7.7.1` | `0` / `0` | `~4s` | `SUMMARY: PASS=12 WARN=1 FAIL=0` (`06-AllowlistCompliance` PASS, `10-SecretAndGitHygiene` PASS) |
| `.\workflow\v24-feature-proof.ps1` | PS `5.1` & PS `7.7.1` | `0` / `0` | `0.4s` / `0.9s` | `[PASS] Checkpoint 2.0, Watchdog, Skill Router, Task Graph DAG, Output Compressor, Daily Quota: OK` |
| `node .\workflow\compression-benchmark.mjs --json` | Node `v24.15.0` | `0` | `<1s` | `allProtectedLinesKept=true`, `shellSummary.reductionPct=94.3`, `cavemanComparison.reductionPct=77.2` |
| Production `.ps1` parser + ASCII scan | PS `5.1` & PS `7.7.1` | `0` | `<2s` | `TOTAL=12 PROD_ERRS=0 NON_ASCII=0` under `workflow/`; negative fixture retains `NEG_FIXTURE_ERRS=3` |
| `node --check` (4 modified JS modules) | Node `v24.15.0` | `0` | `<1s` | `SYNTAX=0,0,0,0` |
| `"cost":0` regex scan & tmp cleanup check | PowerShell | `0` | `<1s` | `COST_REGEX_HITS=0`, `0` leftover `ocf-*` / `s46*` dirs |

---

## 5. Codex Re-Audit #3 (Pass 3 Review) & Pass 4 Remediation

- **Codex Pass 3 Re-Audit Verdict**: `NEEDS FIXES (1 P0, 3 P1, 2 P2)`
  - **Passed in Pass 3**: `P0-A` (fresh dispatch admission & malformed/missing `active_preset` fail-closed), `P1-C` (transactional sibling-key binding), `P1-D` (nonconsecutive delayed telemetry deduplication).
  - **Remaining Findings Addressed in Pass 4**: `P0-B`, `P1`, `P1-A`, `P1-E`, `P2-A`, `P2-B`.

### Pass 4 Remediation Table

| ID | Scope / Files | Root Cause / Pass 3 Finding | Pass 4 Fix | Exact Verification |
|---|---|---|---|---|
| `P0-B` | `workflow/common.ps1`, `workflow/sync-providers.ps1` | Identity extraction broke on first field, allowed unrelated events to satisfy model identity, missed top-level vs nested `sessionID`/`messageID` conflicts, allowed `text` marked as user input, and did not support slash-bearing slugs paired with a separate provider ID. | Exhaustive `Get-ProbeModelIdentities` & `Get-ProbeCorrelationIds` (no `break`); reject top-level vs nested provider/model/session/message conflicts; reject `text` with `user`/`system`/`tool`/`input` role/partType/direction/source; require identity on the correlated `(PONG, step_finish)` inference itself; support slash-bearing slugs (`org/free-coder`) when separate verified `providerID` matches; keep `missing_model_identity` in `pending_unverified_candidates` (`$newlyPending.Add`) and out of `models`/fallback chains. | Suite `46b` **25-case** real `sync-providers.ps1 -ProbeLive` matrix PASS on PS `5.1` & PS `7.7.1` (asserts `$LASTEXITCODE -eq 0`, exact `admitted`/`pending`/`excluded` states in `allowlist.json` & positive fallback placement in `opencode-fallback.jsonc`). |
| `P1` | `lib/cooldown-fallback.js`, `workflow/common.ps1` | JS `/\d/` matches ASCII `[0-9]` only, while .NET/PowerShell `\d` matches Unicode `\p{Nd}`, causing divergence on non-ASCII version digits. | Changed both `canonicalizeModelAlias` and `ConvertTo-CanonicalModelAlias` to explicit ASCII `([0-9])-([0-9])`. Preserved uppercase/exact-match collision rejection, provider namespaces, and sole `cohere/north-mini-code-1.0` entry (`COLLISIONS=0`). | Suite `46c` JS & PS parity PASS across ASCII and non-ASCII digits (Arabic-Indic `U+0661`/`U+0662` & Fullwidth `U+FF11`/`U+FF12`). |
| `P1-A` | `lib/cooldown-fallback.js`, `plugins/factory-auto-router.js` | Case-sensitive agent keys & missing runtime enforcement of `max_recovery_dispatches_per_session` (incl. after `session.step.ended`). | Exported `getNormalizedAgentConfig` (case-insensitive, strictest merge); normalized all `agents` keys to lowercase in `clampAgentMap`; propagated/clamped global & per-agent `max_recovery_dispatches_per_session` across `readFallbackConfig`, `planUnifiedFallback`, `resolveRoleTimeoutMs`, and `resolveMaxSessionRecoveries`; enforced `isSessionRecoveryCapExceeded` at top of `dispatchPlannedFallback` and inside `hooks.retry`. | Suite `46d` (global `Executor` with `fallback_models`-only and `agents:{}` overlays, stricter valid override, default cap preserved) + Suite `46h` (mocked session `cap=1` stops before 2nd dispatch even after `session.step.ended`, logs `fallback_recovery_cap_exceeded`). |
| `P1-E` | `lib/output-compressor.js`, `workflow/test-deploy.ps1` | Structured-result branch treated `meta.syscall` as optional (`if (meta.syscall !== undefined ...)`). | Required `typeof meta.syscall === "string" && /^spawn/i.test(meta.syscall.trim())` alongside exact normalized absolute `meta.executable` path in `isConfirmedRtkLaunchFailure`. | Suites `44`, `45h`, `46g` verify `1` execution for bare `ENOENT`, wrong path, and result metadata without `syscall`; `2` executions for confirmed thrown/result `spawn*` launch failures with exact RTK path. |
| `P2-A` | `workflow/test-deploy.ps1` | Strengthen `46b` exit/file/fallback assertions, add held-`switchModel` `model.request` check in `46e`, add named `46h` assertions, preserve Suites `1`–`45`. | Expanded `46b` to 25 cases with exit-code + exact 3-bucket + positive fallback assertions; added deferred-Promise `switchModel` hold check in `46e`; added dedicated named `46h` block & assertion; updated disclosed `syscall` positive+negative fixtures in Suites `44` & `45h`. | FULL `46 / 46` PASS on PS `5.1.26100.10248` (`407.2s`) & PS `7.7.1` (`371.1s`). |
| `P2-B` | `ai-collab/rounds/008/codex-review.md`, `ai-collab/rounds/008/decision.md`, `README.md` | Reconcile header status, replace pending Re-Audit `#3`, separate negative fixture parser results for PS 5.1 vs PS 7, label offline CLI availability & exact warning counts. | Updated header to Pass 1–4 remediated (pending Re-Audit `#4`), preserved dated historical Sections 1–4 verbatim, archived Pass 3 re-audit & Pass 4 matrix below, reported negative fixture separately (`PS 5.1: 3 errors`, `PS 7: 0 errors`). | `10-SecretAndGitHygiene` PASS; `git diff --check` clean. |

### Pass 4 Verification Matrix (Final Working Tree — `HEAD 430ee60`)

| Command | Runtime / Version | Exit Code | Duration | Exact Summary / CLI Availability |
|---|---|---|---|---|
| `.\workflow\test-deploy.ps1` (Suites `1`–`46`) | Windows PowerShell `5.1.26100.10248` | `0` | `407.2s` | `[PASS] All 46 isolated ... Pass-3 final remediation Suite 46 (46a-46h) assertions succeeded.` |
| `.\workflow\test-deploy.ps1` (Suites `1`–`46`) | PowerShell `7.7.1` | `0` | `371.1s` | `[PASS] All 46 isolated ... Pass-3 final remediation Suite 46 (46a-46h) assertions succeeded.` |
| `.\workflow\health-check.ps1 -OfflineCatalogOnly` | Windows PowerShell `5.1.26100.10248` | `0` | `~4s` | `SUMMARY: PASS=12 WARN=1 FAIL=0` (`11-OpenCodeCli` resolved `opencode v2.5.1`; `12-LiveCatalogCheck` skipped via `-OfflineCatalogOnly`) |
| `.\workflow\health-check.ps1 -OfflineCatalogOnly` | PowerShell `7.7.1` | `0` | `~4s` | `SUMMARY: PASS=12 WARN=1 FAIL=0` (`11-OpenCodeCli` resolved `opencode v2.5.1`; `12-LiveCatalogCheck` skipped via `-OfflineCatalogOnly`) |
| Production `.ps1` parser + ASCII scan | Windows PowerShell `5.1.26100.10248` | `0` | `<2s` | `PS51_PROD TOTAL=12 PROD_ERRS=0 NON_ASCII=` |
| Production `.ps1` parser scan | PowerShell `7.7.1` | `0` | `<2s` | `PS7_PROD TOTAL=12 PROD_ERRS=0` |
| Intentional negative fixture (`workflow/model-benchmark-tasks/executor-ps51/check-env.ps1`) | PS `5.1.26100.10248` / PS `7.7.1` | `0` | `<1s` | Reported separately: `PS51_NEG_FIXTURE check-env.ps1 ERRS=3` · `PS7_NEG_FIXTURE check-env.ps1 ERRS=0` |
| `node --check` (4 modified JS modules) | Node `v24.15.0` | `0` | `<1s` | `SYNTAX=0,0,0,0` |
| `node .\workflow\compression-benchmark.mjs --json` | Node `v24.15.0` | `0` | `<1s` | `allProtectedLinesKept=true`, `shellSummary.reductionPct=94.3`, `cavemanComparison.reductionPct=77.2` |
| `"cost":0` regex scan & tmp cleanup check | PowerShell | `0` | `<1s` | `0` hits; `0` leftover `ocf-*` / `s46*` dirs |

---

## 6. Codex Re-Audit #4 & `v2.5.1` Hotfix Closure

> **Status**: Codex Re-Audit `#4` is **superseded by owner-directed 2-round cross-family `debate-review` + `babysit-pr` merge gate on PR `#26`** before merging `#22`–`#26` into `main` (no fabricated Codex verdict).

### `v2.5.1` Hotfixes Added On Top of Pass 1–4
- **`auto` stickiness after fallback** (`plugins/factory-auto-router.js`): Updates `autoSessions` to the chosen base model strictly after `switchRes.switched === true` when the session was already in `auto` mode.
- **Strict `401` auth failure detection** (`workflow/connect-free-providers.ps1`): Extracted `Test-ProviderAuthFailureOutput` matching real HTTP/status/key auth failures only (prevents benign `401` substrings in timestamps/IDs/tokens from deleting valid keys).
- **Egyptian dialect regex fix** (`workflow/model-benchmark.mjs`): Changed `hasEgyCue` from character class `[...]` to alternation group `(?:...)`.
- **`cohere` Trial reclassification & demotion** (`workflow/allowlist.json`, `opencode-fallback.jsonc`, `workflow/sync-providers.ps1`, `workflow/connect-free-providers.ps1`, `workflow/PROVIDERS-CATALOG.md`): Documented non-commercial Trial key (`1,000 req/month` cap), moved `cohere/*` to Tier 3 (`role_scores < 70`), and regenerated `opencode-fallback.jsonc` via `New-PresetFallbackConfig` preserving round-robin order.
- **Suite `47` (`47a`–`47d`)** (`workflow/test-deploy.ps1`): Added behavioral regressions for all 4 hotfixes; Suites `1`–`46` passed on both PS `5.1` and PS `7.7.1`, and Suite `47` passed isolated on both editions after test-fixture alignment (final full `47/47` merge gate runs on PR `#26` head SHA prior to merging).

### GitHub Contribution & Closure Checklist
- [x] Archive Codex Audit `#1` and Re-Audits `#1`–`#3` with Pass 1–4 remediation evidence.
- [x] Add `v2.5.1` hotfixes and Suite `47` (`47a`–`47d`).
- [ ] Run 2-round cross-family `debate-review` + `babysit-pr` on PR `#26` and fix any confirmed blockers.
- [ ] Pass final `47/47` `test-deploy.ps1` and `health-check.ps1 -OfflineCatalogOnly` on PS `5.1` & PS `7.7.1`.
- [ ] Merge stacked PRs `#22` -> `#23` -> `#24` -> `#25` -> `#26` into `main` using `--merge`.
