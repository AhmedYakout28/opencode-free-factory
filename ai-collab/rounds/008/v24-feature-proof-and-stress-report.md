# Round `008` — `v2.4` Feature Proof, Stress Test Forensic Report & Hillclimb Comparison

- **Date**: `2026-12-23`
- **Repository Baseline**: `v2.4.1` (`313b935`, PR #21 merged)
- **Live OpenCode CLI**: `opencode v2.5.1` (`strict-free-no-copilot`)
- **Live Config**: `~/.config/opencode` (still on `v2.4.x` until `v2.5` PRs #22–#26 are merged and deployed)

---

## 1. Forensic Breakdown — User Stress Test (`factory-stress-lab`, `2026-12-16`)

From `<projects-root>\.opencode\work\factory-stress-lab\STRESS-TEST-REPORT.md` cross-checked against live `~/.config/opencode/telemetry/events.jsonl` (**1,698 total sampled events**, **1,580 belonging to `factory-stress-lab`**):

| Metric | Observed Evidence | Proof Source |
|---|---|---|
| **Mode & Result** | `FULL-2-GATE` — Plan Audit `APPROVE`, Phase 1 `PASS` (16 pytest, `compileall` 0), Phase 2 `PASS` (README + 15 routes), **0 fix rounds** | `STRESS-TEST-REPORT.md` |
| **Step Progress Telemetry** | **1,530** `session_step_completed` events | `events.jsonl` |
| **Workspace Guard (Active!)** | **37** `workspace_containment_blocked` events (incl. the diagnosed sibling-root read block `<projects-root>\factory-stress-lab` while session was bound to `<projects-root>\noor-dental`) | `events.jsonl` + `factory-auto-router.log` |
| **Watchdog Stall Detector (Active!)** | **4** `watchdog_stall_detected` + **4** `watchdog_stall_action` events | `events.jsonl` |
| **Executor Concurrency Guard (Active!)** | **3** `executor_concurrency_blocked` events (stale executor `ses_d83ed0d67ffeHNiicLHAj3KHWe` interrupted cleanly to release the lease) | `events.jsonl` + `STRESS-TEST-REPORT.md` |
| **Auto-Router (`opencode/auto`)** | `auto_route`: `executor -> opencode/flint-v1.1-free (score=84)` + `1` `auto_route_inherited` | `events.jsonl` |

**Why did `v2.4` feel invisible?**
Because by design (Decision D3 in Round `007`), `v2.4` rejected adding a local web dashboard/HTTP server. All new features (`telemetry`, `watchdog`, `executor-guard`, `skill-router`, `checkpoint`, `task-graph`) run silently behind the scenes unless you inspect them via `/factory-status`, `.\workflow\factory-status.ps1`, or `.\workflow\v24-feature-proof.ps1`. The 1,580 real events above prove they actively ran and protected the build.

---

## 2. How to See & Test Every `v2.4` / `v2.5` Feature

| Command | What It Shows / Tests |
|---|---|
| `.\workflow\v24-feature-proof.ps1` | Strictly read-only proof script: status snapshot, live `events.jsonl` breakdown, in-memory verification of Checkpoint 2.0, Watchdog, Skill Router (conflict exclusion), Task Graph DAG, Output Compressor, and Daily Quota |
| `/factory-status` (in OpenCode) or `.\workflow\factory-status.ps1` | Live active preset, primaries, cooldowns, executor lease, checkpoints, last route explanation, compression savings (`tokens_saved_estimate`, `compression_ratio`), and approximate daily quota |
| `/brainstorm <idea>` (in OpenCode) | Strictly read-only spec discovery writing `.opencode/work/<slug>/00-spec.md` |
| `/build <task>` (in OpenCode) | Checkpoint-backed 3-role build (`maestro -> executor -> auditor`) |
| `/resume` (in OpenCode) | Crash-safe resume from highest verified checkpoint (`auditor_passed` vs `executor_done_unaudited`) |
| `node workflow/compression-benchmark.mjs` | Deterministic before/after token savings benchmark across 4 shell fixtures + `caveman-mode` report |

---

## 3. Stress Test #5 — New Project (`<projects-root>\v25-stress5-app`, `strict-free-no-copilot`)

- **Prompt**: Build a zero-dependency bilingual Arabic/English (`RTL`/`LTR` toggle) Pomodoro & task prioritizer micro-app (`src/logic.mjs`, `index.html`, `test/logic.test.mjs`) and run Node's test runner.
- **Invocation**: `Invoke-OpenCodeCaptured` (`--auto --archived --format json -m opencode/auto -- <prompt>`, timeout `180s`, `opencode-cli.exe v2.5.1`).
  - *CLI finding*: Without `--` before the prompt, `opencode run` rejected the literal token `--test` inside the prompt text as `Unrecognized flag: --test`. Adding `--` resolved it cleanly.
- **Session ID**: `ses_d5b4425b2ffeuN3jCgrKwdBxkx`
- **Verified Live `auto_route` Telemetry**:
  - `target`: `opencode/flint-v1.1-free` (`score=84`, `p95=10,307ms`, `runnerUp=opencode/mimo-v2.6-flash-free` `p95=26,162ms`)
  - `excludedCounts`: `costClassGate=7`, `slowExecutorP95=42`, `notInLiveCatalog=1`, `cooldown=0`
  - `adaptiveRanking`: `enabled=false` (confirming Phase 4 opt-in stays off)
- **Execution Outcome (Honest Report)**:
  - **DB Cost**: `$0.0000` (`cost=0` in `step_finish`; external provider billing remains `UNVERIFIED_EXTERNAL_BILLING`).
  - **Completed Steps**: Step 1 completed (`18,058` input, `9,651` output, `384` cache-read tokens; tools executed: `skill` completed, `read` completed).
  - **Timeout**: Wall time hit `180.3s` (`TimedOut=True`, `ExitCode=124`, `StdErrLen=0`) mid-step-2 before files were written, because the free upstream model took `~135s` for Step 1 alone under current load.
  - **Conclusion**: Routing, billing gates (`costClassGate=7`), explainability, `skill`/`read` tools, and `$0` metering all worked live end-to-end; completing a full multi-file app build on a single 180s shot requires a larger timeout budget or faster provider window.

---

## 4. `v2.5` Compression Benchmark (`workflow/compression-benchmark.mjs`)

| Fixture | Before (tok) | After (tok) | Saved % | Protected Lines Kept |
|---|---:|---:|---:|---|
| `npm-test-noisy-fail` | 4,935 | 63 | 98.7% | 100% |
| `git-diff-large-hunk` | 5,069 | 62 | 98.8% | 100% |
| `find-project-files` | 5,523 | 732 | 86.7% | 100% |
| `build-repeated-warnings-ts-error` | 5,210 | 90 | 98.3% | 100% |
| **Shell Total** | **20,736** | **946** | **95.4%** | **100%** |
| `caveman-mode` report | 462 | 106 | 77.2% | 100% facts |

---

## 5. Hillclimb Comparison — Ahmed Nagdy vs Official Anthropic

Both skills are installed on secondary storage (zero downloads on OS drive), wrapped in Antigravity (`~/.gemini/config/skills/`), and mirrored to OpenCode (`~/.config/opencode/skills/`):

| Dimension | `design-hillclimb` (Ahmed Nagdy) | `anthropic-hillclimb` (`anthropics/skills`: `eval-hillclimb`, `cost-hillclimb`, `build-eval`, `eval-audit`) |
|---|---|---|
| **Repo Source** | `amElnagdy/design-hillclimb` (`<skills-repos-root>\design-hillclimb`) | `anthropics/skills` (`skills/claude-api/shared/evals/`, `<skills-repos-root>\anthropic-eval-hillclimb`) |
| **Best Use Case** | **Visual UI polish** from screenshots | **General eval/prompt/agent/cost/latency optimization** |
| **Evaluation Method** | Blind multi-model **visual council** scoring screenshots | Train/test split + **paired-difference CI noise floor** + build-variance check + harness integrity hash |
| **Iteration Rule** | Double baseline (`0` & `0b`) -> reversible edits -> keep only on strict majority win with zero drop > noise | 1 lever per round -> staircase `model x effort` walk -> keep only if train & held-out test beat noise |
| **Cost Policy in Our Setup** | Free image-capable judges only (never score your own work) | Free/local eval harnesses only (`model-benchmark.mjs`, `compression-benchmark.mjs`, Vitest/Pytest) |
| **Verdict** | **Best for UI screens** | **Stronger overall for engineering, prompts, benchmarks & cost** — keep both, use each where it fits |
