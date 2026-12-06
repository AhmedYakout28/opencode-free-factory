# Round 004 — Architecture Decision Document & A/B Plan (`v2.3` Co-Design)

- **Round**: `004` (`v2.3` Speed × Quality Optimization)
- **Branch / PR**: `ai/round-004` / PR `#2` -> `main` (`a7e03ef`)
- **Gate**: **Gate 1 (Design & Review Only — awaiting Codex sign-off before any Gate 2 runtime PRs)**
- **Companion Evidence**: [`codex-review.md`](./codex-review.md) & [`codex-review-brief.md`](./codex-review-brief.md)

---

## 1. Point-by-Point Disposition of Codex Gate-1 Review

| Review Item | Status | How Resolved in Round 004 |
|---|---|---|
| Telemetry correction #1 (denominators) | `ACCEPTED` | [`codex-review-brief.md`](./codex-review-brief.md) distinguishes combined subagent session-minutes (`841.9m`: `executor 90.8%`, `auditor 9.2%`) from `maestro` wall-clock (`588.8m`). |
| Telemetry correction #2 (session IDs & roles) | `ACCEPTED` | All `19` sessions (`1 maestro + 8 auditor + 10 executor`) enumerated with exact `ses_*` IDs and consistent role classifications. |
| Telemetry correction #3 (DB vs provider billing) | `ACCEPTED` | `db_cost = $0.0000` reported strictly as DB-recorded cost; external provider billing statements explicitly marked `UNVERIFIED`. |
| Telemetry correction #4 (causal vs observed) | `ACCEPTED` | Round 003 vs Round 004 framed strictly as an observed cross-project comparison, never a controlled causal benchmark. |
| Telemetry correction #5 (reproducible evidence) | `ACCEPTED` | Sanitized `node:sqlite` queries and PowerShell log extraction commands documented; offline Lighthouse/axe scores marked `UNVERIFIED`. |
| P1 Adaptive Executor Effort (`#medium` vs `#high`) | `ACCEPTED` | Prioritized at P1 with mandatory variant/router behavior audit + A/B experiment before altering defaults. |
| P1 Contract-First Verification | `ACCEPTED` | Prioritized at P1; explicit executable checks in `01-plan.md`, keeping independent `auditor` sign-off intact. |
| P1 Reusable Browser QA Harness | `ACCEPTED` | Prioritized at P1; expands checks to catch visual regressions exposed in `seera-coffee` PNGs (skip-link visibility, sticky header overlap). |
| P2 DCP Threshold (`65%` vs `50%`) | `ACCEPTED` | Default remains `65%`; gated behind controlled A/B experiment (Section 3.2). |
| P2 Selective Skill Routing + Telemetry | `ACCEPTED` | Task-scoped primary craft skill selection + bundled vs host vs community-installed counters. |
| P2 Progress & Inactivity Monitor | `ACCEPTED` | Non-destructive activity/gap telemetry with inactivity warnings instead of fixed wall-clock kills. |
| P3 `/brainstorm` Optional Workflow | `ACCEPTED` | Scoped as optional interactive pre-plan command while keeping `/build` autonomous and untouched. |

---

## 2. Prioritized `v2.3` Architecture Decision Matrix

### P0 — Newly Discovered Runtime & Orchestration Blockers (Elevated Above Speed Tuning)

| Proposal | Options & Trade-Offs | Risks & Mitigations | Measurable Acceptance Criteria |
|---|---|---|---|
| **P0.1 Eliminate Fallback ↔ Router Ping-Pong Loop** | **Option A**: Patch `opencode-runtime-fallback` in npm cache to read `factory-auto-cooldown.state.json`. *Con*: fragile across cache updates.<br>**Option B (Recommended)**: Make repo-owned `factory-auto-router` the unified cooldown authority — normalize cooldown state reads, track `configuredChain()` index-0 primary skip logic cleanly, and strip cooled models from effective dispatch/fallback selection without brittle npm cache edits. | *Risk*: Silent fallback chain starvation if all free models cool simultaneously.<br>*Mitigation*: Explicit last-resort fallback warning + deterministic cooldown expiry sort (`earliest-expiry` next). | `0` ping-pong round-trips (`kilo/openrouter -> cooled opencode primary -> kilo`) in simulation/replay tests; `cooldown_preempt` prevents repeat calls to cooled primaries for full cooldown duration (`10.2h` / actual expiry). |
| **P0.2 Workspace Containment & Single-Executor Lock** | **Option A**: Prompt guidance only (status quo — failed in Phase 4, costing `333.8m` & `8.07M` tokens on sibling repo grep).<br>**Option B (Recommended)**: Enforce deliverable-root scoping on `grep`/`glob`/file tools inside `/build` phases, enforce **at most 1 active `executor`** per phase/fix sequence, and mandate end-of-run cleanup of temp QA files and preview HTTP processes. | *Risk*: Blocking cross-repo template lookup when genuinely needed.<br>*Mitigation*: Explicit allowlist parameter or `maestro`-only pre-plan read before Phase 1 starts. | `0` sibling-repo grep calls during `/build`; max `1` active `executor` per phase unless a disjoint sharded read-only check is specified; `0` stray `.md`/`.mjs` QA scripts or orphaned HTTP servers left in deliverable directory. |

### P1 — Quality-Per-Minute Core Improvements

| Proposal | Options & Trade-Offs | Risks & Mitigations | Measurable Acceptance Criteria |
|---|---|---|---|
| **P1.1 Verify Router Variant Handling & Adaptive Effort** | **First Audit Step (Required)**: Verify why Phase 4 ran `tokenharbor/deepseek-v4-flash:free#low` — map exact interaction between `opencode-fallback.jsonc` per-agent variants, `factory-auto-router`, and `opencode` runtime.<br>**Target Design**: Test `#medium` default on Phase 1–N implementation while escalating automatically to `#high` for complex state/pricing/security logic or any `FIX` re-audit loop, keeping cross-family primary diversity (`maestro`, `executor`, `auditor` on distinct families). | *Risk*: Lowering effort blindly increases first-pass audit rejections and wipes out wall-clock savings.<br>*Mitigation*: Keep `#high` baseline untouched until A/B Experiment 1 clears all quality gates. | Verified variant trace across agent config -> plugin -> DB `message.data`; Experiment 1 achieves higher quality-per-minute without lowering first-pass audit acceptance rate. |
| **P1.2 Contract-First Verification in `01-plan.md`** | Require each phase in `01-plan.md` to declare concrete executable checks (CLI command + DOM/logic invariant + negative/empty-content assertions). `executor` runs and logs command output before handoff; `auditor` independently re-executes and reviews source + visuals. | *Risk*: Brittle string-matching checks or self-audit rubber-stamping.<br>*Mitigation*: Assert structural invariants (e.g., every `<h3>`/`<h2>` card/step has non-empty sibling text, zero placeholder bytes) and forbid `auditor` from skipping independent checks. | `100%` of phases contain runnable contract checks; catches defects like `about.html` L122/L152 empty sections prior to Phase 5 polish. |
| **P1.3 Unified Deterministic Browser + Layout QA Harness** | Replace `16+` ad-hoc `qa-*.mjs` scripts and `121`-call fragmented shell loops with **one** repo-managed Playwright script reusing existing local browser tooling (zero new runtime npm dependencies). Checks: console/page errors, HTTP `>=400` failures, `naturalWidth === 0` images, RTL `scrollWidth <= innerWidth`, **sticky header / `<h1>` collision & non-`:focus` visible skip-link bounding-box checks**, critical user flows (filters + cart totals), plus full-page screenshots. | *Risk*: Environment lacking local Chromium/Playwright binary.<br>*Mitigation*: Preflight browser availability check with structured `UNVERIFIED` status if binary unavailable rather than noisy partial scripts. | Reduces browser QA tool calls per audit from `40–121` to `<= 3` deterministic runs while detecting visual geometry bugs missed by text-only DOM checks. |

### P2 — Context, Skill & Observability Tuning

| Proposal | Options & Trade-Offs | Risks & Mitigations | Measurable Acceptance Criteria |
|---|---|---|---|
| **P2.1 DCP Prune Threshold (`65%` vs `50%`)** | Keep `65%` production default during Gate 2 initial PRs; evaluate `50%` solely via Experiment 2. | *Risk*: Over-aggressive pruning at `50%` drops earlier schema/CSS decisions, causing subtle regressions (`about.html`-style omissions). | Promote `50%` only if Experiment 2 shows lower latency/compaction interrupts with zero regression in context retention or rework rate. |
| **P2.2 Selective Skill Routing & Telemetry** | Classify skills into **core** (`concise-output`, `strict-verification`, `systematic-debugging`), **task-scoped craft** (max `1` primary domain skill by task match unless multi-domain justified), and **community-installed** (lazy-matched by task tags rather than prompt bloat). Add counter logs distinguishing `bundled` vs `host` vs `community` skill loads. | *Risk*: Missing a helpful community skill.<br>*Mitigation*: Clear index table with 1-line triggers in `AGENTS.md` (already discovered dynamically via `deploy.ps1`). | Skill-load logs classify `bundled` / `host` / `community` (`100%` attribution); `>=1` task-matched community skill activates on relevant workloads without prompt bloat. |
| **P2.3 Non-Destructive Subagent Progress & Inactivity Monitor** | Track `started_at`, `last_event_at`, `elapsed_min`, `idle_gap_sec`, and `tool_count` per active subagent session in heartbeat/logs. Emit warning events when `idle_gap_sec` exceeds threshold (e.g., `180s` stalled grep/transport) and log phase checkpoints — **never** terminate a healthy subagent purely on total wall-clock elapsed. | *Risk*: False-positive warnings during slow large file writes or reasoning pauses.<br>*Mitigation*: Warning-only telemetry on long quiet gaps + diagnostic dump of last active tool call so `maestro` or human sees *where* time goes. | Captures exact gap root cause (e.g., distinguishing `1,331s` transport stall vs active multi-file editing) with `0` forced terminations of healthy sessions. |

### P3 — Workflow Ergonomics & Backlog Hardening

| Proposal | Summary & Scope | Acceptance Criteria |
|---|---|---|
| **P3.1 Optional `/brainstorm` Command** | Interactive pre-planning discovery command (asks target audience, branch details, visual direction, optional features, then writes seed brief for `/build`). Keeps `/build` `100%` autonomous with zero prompt interrupts. | Passing `/brainstorm` smoke test; `/build` behavior completely unchanged when invoked directly. |
| **P3.2 PowerShell Diagnostics Determinism** | Use explicit `[StringComparer]::Ordinal` sorting in repo diagnostics/manifest scripts and add atomic file reload retry if transient write locks occur. | Passes `health-check.ps1` and cross-edition CI (`PS 5.1` + `PS 7.7+`) cleanly. |

---

## 3. Controlled A/B Experiment Plans (Before Changing Defaults)

Both experiments run **after** P0 fixes (`Ping-Pong` + `Workspace Containment`) land, so measurement reflects real model/plugin tradeoffs rather than retry noise or sibling-repo grep stalls.

### 3.1 Experiment 1 — Adaptive Executor Effort (`#medium` vs `#high`)
- **Hypothesis**: `#medium` default on clean Phase implementation + automatic `#high` escalation on `FIX` rounds or flagged complexity reduces wall-clock latency without degrading first-pass audit acceptance.
- **Control (`A`)**: Current `executor` primary `#high` across all phases (after P0 fixes).
- **Treatment (`B`)**: `executor` `#medium` default for initial phase execution; auto-escalate to `#high` when contract complexity flag is set (auth, pricing math, RTL state engine) or on any `FIX` round.
- **Comparable Workload**: Fixed 2-phase web + interactive state benchmark fixture (run `>= 2` repetitions per arm in the same provider quota window).
- **Tracked Metrics**:
  1. `maestro` wall-clock minutes and `executor` active session-minutes.
  2. First-pass audit `PASS` rate (`%` of phases approved without `FIX` loop).
  3. Total defects found by independent `auditor` + deterministic browser/layout QA harness.
  4. Total rework minutes + tokens (`input`, `output`, `reasoning`, `cache_read`).
- **Promotion Gate**: Promote `#medium` default **only if** quality-per-minute improves AND first-pass acceptance + final defect count are non-inferior (`<=` defects, zero regressions in pricing/RTL logic).

### 3.2 Experiment 2 — DCP Context Prune Threshold (`65%` vs `50%`)
- **Hypothesis**: Lowering DCP threshold from `65%` to `50%` cuts peak prompt bloat and `compaction.interrupted` risk on multi-page tasks, OR triggers premature forgetting and rework.
- **Control (`A`)**: `65%` threshold (current baseline).
- **Treatment (`B`)**: `50%` threshold (same model/effort config locked across A and B).
- **Comparable Workload**: Representative multi-file, `>100`-tool-call build task mirroring `Phase 3`/`Phase 4` depth.
- **Tracked Metrics**:
  1. Context retention errors (dropped earlier spec constraints, duplicate file reads, missing sections).
  2. `compaction.interrupted` count and prune invocation count.
  3. Turn latency (`p50` / `p95`) and total wall-clock time.
  4. Audit `FIX` rounds attributable to forgotten context.
- **Promotion Gate**: Adopt `50%` **only if** context retention errors and context-loss rework do not increase relative to `65%` while improving latency/stability.

---

## 4. Proposed Gate-2 PR Split (Blocked Pending Codex Sign-Off)

No runtime edits will begin until Codex signs off on Gate 1 (`PR #2`):
1. **PR-A (P0 Stability & Containment)**: Ping-pong loop elimination (`opencode-runtime-fallback` / `factory-auto-router` cooldown authority sync), workspace containment guard, single-executor phase lock, clean artifact/server teardown.
2. **PR-B (P1 Verification & QA Harness)**: Contract-first `01-plan.md` template/auditor check + unified Playwright browser & RTL visual-geometry QA command.
3. **PR-C (P2/P3 Observability, Skills & Ergonomics)**: Subagent progress/inactivity telemetry, selective community skill routing telemetry, `/brainstorm` command, PS ordinal hardening — followed by controlled A/B Experiments 1 & 2 and data-backed default decisions.
