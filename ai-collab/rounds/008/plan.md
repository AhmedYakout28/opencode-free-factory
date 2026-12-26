# Round `008` Gate-1 Plan — OpenCode Free Factory `v2.5`

- **Baseline**: `main` @ `313b935` (`v2.4.1`, PR #21 merged)
- **Branch**: `ai/round-008` (docs first; code PRs branch from it, one per phase)
- **Theme**: token savings (RTK + Caveman), verified free providers, optional OmniRoute gateway, daily quota visibility
- **Hard rules**: Fail-Closed `$0`, zero new ports/daemons/web dashboard, zero hardcoded paths, zero npm deps, no merge without human OK

## Tooling used for planning
- `graphify` AST map (`graphify-out/`, git-ignored, ~727 nodes) — query with `graphify def|callers|outline` instead of reading big files.
- Key integration points found: `plugins/factory-auto-router.js` `ctx.tool.transform` (shell tool wrapper ~L2582), `lib/telemetry.js` (`emitTelemetryEvent`, `summarizeTelemetry`), `lib/skill-router.js`, `workflow/test-deploy.ps1` (Suite 38 is last).

## Phases (4 small PRs)
| PR | Scope | Main files |
|---|---|---|
| PR-1 | `lib/output-compressor.js` (JS fallback + optional `rtk` via `PATH`/`OPENCODE_RTK_BIN`), router shell-output hook, telemetry `tokens_saved_estimate`/`compression_ratio`, `skills/caveman-mode` (<35 lines) | `lib/output-compressor.js`, `plugins/factory-auto-router.js`, `lib/telemetry.js`, `lib/skill-router.js`, `workflow/deploy.ps1`, `commands/factory-status.md`, `workflow/factory-status.ps1`, Suite 39 |
| PR-2 | Provider expansion behind `tos_policy` + `hard_stop_verified` gates; `-ProbeLive`; permanent exclusion list | `workflow/allowlist.json`, `workflow/connect-free-providers.ps1`, `PROVIDERS-CATALOG.md`, Suite 40 |
| PR-3 | Optional `omniroute` gateway (opt-in) + multi-key pool cooldowns | `connect-free-providers.ps1`, `health-check.ps1`, `lib/cooldown-fallback.js`, Suite 41 |
| PR-4 | Daily quota counter, compression benchmark, docs | `lib/telemetry.js`, `factory-status.*`, `test-deploy.ps1`, `README.md`, guides |

## PR-1 design: compressor safety contract
1. Input: `{ command, stdout, stderr, exitCode }`. Output: `{ text, compressed, ratio, savedChars, engine }`.
2. **Never-drop lines** (case-insens): `error|fail|failed|exception|traceback|panic|fatal|ERR!|warn(ing)?` , `file:line(:col)`, `at <fn> (<file>:<l>:<c>)`, `exit code`, `FAIL`, `✗|✖`, lines in a diff hunk header `@@`, and +/-3 context lines around each.
3. Self-check: after compression every protected line from the input MUST appear in the output; otherwise return the original (fail-open on content, never lossy on errors).
4. Non-zero exit or stderr present -> compression limited to dropping duplicate/progress noise only.
5. Min size gate: below 1500 chars, do not compress.
6. `rtk` engine: resolved only via `OPENCODE_RTK_BIN` or `PATH`; for commands it supports it is used as *command rewrite* (`rtk git status`) ONLY when safe; otherwise JS engine. Any rtk failure -> JS engine -> original.
7. Telemetry: `tool_output_compressed {command, engine, charsBefore, charsAfter, tokens_saved_estimate (chars/4), compression_ratio}`; no output text is logged.

## Acceptance checks
- `.\workflow\health-check.ps1` and `.\workflow\test-deploy.ps1` pass on PS 5.1 and PS 7 for every PR.
- Property tests: random noisy logs with injected error lines never lose them.
- Reviews per PR: clean-code-guard, test-guard, docs-guard, debate-review, babysit-pr. **No merge before human approval.**

## Side workstreams
1. **Maestro read root bug**: diagnose first (see decision D6), fix only read/glob/grep root resolution.
2. **v2.4 Feature Proof** script + Stress Test #5 on a NEW project, free providers only.
3. **Hillclimb**: install `amElnagdy/design-hillclimb` on `D:`; Anthropic equivalent only if found in the official repo.
4. **Skill sync rule**: any newly installed skill also goes to `install-community-skills.ps1` + `lib/skill-router.js` + `deploy.ps1`.
