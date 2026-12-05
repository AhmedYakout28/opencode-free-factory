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
