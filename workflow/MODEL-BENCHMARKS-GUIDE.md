# Model Benchmarks, Provenance & 3-Stage Efficiency Routing Reference

> **Purpose**: Every primary assignment, fallback chain, and `opencode/auto` routing decision in `opencode-free-factory` combines **measured Stage 1+2 task correctness**, **tool-call accuracy**, **`p50`/`p95` latency**, **token efficiency**, **cross-family diversity**, and **verified `$0/0` pricing**.
> **Billing Proof Notice**: Local `opencode.db` cost (`$0.0000`) is **not** proof of zero external billing. External provider billing remains `UNVERIFIED_EXTERNAL_BILLING` unless explicitly verified on the provider's billing console.

---

## 1. Evidence & Provenance Legend (5 Distinct Evidence Layers)

Every model entry in [`allowlist.json`](./allowlist.json) separates its evidence sources cleanly so no heuristic estimate or vendor claim is ever confused with a measured benchmark on this host:

| Evidence Layer | Meaning & Scope | Where Stored |
|---|---|---|
| **`1. Vendor-Published Benchmark`** | Public SWE-bench Verified, LiveCodeBench, or Artificial Analysis ranges from vendor cards/leaderboards across varying harnesses (`mini-SWE-agent`, `Droid`, `OpenHands`). **Not** measured on our host. | `score_provenance.published_benchmark` |
| **`2. Internal Live PONG Probe`** | Single short-turn sanity check via `opencode-cli.exe run` verifying auth, key validity, and basic text completion (`2888–25625ms`). **Never proof of coding capability.** | `score_provenance.live_probe` / `stage1:screen_latency` |
| **`3. Internal Real-Task Benchmark`** | Identical Stage 1 (`latency`, `tool_call`, `mini_code`) + Stage 2 (`maestro_plan_arch`, `executor_bugfix_tests`, `executor_refactor_ps51`, `auditor_diff_review`, `writing_en_ar`) tasks in isolated disposable sandboxes with real `node --test` and PS 5.1 verification. | [`MODEL-BENCHMARK-RESULTS.md`](./MODEL-BENCHMARK-RESULTS.md) + [`model-benchmark-results.json`](./model-benchmark-results.json) + `benchmark_evidence` |
| **`4. Measured Provider Latency`** | Repeated-sample `ttft_p50`, `p50`, `p95`, and output `tokens_per_sec` per **`model + provider`** route (`sample_count`, `confidence`). | `benchmark_evidence.latency_ms` |
| **`5. Heuristic Estimate`** | Integer `role_scores` (`0–100`) used **only** as fallback weights when `benchmark_evidence.sample_count < 5` or `stage2_quota_blocked: true`. Once `sample_count >= 5`, `benchmark_evidence.measured_scores` takes precedence automatically in both `workflow/common.ps1` and `plugins/factory-auto-router.js`. | `role_scores.{maestro,executor,auditor}` |

---

## 2. `v2.3.5` Measured Role-Specific Results (`152` Live Runs across `24` Routes)

Full per-run raw telemetry is archived in [`model-benchmark-results.json`](./model-benchmark-results.json) and summarized in [`MODEL-BENCHMARK-RESULTS.md`](./MODEL-BENCHMARK-RESULTS.md).

### Top Measured Finalists (`8` Identical Real Tasks Each)

| Model + Provider Route | Samples | Conf | Pass | Tool | Rel. | TTFT p50 | p50 (ms) | p95 (ms) | Out TPS | `maestro_score` | `executor_score` | `auditor_score` | `writing` | Key Benchmark Finding |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `cohere/north-mini-code-1.0` | 8 | `high` | 88% | 100% | 100% | 3446 | **7529** | 36790 | 35.2 | 91 | **89** | 81 | 100 | **#1 Measured `executor`**: fastest `p50` (`7.5s`), passed both coding & PS 5.1 tasks |
| `nvidia/nvidia/nemotron-3-ultra-550b-a55b` | 8 | `high` | **100%** | 100% | 100% | 6963 | 21114 | 55591 | 17.2 | 89 | 87 | **93** | 100 | **#1 Measured `auditor`**: passed `8/8` (`100%` defect detection, zero false positives) |
| `amd-tokenlab/DeepSeek-V4-Flash` | 8 | `high` | 75% | 100% | 100% | 4505 | 18586 | **28627** | 39.3 | **92** | 81 | 86 | 65 | **#1 Measured `maestro` backup**: lowest DeepSeek `p95` (`28.6s`), `1M` ctx |
| `tokenharbor/deepseek-v4.1-flash:free` | 8 | `high` | 75% | 100% | 100% | 4411 | 13603 | 39919 | **64.1** | 90 | 81 | 88 | 100 | Fastest output (`64.1 tok/s`), `1M` ctx, passed planning in `13.6s` |
| `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | 8 | `high` | 88% | 100% | 100% | 4755 | 25024 | 52335 | 26.7 | 89 | 82 | 86 | 100 | Passed planning, bugfix, PS 5.1, writing, and `3/3` Stage 1 (`1M` ctx) |
| `tokenharbor/deepseek-v4-flash:free` | 8 | `high` | 75% | 100% | 100% | 5677 | 17364 | 55694 | 50.0 | 86 | 77 | 79 | 100 | Clean Stage 1+2 secondary gateway |
| `google/gemini-3.5-flash-lite` *(opt-in)* | 8 | `high` | 75% | 100% | 75% | 4351 | 14986 | 60803 | 20.5 | 22 | 76 | **92** | 100 | Resolved Google latency conflict: `2888ms` PONG / `p50=14986ms` (`6.4s` diff audit, `1M` ctx; timed out `>75s` planning) |
| `amd-tokenlab/DeepSeek-V4.1-Flash` | 8 | `high` | 75% | 100% | 100% | 4659 | 19850 | 44566 | 30.1 | 86 | 75 | 77 | 0 | Passed Stage 1 + bugfix/PS 5.1/plan; failed JSON writing check |
| `amd-tokenlab/Qwen3.8-27B` | 8 | `medium` | 63% | 100% | 63% | 5942 | 12517 | 58249 | 21.1 | 21 | 72 | 12 | 100 | Passed `3/3` Stage 1 & PS 5.1; timed out at `75s` on bugfix/plan/audit |

### Key Demotions & Quota-Blocked Findings (`v2.3.5`)

- **`nvidia/minimaxai/minimax-m3.1-flash` DEMOTED (`94` heuristic -> `55` measured)**: Fast PONG (`1899–6371ms`) masked `5/8` timeouts (`>40s` Stage 1 mini-code, `>75s` on all 4 Stage 2 engineering/audit tasks -> `38%` reliability).
- **`kilo/recursive/flint-v1.1:free`, `kilo/nvidia/nemotron-3-ultra-550b-a55b:free`, `inferx/Qwen3.6-35B-A3B-FP8` DEMOTED (`0/3` Stage 1)**: Timed out `>35s–40s` across all 3 Stage 1 probes (`executor_score: 3–30`).
- **`groq/openai/gpt-oss-120b` & `groq/qwen/qwen3.8-27b` INELIGIBLE FOR LARGE PROMPTS**: Failed `3/3` with live **HTTP 413** (`8,000 TPM` / `7,000 ITPM` vs `~11.4K–12.1K` input tokens in OpenCode's first-turn agent context).
- **`pendra/deepseek-v4-flash` EXCLUDED**: Failed `3/3` Stage 1 probes (`2.6–2.8s`) and free tier carries personal-use restriction.
- **`inferall/*` HIT HTTP 402 ON LIVE RUNS**: Passed Stage 1 (`3/3`), then hit **HTTP 402 `25/25 free calls used today (00:00 UTC reset, $5 raises to 50/day)`** mid-Stage-2.
- **Built-in `opencode/*` (`flint-v1.1-free`, `deepseek-v4.1-flash-free`, `iceman-free`, `mimo-v2.6-flash-free`)**: `flint-v1.1-free` (`p95=10.3s`), `deepseek-v4.1-flash-free`, and `mimo-v2.6-flash-free` passed `3/3` Stage 1, while `iceman-free` passed `2/3` (40s mini-code timeout). Back-to-back Stage 2 sequential stress (`20` consecutive `opencode/*` runs) triggered transient OpenCode Zen burst exhaustion (confirmed recovered 12s later via `Pong!` probe on `opencode/flint-v1.1-free`). Accordingly, built-in `opencode/*` entries retain `confidence: "low"`, `stage2_quota_blocked: true` in `allowlist.json` rather than polluting measured rankings.

---

## 3. How `opencode/auto` & Subagent Routing Work (`v2.3.5` Upgrade)

OpenCode auto-discovers `plugins/factory-auto-router.js`, exposing **`Auto (Free Factory - Best per Role & Effort)`** (`opencode/auto`):

1. **Evidence Precedence + Latency Tie-Breaking**:
   - `getModelRoleScore()` uses `benchmark_evidence.measured_scores.<role>_score` whenever `sample_count >= 5` and `!stage2_quota_blocked`, automatically prioritizing proven reliability & task correctness over speculative heuristics.
   - Ties and near-ties sort by lowest measured `benchmark_evidence.latency_ms.p95`, and throttled routes (`p95 > 45000ms`) are de-prioritized behind healthy alternatives when available.
2. **Parent `opencode/auto` Subagent Inheritance**:
   - Previously, `subagent.execute` launched `executor` and `auditor` on their static `agents/*.md` models even when the parent `maestro` ran on `opencode/auto`.
   - `v2.3.5` tracks child sessions spawned from `opencode/auto` parents (`inheritedAutoChildren`) and dynamically routes `executor` to the #1 measured fast coder while passing `excludeFamily` to `auditor` so `auditor` stays cross-family!
   - Non-auto sessions continue respecting static `agents/*.md` assignments unless pre-empted by an active cooldown.
3. **Bounded Per-Role Timeout & Total Fallback Budget (`lib/cooldown-fallback.js`)**:
   - `executor` / `build` arm `timeout_seconds = 60` with `max_total_fallback_seconds = 180`; `auditor` uses `75s / 210s`; `maestro` / `plan` uses `90s / 240s` (global default `210s`).
   - Prevents worst-case `19 x 90s = 28.5m` retry cascades and cleanly returns `fallback_budget_exceeded` once a turn's fallback budget elapses.
   - Standard `Retry-After` seconds and HTTP `401`/`402`/`403` provider-wide lockouts are parsed cleanly (see [PROVIDER-ERROR-POLICY.md](./PROVIDER-ERROR-POLICY.md)).

---

## 4. Controlled A/B Optimization (`v2.4` Phase 4 — Opt-In Only)

- **Opt-In Adaptive Route Ranking (`OPENCODE_ADAPTIVE_RANKING=true`)**: Implemented in [`lib/adaptive-ranking.js`](../lib/adaptive-ranking.js) and disabled by default (`false`).
  - Aggregates rolling post-deployment telemetry (`session_step_completed`, `fallback_dispatched`, `cooldown_recorded`, `watchdog_stall_detected`, `route_outcome`) per `provider/model`.
  - **Anti-Oscillation & Sample Gates**: Stays inactive (`delta = 0`) below `ADAPTIVE_MIN_SAMPLES = 10` runs, damps minor fluctuations inside `ADAPTIVE_HYSTERESIS_POINTS = 4`, and caps adjustment to `±ADAPTIVE_MAX_DELTA = 12` points while never admitting unverified models, overriding `strict-free-no-copilot`, or weakening `excludeFamily` cross-family diversity.
- **Controlled `opencode-dcp` A/B Protocol (`55%` vs `65%` vs `75%`)**: `opencode.json` preserves `maxContextLimit: "65%"` by default. `evaluateDcpAbExperiment` recommends changing away from `65%` **only** when a candidate arm has `>= 5` samples, saves `>= 5%` tokens, preserves or improves `auditFirstPassRate`, and does not increase `avgReworkCount`.
- **Reproducible Offline A/B CLI**: Run `node workflow/model-benchmark.mjs --ab-dcp-report <runs.json>` or `--ab-adaptive-report <runs.json>` to audit candidate arms before enabling defaults. Local `opencode.db` cost (`$0.0000`) stays strictly separate from `UNVERIFIED_EXTERNAL_BILLING`.

---

## 5. Intentional Negative Benchmark Fixture Exception (PS 5.1)
- Exact path: `workflow/model-benchmark-tasks/executor-ps51/check-env.ps1`
- This file **intentionally** contains bash-style `&&` and `2>/dev/null` syntax for the `executor_refactor_ps51` benchmark task so coding agents can be graded on fixing it for Windows PowerShell 5.1.
- All **production** `.ps1` scripts across the repository must parse cleanly on both Windows PowerShell 5.1 and PowerShell 7 (enforced repo-wide in `workflow/test-deploy.ps1` Suite 44 with this single exact-path exception only).

## 6. Sources Referenced
- [`MODEL-BENCHMARK-RESULTS.md`](./MODEL-BENCHMARK-RESULTS.md) & [`model-benchmark-results.json`](./model-benchmark-results.json) (direct reproducible host runs on `2026-12-13`)
- [SWE-bench Leaderboards](https://www.swebench.com/) (external vendor cards only)
- [OpenCode Official Models Docs](https://opencode.ai/docs/console/models/) & local OpenCode `v2.4.5` catalog.
