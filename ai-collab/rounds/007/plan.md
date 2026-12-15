# Round `007` Gate-1 Architecture Plan — OpenCode Free Factory `v2.4`

- **Repository**: `AhmedYakout28/opencode-free-factory`
- **Actual Baseline (`main`)**: `v2.3.7` @ `05a147f2e3a788cd016ecef68804769863c0d9be` (`PR #14` merged `2026-12-15`, resolving stale `v2.3.4` reference in the initial brief)
- **Planning Branch**: `ai/round-007` (Docs & Architecture Gate 1 ONLY — zero production code changes until approved)
- **Live Host Target**: `~/.config/opencode` (`opencode v2.4.5`, deployed with `free-plus-google` opt-in; repo remains strictly `strict-free-no-copilot`)

---

## 1. Executive Summary & Locked Human Constraints

`v2.3.0–v2.3.7` stabilized multi-provider routing (`factory-auto-router.js` + `cooldown-fallback.js`), workspace/executor guards (`workspace-guard.js`, `executor-guard.js`), evidence-backed benchmarking (`workflow/model-benchmark.mjs`), and deterministic browser QA (`workflow/browser-qa.mjs`).

`v2.4` transforms the Factory into a **resilient, transparent, skill-smart, self-diagnosing system** governed by three explicit human design decisions captured during Gate-1 `grill-me`:

1. **No Local Web Dashboard**: All observability, status, checkpoint, route, and diagnostic details stay directly **inside OpenCode** (command + inline progress + read-only PowerShell CLI), avoiding HTTP servers, ports, or background daemons.
2. **Quality-First Orchestration (Bounded Latency, Single Code Writer)**: Free models suffer from reasoning errors and conflict risks under concurrent writes. Therefore:
   - Parallelize **read-only** discovery/audits safely,
   - Keep **Single-Writer Executor** mandatory (postpone `parallel_writers` multi-worktrees for code edits),
   - Achieve practical wall-clock speedups via **Checkpoint/Resume 2.0** (never repeat verified phases), **Watchdog** stall recovery, and **per-phase selective skills** instead of blind concurrency.
3. **Role-Mapped Global & GitHub Skills (`1–3` Skills per Task)**: Surface curated GitHub & host skills (`karpathy-skills`, `ponytail`, `clean-code-guard`, `test-guard`, `docs-guard`, `grill-me`, `archify`, `graphify`, `playwright-skill`, `awesome-design-md`, `diagram-design`, `humanizer`, `rtk`) cleanly inside OpenCode without bloating `AGENTS.md` or triggering conflicting meta-frameworks (`gsd`, `bmad-method`, `addy-agent-skills`, `ecc`).

---

## 2. Deliverable 1 & 2 — Feature Inventory & Reconnaissance Matrix (`v2.3.7` Baseline)

| ID | Proposed `v2.4` Feature | Current Classification | Verified Existing Evidence (`path:line` / module) | `v2.4` Action |
|---|---|---|---|---|
| **A** | **Checkpoint & Resume 2.0** | **2. Partially implemented** | `commands/resume.md:1-13`, `agents/maestro.md:48-57`, `.opencode/work/<slug>/STATE.md` (prose markdown only; no schema, atomic write, hash/artifact check, or `EXECUTOR_DONE_UNAUDITED` vs `AUDITOR_PASSED` lock) | **Extend**: add `lib/checkpoint.js` (`checkpoint.v1.json` atomic rename, artifact + Git SHA validation, corrupt recovery, duplicate-resume guard) + sync `STATE.md` & `commands/resume.md` |
| **B** | **Factory Watchdog** | **3. Completely missing** *(only recovery cap exists)* | `plugins/factory-auto-router.js:353-369` (`isSessionRecoveryCapExceeded`), `lib/executor-guard.js:63-100` (PID identity tracking for owned previews) | **Add lean module**: `lib/watchdog.js` consuming telemetry heartbeats/timestamps; distinguishes slow models/cooldowns/active tools vs true stalls; notifies `maestro` + bounded Checkpoint retry; NEVER kills unverified PIDs |
| **C** | **Structured Tracing & Observability** | **2. Partially implemented** | `plugins/factory-auto-router.js:588-625` (`appendAutoLog` -> `factory-auto-router.log`), `workflow/model-benchmark.mjs` (`model-benchmark-results.json`) | **Extend**: `lib/telemetry.js` (versioned schema `v:1` JSONL in `~/.config/opencode/telemetry/`, correlation IDs `workflowId`/`projectSlug`/`phase`/`sessionID`, secret/key/env redaction, bounded rotation `maxFiles`/`maxBytes`, safe concurrent appends) |
| **D** | **Progress Monitoring (In-OpenCode)** | **2. Partially implemented** | `agents/maestro.md:89-93` (manual `STATE.md` updates), subagent completion notices | **Extend**: event-derived phase timeline, elapsed timers, active model/blockers emitted from telemetry + checkpoint state (zero fake `%` or guessed ETAs) |
| **E** | **Safe Parallel Execution** | **4. Partial / Split Scope** | `lib/executor-guard.js:7-76` enforces strict single write-capable executor (`isWriteCapableAgent`); read-only `auditor`/research are unobstructed | **Split**: **(E1) Accepted**: Dependency DAG + **Safe Read-Only Parallelism** (parallel research/checks/audit prep); **(E2) Postponed**: Multi-worktree `parallel_writers` postponed per quality-first decision |
| **F** | **Factory Dashboard (Web Server)** | **4. Rejected** | — *(CLI/diagnostic needs served better inside OpenCode)* | **Reject Web UI**: Per user decision, zero `localhost` HTTP server/daemon; deliver all operational state via **Feature H (`/factory-status` + `factory-status.ps1`)** + Checkpoint/Progress views inside OpenCode |
| **G** | **`/brainstorm` Command** | **3. Completely missing** *(only `Step 0.5` 2-question check)* | `agents/maestro.md:67`, `commands/build.md:1-16` | **Add**: `commands/brainstorm.md` (`grill-me`-style design-tree discovery producing `.opencode/work/<slug>/00-spec.md`, strictly read-only, hands off cleanly to `/build`) |
| **H** | **Factory Status & Doctor (`/factory-status`)** | **2. Partially implemented** | `workflow/health-check.ps1:1-531`, `workflow/switch-models.ps1 -List`, `workflow/connect-free-providers.ps1 -StatusOnly` | **Extend**: `commands/factory-status.md` + `workflow/factory-status.ps1` (read-only unified OpenCode + CLI operational snapshot: version, plugins, active route, cooldowns, leases, checkpoints, watchdog alerts, recent redacted errors, config drift) |
| **I** | **Route Explainability** | **2. Partially implemented** | `plugins/factory-auto-router.js:400-510` (`selectOptimalRoute`), `MODEL-BENCHMARKS-GUIDE.md:51-65` | **Extend**: emit compact decision trace (`selected`, `reason`, `source`, `effort`, `excludedCandidates` counts/codes, `cooldown` blocks, `measured p95`/`score`) into `lib/telemetry.js` + `/factory-status` |
| **J** | **Adaptive Model Quality & Provider Intelligence** | **2. Partially implemented** | `workflow/allowlist.json` (`benchmark_evidence.sample_count >= 5`), `plugins/factory-auto-router.js:295-330` (`getModelRoleScore`) | **Research / Gate on A/B (Phase 4)**: rolling post-`v2.3.7` runtime outcome recorder (`toolSuccessRate`, `timeoutRate`, `auditFirstPassRate`, `p95`) behind feature flag (`OPENCODE_ADAPTIVE_RANKING=true`), hysteresis + `minSamples >= 10`, fail-closed zero-billing |
| **K** | **Selective Skill Routing & Role-Mapped Global/GitHub Skills** | **2. Partially implemented** | `AGENTS.md:12-23`, `workflow/common.ps1:1215-1340` (`Get-DiscoveredLocalSkills`), `workflow/install-community-skills.ps1:29-120` (10 curated skills), `workflow/deploy.ps1:222-230` | **Extend (High Priority)**: add `lib/skill-router.js` (`1–3` skills/task, metadata & conflict checks, anti-override guard), categorized packs in `install-community-skills.ps1`, compact baseline rules in `AGENTS.md`/`agents/*.md`, optional `-IncludeGeminiSkills` sync in `deploy.ps1` |
| **L** | **Adaptive DCP Optimization** | **2. Partially implemented** | `opencode.json:5-15` (`opencode-dcp`, `maxContextLimit: "65%"`, protects `.opencode/work/**`), `agents/*.md` `prune` rules | **Gate on A/B (Phase 4)**: keep `65%` untouched in Phases 1–3; run controlled Phase 4 A/B telemetry comparison (`55%` vs `65%` vs `75%`) measuring tokens saved vs re-reads/rework |
| **M** | **High-Value Hygiene Polish (`workspace-guard.js` Windows `grep` regexes)** | **2. Bug spotted in logs** | `lib/workspace-guard.js:678-693` (`branchHasEscape` calls `path.isAbsolute(branch)`, which returns `true` on Windows for regexes starting with `\` like `\.dispatch\s*=`) | **Fix in Phase 1**: distinguish `grep` regex tokens with leading regex escapes (`\.`, `\$`, `\[`, `\d`, `\w`, `\s`) from OS filesystem paths while keeping `..`, UNC `\\host`, `C:\`, `~`, and URL/shell containment strict |

---

## 3. Deliverable 3 — Proposed `v2.4` Architecture & Module Ownership

```text
Existing Authoritative Core (Extended, Never Duplicated)
  plugins/factory-auto-router.js  <-- orchestration integration, route picker, explainability, hooks
  lib/cooldown-fallback.js        <-- cooldown persistence & retry budgets (unchanged authority)
  lib/executor-guard.js           <-- single-writer lease & verified owned PIDs (authoritative)
  lib/workspace-guard.js          <-- containment guard (+ Windows grep regex escape polish)
  .opencode/work/<slug>/          <-- workflow STATE.md + 00-spec.md + 01-plan.md + checkpoint.v1.json

New Focused v2.4 Modules (Single Responsibility, Zero New Daemons, Zero External npm Deps)
  lib/telemetry.js                <-- shared redacted JSONL event store (~/.config/opencode/telemetry/)
  lib/checkpoint.js               <-- atomic versioned checkpoint state machine & artifact validator
  lib/watchdog.js                 <-- event/heartbeat stall detector + bounded recovery advisor
  lib/skill-router.js             <-- task + role selective skill recommender (1-3 skills, safety guard)
  commands/factory-status.md      <-- in-OpenCode operational view & diagnostics (/factory-status)
  commands/brainstorm.md          <-- read-only grill-me style spec discovery (/brainstorm)
  workflow/factory-status.ps1     <-- read-only PS 5.1/7 Doctor & runtime summary (optional -Json)
```

### Architecture Rules
- **Single Telemetry Sink**: `lib/telemetry.js` replaces fragmented logging and serves Progress Monitoring, `/factory-status`, `lib/watchdog.js`, and Route Explainability from one event stream.
- **Zero-Secret Redaction Pipeline**: Before any write to JSONL or `checkpoint.v1.json`, `telemetry.js` runs recursive key + regex redaction (stripping `API_KEY`, `Authorization`, `x-goog-api-key`, bearer tokens, `tl-`/`ifu_`/`pdr_`/`sk-`/`AIza`/`gho_`/`ghp_` tokens, `auth.json`/`service.json` contents, and full raw user prompts by default unless truncated hash/preview).
- **Graceful Degradation**: All hooks inside `plugins/factory-auto-router.js` guard optional OpenCode CLI APIs (`typeof ctx.model?.list === "function"`, optional step/tool events) and degrade cleanly without throwing on older runtimes.

---

## 4. Deliverable 4 — Role × Skill & Curated Pack Architecture

### 4.1 Role-Specific Skill Assignment Matrix (Quality × Quota Efficiency)

| Role | Always-On Baseline (Ultra-Lean) | On-Demand Task-Triggered Skills *(Hard Cap: Max 1–3 Loaded per Task)* | Explicitly Excluded / Dormant |
|---|---|---|---|
| **`maestro`** *(Orch + Planner)* | `concise-output` *(+ `caveman` when routed to verbose thinkers like `GLM`/`Nemotron-Ultra`)* | **`brainstorming`** / **`grill-me`** *(unclear scope)*; **`archify`** / **`graphify`** / **`understand-anything`** *(large unfamiliar repo scan before multi-file reads)*; **`arabic-web-design-media`** + **`ui-ux-pro-max`** / **`awesome-design-md`** *(planning web/UI specs)* | `gsd`, `bmad-method`, `addy-agent-skills`, `ecc` *(competing workflow loops conflict with Maestro Step-0 & 1-Strike rules)* |
| **`executor`** *(Coder — Single Writer)* | `concise-output` + compact baseline guardrails (*think first, YAGNI, surgical diffs, PS 5.1 `;`/`2>$null`, `rtk` on verbose git/test/build CLI*) | **`karpathy-skills`** *(multi-file features/refactors)*; **`systematic-debugging`** + **`test-driven-development`** *(bugfixes & test-first work)*; **`frontend-design`** + **`impeccable`** / **`design-taste-frontend`** + **`arabic-web-design-media`** *(web/UI phases)*; **`vercel-react-best-practices`** + **`vercel-composition-patterns`** *(React/Next.js)*; **`diagram-design`** *(editorial diagrams)*; **`playwright-skill`** *(beyond `browser-qa.mjs`)*; **`humanizer`** *(docs/marketing prose)*; **`strict-verification`** *(pre-report check)* | `bdk-*`, `origin`, `share`, `new-repo`, `canvas`, IDE-only skills |
| **`auditor`** *(Independent Critic + Verifier)* | `concise-output`, **`strict-verification`** | **`clean-code-guard`** *(non-trivial production code diffs)*; **`test-guard`** *(test files `*.test.*`, `tests/`, PS suites)*; **`docs-guard`** *(README/API/guide updates)*; **`ponytail`** *(diff bloat/dead-code audit)*; **`web-design-guidelines`** *(UI accessibility/UX audits)*; **`cloudflare-security-audit`** *(auth/API/security changes)* | Design-generation creative skills (`taste-skill`, `awesome-design-md`) so Auditor stays objective on verification |

### 4.2 Distribution Strategy (`install-community-skills.ps1` + `AGENTS.md` + `deploy.ps1`)
1. **Compact Portable Baseline (`AGENTS.md` & `agents/*.md`, `<= 25` lines added)**: Encode the proven rules from user global rules (`core-baseline.md` + `auto-skill-selector.md`): *think & simplify before edits (Karpathy + YAGNI), surgical diffs, 1–3 skills max per task, post-edit self-check discipline, `rtk` for noisy CLI outputs when installed*.
2. **Categorized Packs in `workflow/install-community-skills.ps1`**: Upgrade from flat `10` skills to categorized `-Pack` selection (`CoreQuality`, `PlanningArch`, `DesignUI`, `ReactWeb`, `QADocs`, `All`), adding verified GitHub upstreams for:
   - `CoreQuality`: `karpathy-skills`, `ponytail`, `clean-code-guard`, `test-guard`, `docs-guard`
   - `PlanningArch`: `brainstorming`, `grill-me`, `archify`, `graphify`
   - `DesignUI`: `ui-ux-pro-max`, `impeccable`, `frontend-design`, `taste-skill`, `awesome-design-md`, `diagram-design`
   - `ReactWeb`: `web-design-guidelines`, `react-best-practices`, `composition-patterns`
   - `QADocs`: `playwright-skill`, `humanizer`, `caveman` *(plus documented `rtk` CLI install note in `SKILLS-AND-PLUGINS-GUIDE.md`)*
3. **Host Gemini Skills Bridge (`deploy.ps1 -IncludeGeminiSkills`)**: Opt-in switch (or auto-curated allowlist scan) so `~/.gemini/config/skills` curated skills can be surfaced cleanly into OpenCode without flooding `AGENTS.md` with irrelevant domain skills (`blender-skills`, `career-ops`, `ffmpeg-skill`, `lemo-opuscar`, `ppt-master`, etc.).

---

## 5. Deliverable 5 — Dependency Map

```mermaid
flowchart TD
    P1_TEL["Phase 1: lib/telemetry.js (JSONL + Redaction)"] --> P1_CHK["Phase 1: lib/checkpoint.js (Atomic v1 State)"]
    P1_TEL --> P1_STAT["Phase 1: /factory-status + factory-status.ps1"]
    P1_CHK --> P1_STAT
    P1_CHK --> P1_PROG["Phase 1: Verified Progress Monitoring"]
    P1_WG["Phase 1: lib/workspace-guard.js (Win grep regex fix)"]

    P1_TEL --> P2_WD["Phase 2: lib/watchdog.js (Stall Detector)"]
    P1_CHK --> P2_WD
    P1_TEL --> P2_EXP["Phase 2: Route Explainability"]
    P2_EXP --> P1_STAT
    P2_SKL["Phase 2: lib/skill-router.js + Role Packs + Global Rules"] --> P1_TEL

    P1_CHK --> P3_PAR["Phase 3: Read-Only Parallelism + Phase DAG"]
    P2_WD --> P3_PAR
    P2_SKL --> P3_BRN["Phase 3: /brainstorm Command -> 00-spec.md"]
    P1_CHK --> P3_BRN

    P1_TEL --> P4_ADP["Phase 4: Controlled A/B (Adaptive Ranking & DCP)"]
    P2_EXP --> P4_ADP
```

---

## 6. Deliverable 6 & 7 — Prioritized Implementation Roadmap & Likely Changed Files

### Phase 1 — Foundation, Continuity & In-OpenCode Visibility (`PR-1`)
- **Why First**: Everything (Watchdog, Progress, `/factory-status`, Phase 4 A/B telemetry) depends on a single redacted JSONL stream and reliable atomic checkpoints. Includes the small `workspace-guard.js` Windows `grep` fix observed during PR #14 Debate Review logs.
- **Files**:
  - Add: `lib/telemetry.js`, `lib/checkpoint.js`, `commands/factory-status.md`, `workflow/factory-status.ps1`
  - Edit: `plugins/factory-auto-router.js` (telemetry emitter + checkpoint hooks), `lib/workspace-guard.js` (Win `grep` leading-backslash fix), `commands/resume.md`, `commands/build.md`, `agents/maestro.md`, `workflow/deploy.ps1`, `workflow/health-check.ps1`, `workflow/test-deploy.ps1` (new Group/Suite 34–35)

### Phase 2 — Intelligence, Watchdog & Role-Mapped Skills (`PR-2`)
- **Why Second**: Prevents silent stalls during long runs and injects the right 1–3 GitHub/global skills per role without quota waste.
- **Files**:
  - Add: `lib/watchdog.js`, `lib/skill-router.js`
  - Edit: `plugins/factory-auto-router.js` (heartbeat, stall detection hook, route explainability payload, skill routing hook), `lib/executor-guard.js` (owned preview PID metadata exposure to Watchdog), `AGENTS.md`, `agents/maestro.md`, `agents/executor.md`, `agents/auditor.md`, `workflow/common.ps1`, `workflow/deploy.ps1`, `workflow/health-check.ps1`, `workflow/install-community-skills.ps1`, `workflow/SKILLS-AND-PLUGINS-GUIDE.md`, `commands/factory-status.md`, `workflow/factory-status.ps1`, `workflow/test-deploy.ps1`

### Phase 3 — Quality-First Orchestration & `/brainstorm` (`PR-3`)
- **Why Third**: Adds structured pre-build spec discovery (`/brainstorm`) and safe read-only DAG concurrency built atop verified Checkpoint 2.0 + Watchdog.
- **Files**:
  - Add: `commands/brainstorm.md`, `lib/task-graph.js` (lightweight DAG validator enforcing `readOnly: true` for concurrent branches and Single-Writer serialization for write phases)
  - Edit: `agents/maestro.md`, `commands/build.md`, `plugins/factory-auto-router.js` (concurrent read-only batch guard + cancellation propagation), `workflow/deploy.ps1`, `workflow/health-check.ps1`, `workflow/test-deploy.ps1`

### Phase 4 — Controlled Data-Driven Optimization (`PR-4`, Feature-Flagged / Opt-In First)
- **Why Last**: Requires real Phase 1–3 telemetry samples across `>= 10` runs per `model + provider` before mutating rankings or DCP thresholds.
- **Files**:
  - Edit: `plugins/factory-auto-router.js` (`OPENCODE_ADAPTIVE_RANKING` opt-in consumer with min-sample gate & hysteresis), `workflow/model-benchmark.mjs` (A/B runner for `55%`/`65%`/`75%` DCP and adaptive ranking vs static baseline), `workflow/MODEL-BENCHMARKS-GUIDE.md`, `workflow/test-deploy.ps1`

---

## 7. Deliverable 8 — Risks & Mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| **Token bloat from injecting ~20+ global/GitHub skills** | High | Never dump instructions into `AGENTS.md`; keep compact YAML frontmatter + `lib/skill-router.js` top `1–3` recommendations + hard conflict exclusions (`gsd`/`bmad`/`addy`/`ecc` dormant) |
| **False-positive Watchdog stalls killing slow free models (e.g., `60s–90s` TTFT)** | High | Watchdog correlates active cooldowns, child sessions, and active tool-call timestamps; threshold scales with `timeout_seconds`; default action is **diagnostic notify + checkpoint resume**, NEVER blind `kill` |
| **Telemetry logs leaking API keys or filling disk** | High | Mandatory key/pattern redactor in `lib/telemetry.js`; strict JSONL file size + count rotation outside project deliverables; zero full prompts logged by default |
| **Parallel subagents colliding on repo writes or triggering provider 429s** | High | Code writes remain strictly **Single-Writer** via `executor-guard.js`; only read-only tasks parallelize (`maxConcurrent <= 2`, distinct providers) |
| **Checkpoint corruption after mid-write crash or duplicate `/resume`** | Medium | Write `checkpoint.v1.json.tmp` -> `fsync` -> atomic `renameSync`; include schema version, artifact hashes, Git HEAD SHA, and lock active resume transitions |
| **Upstream GitHub skill repo renames/breakage in `install-community-skills.ps1`** | Low/Med | Sparse-checkout + raw fallback already verify valid YAML frontmatter before atomic swap with rollback |

---

## 8. Deliverable 9 & 10 — Acceptance Criteria & Verification Strategy

### Executable Verification Matrix (PS 5.1, PS 7 & Node.js)

| Phase | Executable Acceptance Checks | Verification Category |
|---|---|---|
| **Phase 1** | 1. Node unit & crash tests: atomic `checkpoint.v1.json` survives mid-write simulation, distinguishes `EXECUTOR_DONE_UNAUDITED` vs `AUDITOR_PASSED`, blocks duplicate `/resume`, validates missing/corrupt artifacts & Git SHA mismatch.<br>2. Secret-redaction & concurrency tests: concurrent `telemetry.js` appends lose 0 lines, trigger rotation at `maxBytes`, redact `AIza...`, `tl-...`, `ifu_...`, `sk-...`, `Authorization`, `.env` keys.<br>3. `workspace-guard.js`: `grep` `\.dispatch\s*=` & `\$browserQaPath` allowed inside workspace; `../` & `\Windows\System32\cmd.exe$` still blocked.<br>4. `/factory-status` + `factory-status.ps1 -WhatIf/-Json` read-only check verifies zero config mutation.<br>5. `health-check.ps1` + full `test-deploy.ps1` pass on **PS 5.1** & **PS 7** CI. | Unit + Mocked Integration + Isolated Deploy + Live CLI `/factory-status` smoke |
| **Phase 2** | 1. Watchdog false-positive test: `80s` slow streaming model and active `retryAfterMs` cooldown produce **0** stall alerts; true silent hang triggers diagnostic notice + bounded recovery once without killing unrelated PIDs.<br>2. Route Explainability snapshot matches `selectOptimalRoute` + contains zero secrets.<br>3. `skill-router.js` picks `<= 3` role-appropriate skills, prevents `gsd`/`bmad` overlap, and blocks community overrides of billing/workspace rules.<br>4. `install-community-skills.ps1 -List` & `-WhatIf -Pack CoreQuality` + `deploy.ps1` verify all packs.<br>5. Real OpenCode runtime run verifying Role × Skill loading & telemetry JSONL. | Unit + Mocked Integration + Isolated Deploy + Real OpenCode Runtime |
| **Phase 3** | 1. `task-graph.js` rejects overlapping write nodes (`ExecutorConcurrencyError`), executes independent read-only nodes concurrently (`<= 2`), propagates upstream failure cancellation.<br>2. `/brainstorm` test confirms zero production files modified while emitting `00-spec.md` handoff for `/build`.<br>3. End-to-end Stress Test #5 on a real sample app under OpenCode CLI (`executor` + `auditor` + `browser-qa.mjs`). | Unit + Mocked Integration + Real OpenCode Stress Test #5 |
| **Phase 4** | 1. Controlled A/B harness run (`>= 10` samples/route): Adaptive Ranking stays inactive below sample threshold, preserves `strict-free-no-copilot` & cross-family diversity.<br>2. Controlled DCP A/B comparison (`55%` / `65%` / `75%`): keep `65%` default unless lower/higher value improves tokens AND preserves/improves `auditFirstPassRate`. | Controlled A/B Performance Benchmark (Live Providers) |

> **Honest Proof Standard**: Offline CI passes (PS 5.1 & PS 7) verify schema, guards, and deterministic unit/mock logic only; they are **never** reported as proof of live provider speed/quality. Live provider runs always separate local `opencode.db` cost (`$0.0000`) from `UNVERIFIED_EXTERNAL_BILLING`.

---

## 9. Deliverable 11 — Performance Measurement Baseline (`v2.3.7` vs `v2.4`)

| Metric | `v2.3.x` Reference Data | `v2.4` Target / Tracking Method |
|---|---|---|
| **Single-turn Latency & Error Rate** | Stress Test #3 post-`v2.3.3`: `3.9s–14.6s` avg; Stress Test #4 `safa-care-portal`: `0` `fallback_budget_exceeded` | Tracked per phase in `lib/telemetry.js` (`ttftMs`, `durationMs`, `timeoutRate`) |
| **Token & Cache Profile** | Stress Test #3 (`noor-dental`): `15.05M` in, `480.4K` out, `14` sessions, `988` turns | Automated post-run JSON summary in `/factory-status` (`cacheRead`, `reworkCount`) |
| **First-Pass Audit & Rework** | `24/24` Vitest + `4/4` PASS (`noor-dental`), `36/36` (`safa-care-portal`) | Tracked explicitly via `auditor` verdict telemetry (`auditFirstPass`, `reworkCount`) |
| **Checkpoint / Resume Recovery** | Manual markdown `STATE.md` | Tracked via `checkpoint_saved`, `checkpoint_resumed`, `duplicate_work_avoided` |
| **Observability Overhead** | N/A | Required `< 5ms` per hook event, async-safe buffered/bounded JSONL rotation |
| **Cost Accounting** | `$0.0000` in `opencode.db` / external `UNVERIFIED` | Reported separately on every summary; `strict-free-no-copilot` default unchanged |

---

## 10. Deliverable 12 — Rejected or Postponed Features

| Candidate Feature | Decision | Reason |
|---|---|---|
| **Feature F — Local Web Dashboard (`localhost` HTTP UI)** | **REJECTED** | Explicitly rejected by Human: adds UX context-switching outside OpenCode. Replaced by native in-OpenCode `/factory-status` + `workflow/factory-status.ps1` + structured progress views. |
| **Feature E2 — Parallel Code Writers (`parallel_writers` across multi-worktrees)** | **POSTPONED** | Postponed by Human (`quality > raw concurrency`): free models exhibit higher defect/timeout variance and merge conflicts multiply rework & quota burn. Keep strict Single-Writer Executor in `v2.4`; use **Read-Only Parallelism + Checkpoint 2.0 + Watchdog** instead. |
| **Feature L — Immediate `opencode-dcp` threshold change (`65%` -> other)** | **GATED (Phase 4 A/B Only)** | Prohibited without controlled A/B proof showing reduced rework/tokens without context loss. |
| **Injecting all 48 Host Gemini Skills / Meta-Frameworks (`gsd`, `bmad`, `addy-agent-skills`, `ecc`, `blender`, `career-ops`)** | **EXCLUDED / DORMANT** | Loading competing full-SDLC frameworks or non-coding skills wastes free context quota and breaks Maestro triage rules. |
