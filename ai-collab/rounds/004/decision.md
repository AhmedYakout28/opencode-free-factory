# Round 004 — Architecture Decision Document (`v2.3` Narrowed Gate-1 Resolution)

- **Round**: `004` (`v2.3` Stability, Reliability & Measurable Performance)
- **Branch / PR**: `ai/round-004` / PR `#2` -> `main` (`a7e03ef`)
- **Gate**: **Gate 1 Finalized — Implementation Starts in Isolated PR-A (`ai/v2.3-pr-a-p0-runtime`)**
- **Companion Evidence**: [`codex-review.md`](./codex-review.md) & [`codex-review-brief.md`](./codex-review-brief.md)

---

## 1. Narrowed `v2.3` Scope & Exclusions

Per Codex's Gate-1 approval, **`v2.3` = Stability, Reliability, and Measurable Performance** only:

- **Included in PR-A (P0 Runtime Fixes — Immediate)**:
  1. **P0-A**: Single-authority fallback & persisted cooldown engine (Option C).
  2. **P0-B**: Runtime workspace containment via `ctx.tool.transform`.
  3. **P0-C**: Single write-capable `executor` concurrency lock + deterministic temp QA & preview server cleanup across success, failure, cancellation, and interruption.
- **Deferred to P1 (ONLY after PR-A is verified and merged/green)**:
  1. Audit actual agent/model/variant resolution (`#low` trace in Phase 4).
  2. Controlled A/B experiment on `executor` effort (`#medium` vs `#high`) — do not alter default before A/B evidence.
  3. Reduce fragmented Browser QA CLI calls using existing tooling (zero unnecessary dependencies), keeping independent `auditor` verification intact.
- **Explicitly Excluded from `v2.3` (Out of Scope)**:
  - No Checkpoint/Resume expansion
  - No Watchdog feature
  - No advanced tracing/dashboard
  - No Parallel Execution feature
  - No `/brainstorm` command
  - No selective community skill expansion
  - No DCP `maxContextLimit` threshold change without A/B evidence (`65%` unchanged in `opencode.json`)
  - No unrelated refactoring

---

## 2. Gate-1 Architectural Resolution: Why Option B Fails and Option C Solves P0-A

### 2.1 Installed External Fallback Plugin Analysis (`opencode-runtime-fallback@0.3.1`)

Direct inspection of `<user-home>/.cache/opencode/npm/opencode-runtime-fallback@latest/.../dist/` (`package.json` `0.3.1`, `chunk-xxy9y228.js`, `chunk-7t89ck77.js`) confirms four structural reasons **`factory-auto-router` cannot control `opencode-runtime-fallback@0.3.1` via Option B**:

1. **`configuredChain()` unconditionally prepends cooled primary models**: `configuredChain(agent)` (`chunk-xxy9y228.js#L1001-L1010`) merges resolved agent config + static `opencode-fallback.jsonc` once and executes `if (primary && !models.includes(primary)) models.unshift(primary);`. `factory-auto-router` only hooks `provider.transform`, `session.hook("retry")`, and `session.hook("prompt")` — none of these APIs can mutate `opencode-runtime-fallback`'s private in-memory `resolvedAgents` or `chain(agent)` list after startup (`loadPluginConfig()` runs once in `setupV22`).
2. **Silently resetting in-memory cooldowns on `180s` boundary**: `opencode-runtime-fallback` stores `failedModels` per session purely in memory (`chunk-7t89ck77.js#L929-L940`) using static `cooldown_seconds` (`180s`), completely unaware of `<user-home>/.config/opencode/factory-auto-cooldown.state.json`'s persisted `retryAfterMs` lockouts (up to `12h` / `10.2h` observed live).
3. **`track()` erases fallback history whenever `factory-auto-router` switches models**: In `chunk-xxy9y228.js#L1020-L1028`, `track()` checks `if (!state || !state.pending && state.fallback.currentModel !== name)` and re-initializes `createFallbackState(name)` with an empty `failedModels` Map. Every router `cooldown_preempt` wiped the fallback plugin's local memory of failed `opencode/*` primaries, letting index `0` re-fire continuously (`30/37` dispatches ping-ponged back to cooled primaries).
4. **Unchecked `prompt()` recovery + narrow `isProviderWideRateLimitError()`**: `prompt()` (`chunk-xxy9y228.js#L1183`) automatically reverts to `originalModel` after `180s` without re-validating persisted cooldowns, and `chunk-7t89ck77.js#L1198-L1203` treats only `/workspace\s+input\s+tokens?\s+per\s+minute/i` as provider-wide (missing `FreeUsageLimitError`, `free-models-per-day`, `tenant quota exceeded`).

### 2.2 Selected Architecture — Option C: Single-Authority Router + Fallback Engine in Repo-Controlled Code

| Decision Option | Trade-Offs | Verdict |
|---|---|---|
| Option A: Patch npm cache (`opencode-runtime-fallback@0.3.1`) | Violates Gate-1 guardrail (fragile across OpenCode cache reinstalls/upgrades) | Rejected |
| Option B: Keep `opencode-runtime-fallback` alongside router cooldown state | Cannot control private `configuredChain()`, `track()`, or `180s` memory reset (`Codex P1`) | Rejected |
| **Option C (Selected): Consolidate fallback dispatch + persisted cooldowns into repo-owned `plugins/factory-auto-router.js` + `lib/*.js` and remove `"opencode-runtime-fallback"` from `opencode.json`** | Clean single ownership, zero npm cache hacks, full atomic persistence + `retryAfterMs` awareness, 100% testable under repo regressions, reversible via 1 config diff | **ACCEPTED** |

**Exact Mechanism in Option C**:
- `opencode.json` removes `"opencode-runtime-fallback"` from `plugins[]` (retaining `"opencode-dcp"` untouched at `65%`).
- `workflow/health-check.ps1` Check 03 enforces single ownership by failing closed if `"opencode-runtime-fallback"` is present alongside `factory-auto-router.js`.
- `lib/cooldown-fallback.js` + `plugins/factory-auto-router.js` own the complete lifecycle using verified OpenCode v2 plugin APIs (`ctx.provider.transform`, `ctx.model.list`, `ctx.agent.get`, `ctx.session.hook("retry"|"prompt"|"context"|"model.request"|"compaction")`, `ctx.session.wait`/`switchModel`/`prompt`/`interrupt`, `ctx.event.subscribe`, `ctx.tool.transform`):
  - **Never prepends primary at index 0**; always consults merged disk + memory `cooldownMap` (both `<baseId>` and `provider:<providerID>`).
  - **Never resets cooldowns** when switching models or restarting processes (atomic temp-file + rename merge-save to `factory-auto-cooldown.state.json`).
  - **Deterministic All-Cooled Last Resort**: returns structured `reason: "all_candidates_cooled"` (`cooledCount`, `earliestRetryAtMs`, `retryAfterMs`, `earliestCandidate`), emits a single `all_candidates_cooled` log event, sets `event.decision = { retry: false }`, and performs `0` blind/paid `switchModel` dispatches.

---

## 3. Concrete PR-A Enforcement Designs (`P0-B` & `P0-C`)

### 3.1 P0-B: Runtime Workspace Containment (`lib/workspace-guard.js`)
- Hooks `grep`, `glob`, `read`, `write`, `edit` via `ctx.tool.transform`.
- Detects multi-repo parent directories (`isMultiRepoParentDir`: zero repo markers in launch dir + `>=2` immediate child repo dirs, or user home root) and resolves active deliverable root (`OPENCODE_ACTIVE_PROJECT_ROOT` -> `<launchDir>/.opencode/workspace-scope.json` -> `<launchDir>/.opencode/work/*/STATE.md` `Deliverable Root:` -> single-repo `launchDir`).
- Blocks parent-root recursive searches and sibling-repo escapes (`../sibling`) with `WorkspaceContainmentError`, while always permitting `.opencode/work/**` inside `<launchDir>` and explicit narrow overrides in `.opencode/workspace-allowlist.json` (`readOnly: true` enforced against `write`/`edit`).

### 3.2 P0-C: Executor Concurrency Lock & Cleanup (`lib/executor-guard.js`)
- Hooks `subagent`, `write`, `shell` via `ctx.tool.transform` plus session terminal events (`session.idle`, `session.execution.succeeded`, `session.execution.failed`, `session.execution.interrupted`, `session.deleted`) and `AbortSignal` + plugin `dispose()`.
- Enforces **at most 1 active write-capable agent** (`executor` / `build`; `auditor` unaffected) via in-memory lease + PID-verified disk lockfile; concurrent duplicates fail fast with `ExecutorConcurrencyError`.
- Tracks spawned preview server PIDs and newly written temp QA files (`qa-*.mjs`, `test_qv.mjs`, `apply-fixes.mjs`, `phase-*-audit.md`, etc. outside `.opencode/work/` and `tools/`), running deterministic cleanup on **success, failure, cancellation, and interruption**.

---

## 4. Measurable Acceptance Criteria for PR-A

1. **Zero Ping-Pong Replay Proof**: Replaying Seera Coffee's failure cadence (`opencode/flint-40b-free` 10.2h cooldown + `kilo`/`openrouter` errors across `180s`, `2h`, `8h`) produces **`0` fallback/router transitions back to cooled `opencode/*` primaries** until expiry (`+10.2h`).
2. **All P0 Regression Groups Passing (`Groups 1–26`)**:
   - `P0-A`: model-level cooldown, provider-wide cooldown, restart persistence, boundary/post-expiry recovery, all-candidates-cooled determinism, dual-plugin rejection in `health-check.ps1`.
   - `P0-B`: multi-repo parent containment, sibling traversal block, narrow read-only cross-repo allowlist, single-repo escape rejection.
   - `P0-C`: duplicate `executor` block, sequential reuse, dead-PID lock recovery, real HTTP child process teardown + stray QA cleanup across all `4` exit modes (`success`, `failure`, `cancellation`, `interruption`).
3. **Cross-Edition Parity**: Clean exit `0` on both Windows PowerShell 5.1 (`PASS=13 WARN=0 FAIL=0` + `26/26`) and PowerShell 7 (`PASS=13 WARN=0 FAIL=0` + `26/26`).
