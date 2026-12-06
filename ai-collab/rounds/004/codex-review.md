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
