# Round 004 — Gate-1 Review from Codex (Archived Verbatim)

- **Round**: `004`
- **PR**: `#2` (`ai/round-004` -> `main` @ `a7e03ef`)
- **Review Phase**: Gate 1 (Forensic Audit & `v2.3` Speed × Quality Co-Design)
- **Archived Scope**: Initial Round 004 brief covering Phases 1–3 (`11` sessions / `199.2m` interim snapshot).

---

## Verbatim Review Comments

> I reviewed the Round 004 Seera Coffee forensic report and the current PR #2 independently.
>
> The v2.2 results are promising: 2 quota errors across 619 messages, zero recorded cost, no compaction storms, 32 skill loads, and live proof of 54ms cross-provider failover and Turn-0 cooldown pre-emption.
>
> However, I want to tighten the forensic report and the v2.3 proposal before implementation.
>
> ## 1. Correct the telemetry report
>
> Please address these inconsistencies:
>
> 1. The report says Executor consumed 185.5m (~93% of non-orchestrator time). Based on the table, Executor = 185.5m and Auditor = 43.6m, so Executor is approximately 81% of combined subagent time, or 93% of Maestro's 199.2m wall-clock duration. Correct the denominator and wording.
> 2. Reconcile the session count. The summary says 1 Maestro + 4 Executor + 6 Auditor = 11, while the detailed table appears to show 1 Maestro + 3 Executor + 7 Auditor sessions. Provide exact session IDs and classify every session consistently.
> 3. Clearly distinguish DB-recorded cost from independently verified provider billing.
> 4. Describe the 99% quota-error reduction as an observed comparison, not a controlled causal benchmark, because Round 003 and Round 004 used different projects/workloads.
> 5. Add sanitized raw evidence or reproducible extraction queries for the key metrics: session counts, durations, message counts, token totals, quota errors, skill loads, and failover events.
>
> Do not fabricate missing evidence. Mark anything that cannot be independently reproduced as unverified.
>
> ## 2. My v2.3 priorities
>
> I agree with the six proposed levers, with these refinements:
>
> **P1 — Adaptive Executor Effort**
> - Test `#medium` as the default against `#high` on comparable tasks.
> - Measure wall-clock time, first-pass audit acceptance, defects, token usage, and rework.
> - Escalate to `#high` for complex logic, security-sensitive work, failed verification, or fix rounds.
> - Do not assume the current auto-router dynamically controls a statically pinned Executor model. Verify the actual OpenCode routing/variant behavior first.
> - Preserve cross-family primary diversity.
>
> **P1 — Contract-First Verification**
> - Every phase must have explicit, executable acceptance checks in `01-plan.md`.
> - Executor must run them before submitting its report.
> - Auditor must still independently verify the implementation; self-checks must never replace the audit.
> - Avoid fake or overly literal assertions.
>
> **P1 — Reusable Browser QA Harness**
> - Replace fragmented browser CLI calls with one reusable deterministic command.
> - Cover console errors, failed requests, broken images, RTL overflow, and critical interactions.
> - Avoid adding unnecessary dependencies if the existing browser tooling can be reused.
>
> **P2 — DCP Threshold**
> - Do not lower 65% to 50% without evidence.
> - Run an A/B comparison on a representative large task and measure context retention, latency, compaction behavior, and rework.
>
> **P2 — Selective Skill Routing**
> - Activate community skills based on task type.
> - Prefer one primary craft skill per task, with additional skills only when justified.
> - Add telemetry distinguishing bundled skills from community-installed skills.
>
> **P2 — Progress and Timeout Monitoring (additional proposal)**
> - Track each subagent's start time, last activity, phase duration, and waiting time.
> - Add progress checkpoints and configurable inactivity warnings.
> - Do not kill a healthy long-running task solely because it exceeds a fixed duration.
>
> **P3 — /brainstorm**
> - Add it as an optional interactive workflow.
> - Keep `/build` fully autonomous and unchanged.
>
> ## 3. Required next steps
>
> 1. Let the current Seera Coffee run finish and capture the final Phase 4/5 results, final audit verdict, and actual completion time.
> 2. Update the forensic report with the corrections above.
> 3. Produce a concise v2.3 architecture decision document comparing the proposed options, trade-offs, risks, and measurable acceptance criteria.
> 4. Recommend an A/B experiment plan for Executor effort and DCP before changing defaults.
> 5. Keep this as a design/review gate. Do not implement v2.3 runtime changes yet.
>
> Do not push directly to main, merge PR #2, or make unapproved runtime changes.
>
> I want a technically honest review focused on measurable quality per minute, not speed improvements that silently reduce output quality.


---

## Gate-1 Follow-Up Review (Scope Narrowing & Option B Finding)

Archived from Codex's independent review of commit `ec8ecebd8c` on PR `#2` (including PR inline findings):

### PR #2 Inline Findings on `ec8ecebd8c`
- **P1 — Define how Option B controls the fallback chain (`ai-collab/rounds/004/decision.md#L35`)**: As written, Option B does not specify how the router can remove cooled models from the fallback plugin's dispatch chain. The current `factory-auto-router` registers provider-transform, `retry`, and `prompt` hooks, but does not control the fallback plugin's in-memory `configuredChain()`; centralizing cooldown reads in the router alone would therefore leave the fallback plugin able to retry its cooled primary. Specify an integration that owns or changes fallback dispatch before recommending Option B as the P0 fix.
- **P2 — Parse and time-filter the event logs (`ai-collab/rounds/004/codex-review-brief.md#L208`)**: Those commands cannot reproduce the stated run-window counts: `appendAutoLog` writes compact JSON, so splitting its lines on whitespace and grouping by the third token does not group cooldown events by type; neither command filters timestamps, and the fallback command counts all matching historical dispatches. Parse each record as JSON and filter on `ts` before grouping or counting.
- **P2 — Qualify the zero-cost completion claim (`ai-collab/rounds/004/codex-review-brief.md#L74`)**: The report marks external provider billing as `UNVERIFIED`, so this run establishes only that `db_cost` was `$0.0000`, not that completion had zero actual cost.

### Verbatim Approval & Narrowed `v2.3` Mandate

> I completed an independent review of the latest Round 004 report, repository state, runtime router code, and the latest PR #2 review findings.
>
> I approve moving toward v2.3 implementation, but with a narrowed scope:
>
> **v2.3 = Stability, Reliability, and Measurable Performance.**
>
> Do not implement optional productivity features or architectural expansions.
>
> ### Gate 1 corrections required before implementation
> 1. Resolve the latest Codex finding regarding Option B: `factory-auto-router` currently cannot control the fallback plugin's internal `configuredChain()` dispatch. Do not proceed with the proposed unified cooldown design until a concrete integration mechanism is specified and verified.
> 2. Correct the event-log extraction commands: Parse each JSON log record, filter by the actual test time window using `ts`, group by event type, and reproduce the reported fallback and cooldown counts.
> 3. Qualify all cost statements: `$0.0000` means DB-recorded cost only; external provider billing remains UNVERIFIED.
> 4. Update the PR description to reflect the final 19-session report rather than the interim 11-session snapshot.
>
> ### PR-A — P0 Runtime Fixes (Start Here)
> - **A. Fallback / Router Cooldown Consistency**: Identify exact installed fallback plugin implementation and version; establish which component owns fallback dispatch and cooldown decisions; prevent dispatch to a model/provider while persisted cooldown is active; avoid fragile direct edits to an npm cache; preserve deterministic last-resort behavior when all eligible providers are cooled; add regression tests for model-level cooldown, provider-wide cooldown, restart persistence, cooldown expiry, and all-candidates-cooled behavior; prove no fallback/router ping-pong occurs during the full cooldown window.
> - **B. Workspace Containment**: Enforce active project/deliverable root for file discovery and search operations; prevent accidental traversal into sibling repositories or unrelated workspace directories; test execution when OpenCode is launched from a parent directory containing multiple repositories; allow explicit, narrow cross-repository access only when deliberately authorized.
> - **C. Executor Concurrency and Cleanup**: Enforce at most one write-capable Executor per phase/fix sequence; prevent duplicate or overlapping Executor launches; ensure temporary QA artifacts and preview HTTP processes are cleaned up on success, failure, cancellation, and interruption; add tests for duplicate launch attempts and cleanup behavior.
>
> ### Strict Scope Restrictions
> No Checkpoint/Resume, no Watchdog feature, no advanced tracing/dashboard, no Parallel Execution feature, no `/brainstorm`, no selective community skill expansion, no DCP threshold change without A/B evidence, no unrelated refactoring. Do not merge PR #2 or push directly to main.
