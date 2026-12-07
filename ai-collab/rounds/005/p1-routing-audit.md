# Round 005 — P1 Model/Variant Resolution Audit, `#low` Root Cause & A/B Effort Benchmark Protocol

- **Round**: `005` (`v2.3` PR-B — P1 Performance & Adaptive Executor Effort)
- **Branch**: `ai/v2.3-pr-b-p1-performance`
- **Target CLI**: OpenCode `v2.4.5` (`catalog_snapshot.cli_version = "2.4.5"` in `workflow/allowlist.json`)
- **Owned Files**: `plugins/factory-auto-router.js`, `ai-collab/rounds/005/p1-routing-audit.md`

---

## 1. Actual OpenCode `v2.4.5` Model & Variant Resolution

OpenCode Free Factory `v2` configures models across `opencode.json` (default `opencode/deepseek-v4.1-flash-free#high`, `small_model: opencode/nemotron-3.5-lightning-free`), `agents/*.md` frontmatter, and `plugins/factory-auto-router.js`. At runtime, a session's active `{ providerID, id, variant }` resolves through three distinct paths in `plugins/factory-auto-router.js`'s `ctx.session.hook("prompt", ...)`:

| Resolution Path | Trigger Condition in `prompt` Hook | Variant / Effort Behavior |
|---|---|---|
| **1. Statically Pinned `agents/*.md`** | `agents/maestro.md` (`opencode/deepseek-v4.1-flash-free#high`), `agents/executor.md` (`opencode/flint-40b-free#high`, or `#medium` if pinned), `agents/auditor.md` (`opencode/iceman-free`). `curBase !== "opencode/auto"`, not sticky-auto, and `curBase` is **not** in active cooldown. | **Pre-PR-B**: The `prompt` hook called `autoSessions.delete(input.sessionID)` and returned early without inspecting effort or variant, so the static `#high` / `#medium` frontmatter pin stayed fixed for the entire session. **Post-PR-B**: Non-executor roles (`maestro`, `plan`, `auditor`) remain untouched; for `executor` (`build`), `resolveAdaptiveExecutorEffort()` adjusts only the `#variant` (`medium` vs `high`) on the pinned model when supported by `availableModels.get(curBase)`. |
| **2. Explicit `opencode/auto` (`isExplicitAuto` / `isStickyAuto`)** | User selects `Auto (Free Factory - Best per Role & Effort)` (`opencode/auto`, injected via `ctx.provider.transform` in `plugins/factory-auto-router.js`) or continues a session already bound in `autoSessions`. | Calls `selectOptimalRoute()`, which classifies prompt complexity (`classifyPromptComplexity`), computes `desiredEffort = computeDesiredEffort(role, complexity, chosen.efficiency)`, normalizes against `availableModels.get(chosen.baseId)` via `resolveSafeVariant(desiredEffort, supported)`, calls `ctx.session.switchModel()`, and logs `event: "auto_route"`. |
| **3. Cooldown Pre-emption (`isCooledPreempt`)** | A statically pinned primary (e.g., `opencode/flint-40b-free`) is in active cooldown in `cooldownMap` (synced from `<user-home>/.config/opencode/factory-auto-cooldown.state.json`) and fallback is enabled. | Pre-empts at Turn 0 before API dispatch by calling `selectOptimalRoute()` (the same role-scoring + `computeDesiredEffort` + `resolveSafeVariant` pipeline as `opencode/auto`), switches the session via `ctx.session.switchModel()`, and logs `event: "cooldown_preempt"`. *(Mid-turn `retry` / `session.execution.failed` / first-token timeout failures instead use `planUnifiedFallback()` over `opencode-fallback.jsonc`, where entries carry bare `<provider>/<model>` without `#variant`.)* |

**Key takeaway verifying Codex's Gate-1 warning**: Prior to PR-B, `factory-auto-router.js` did **not** dynamically control the thinking effort of a statically pinned `executor` (`opencode/flint-40b-free#high`) unless that primary entered active cooldown (`cooldown_preempt`) or the session explicitly used `opencode/auto`.

---

## 2. Verified Round 004 Phase 4 `#low` Root Cause

In Round 004 (`ai-collab/rounds/004/codex-review-brief.md`, root session `ses_db4c9be06ffe35x7xK2xkHNU6i`), Phase 4 (`ses_db3f2bf4dffeA4Kh5GORBf8Too`, `333.8m`) and five Phase 5 sessions (`ses_db2f1fa55ffeHYD0U835HdR4Yn`, `ses_db2ce7b5affedCPAWnnfqB9kkI`, `ses_db2cd127fffeZr4lcelnmv2V9A`, `ses_db2c3c19bffeJbCjAY4hTrKfAw`, `ses_db2bcc27bffeeq0qQM1BSSSL7a`) executed on `tokenharbor/deepseek-v4-flash:free#low` instead of `#high` or the model's native default.

Tracing the Round 004 logs and `plugins/factory-auto-router.js` establishes the exact mechanism:

1. **Cooldown Pre-emption Triggered `selectOptimalRoute()`**: Once `opencode/flint-40b-free` entered its `10.2h` (`36,875,000ms`) quota cooldown, subsequent `executor` turns entered `isCooledPreempt` (`41` `cooldown_preempt` events recorded in `<user-home>/.config/opencode/factory-auto-router.log` during the `2026-12-06T11:56:16.801Z..21:45:05.904Z` window) and routed through `selectOptimalRoute({ agent: "executor", ... })`, landing on `tokenharbor/deepseek-v4-flash:free`.
2. **`computeDesiredEffort()` Produced `"medium"`**:
   - For `role === "executor"`, `computeDesiredEffort()` returns `"medium"` on `"standard"` prompt complexity (`complexity === "complex" ? "high" : complexity === "simple" ? "low" : "medium"`).
   - Additionally, whenever a selected candidate carries `efficiency: "medium"` in `workflow/allowlist.json` (or efficiency !== `"high"`), `computeDesiredEffort()` caps `"high"` down to `"medium"` (`if (efficiency !== "high" && desired === "high") desired = "medium"`).
3. **`resolveSafeVariant("medium", supportedVariants)` Silently Downgraded to `"low"`**:
   - Previously in `plugins/factory-auto-router.js`:
     ```js
     if (desiredEffort === "medium") {
       if (set.has("medium")) return "medium";
       if (set.has("low")) return "low";
       return undefined;
     }
     ```
   - Models in the DeepSeek-V4 family commonly advertise `["low", "high", "max"]` (or omit `"medium"` from their `variants` list). When `desiredEffort` was `"medium"` and `"medium"` was not in `supportedVariants`, `resolveSafeVariant()` silently fell back to `"low"`, emitting `tokenharbor/deepseek-v4-flash:free#low` instead of `undefined` (the model's native default).

### Remediation Implemented in `plugins/factory-auto-router.js`

1. **No Silent `"medium" -> "low"` Downgrade**: `resolveSafeVariant("medium", supportedVariants)` now returns `set.has("medium") ? "medium" : undefined`. If `"medium"` is unsupported by the chosen model, OpenCode receives no `#variant` override and uses the model's native default. `desiredEffort === "low"` retains `"low" -> "none" -> "medium"` fallback.
2. **Explicit Adaptive Executor Effort (`resolveAdaptiveExecutorEffort`)**:
   - Applies **only** when `mapAgentToRole(agent) === "executor"` (never mutates `maestro`, `plan`, or `auditor`).
   - Controlled by `OPENCODE_EXECUTOR_EFFORT` (`"medium"`, `"high"`, or `"auto"` default `"auto"`).
   - In `"auto"` mode: defaults `executor` to `"medium"` (`default_medium`), escalating to `"high"` only on fix/failure signals (`fix_escalation`), security-sensitive signals (`security_escalation`), or complex architecture/concurrency/multi-file (`fileCount >= 4`) signals (`complex_escalation`).
   - Enforces `supportedVariants` checks (`unsupported_variant` if target variant is missing) and no-ops when `currentModel.variant === desired` (`already_at_target`), logging switches as `event: "adaptive_effort"`.

---

## 3. Reproducible A/B Benchmark Protocol (`OPENCODE_EXECUTOR_EFFORT=medium|high|auto`)

Do not change global `agents/executor.md` defaults solely on intuition. Use this controlled 3-arm protocol on identical tasks and clean git starting points before locking a permanent default.

### 3.1 Experimental Design & Isolation Controls

| Parameter | Controlled Requirement |
|---|---|
| **Arms** | **Arm A (Baseline)**: `OPENCODE_EXECUTOR_EFFORT=high`<br>**Arm B (Uniform Medium)**: `OPENCODE_EXECUTOR_EFFORT=medium`<br>**Arm C (Adaptive Auto)**: `OPENCODE_EXECUTOR_EFFORT=auto` |
| **Workload Equivalence** | Run the exact same repository prompt/spec (clean `git worktree` at identical commit SHA per arm; e.g., a 3–5 phase web/backend feature task with a pre-written `01-plan.md` contract). Minimum `3` paired runs per arm (or `1` full multi-phase site + `2` focused fix/feature tasks) to capture variance. |
| **Model & Cooldown Hygiene** | Keep `agents/*.md` and `opencode-fallback.jsonc` identical across arms. Snapshot or clear `<user-home>/.config/opencode/factory-auto-cooldown.state.json` before each arm and verify zero `cooldown_preempt` / `fallback_dispatched` events so all arms execute on the same primary `opencode/flint-40b-free` model. |
| **Role Invariance** | `maestro` (`opencode/deepseek-v4.1-flash-free#high`) and `auditor` (`opencode/iceman-free`) stay unchanged across all arms (`resolveAdaptiveExecutorEffort` returns `non_executor`). |
| **Cost Reporting Rule** | Report `db_cost` strictly as local database-recorded cost (`opencode.db`), marking external provider billing **`UNVERIFIED`** unless provider dashboards/invoices are directly audited. |

### 3.2 Metrics & Acceptance Criteria

Compare **Arm B (`medium`)** and **Arm C (`auto`)** against **Arm A (`high`)** across five mandatory metrics:

1. **Wall-Clock Duration**: Sum of `executor` session durations `(time_updated - time_created) / 60000` and end-to-end `maestro` phase completion minutes.
2. **First-Pass Audit Acceptance**: `%` of phases receiving `auditor` `APPROVE` on the first `PHASE_AUDIT` without a fix round.
3. **Defects**: Count of post-phase / final-deliverable defects grouped by severity (`Critical`, `Major`, `Minor`) found by `auditor` or deterministic checks.
4. **Token Usage**: Per-arm `executor` totals for `tokens_input`, `tokens_output`, `tokens_reasoning`, and `tokens_cache_read`.
5. **Rework**: Number of additional `executor` fix sessions/turns triggered after failed verification or `REVISE` verdicts.

**Promotion Gate**: Adopt `OPENCODE_EXECUTOR_EFFORT=auto` (or `medium`) as the repo default **only if** it demonstrates measurable wall-clock or output/reasoning token savings **without** regressing first-pass audit acceptance or increasing `Critical`/`Major` defects or rework rounds relative to `OPENCODE_EXECUTOR_EFFORT=high`.

### 3.3 Reproducible Telemetry Extraction Commands

Run with Node.js against `<user-home>/.local/share/opencode/opencode.db` and `<user-home>/.config/opencode/factory-auto-router.log` (replace `<ROOT_SESSION_ID>` per arm):

```js
// Usage: node extract-ab-arm.mjs <ROOT_SESSION_ID>
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

const rootId = process.argv[2];
if (!rootId) throw new Error("Pass root ses_* ID");

const home = os.homedir();
const db = new DatabaseSync(path.join(home, ".local", "share", "opencode", "opencode.db"), { readOnly: true });

const sessions = db.prepare(`
  WITH RECURSIVE tree AS (
    SELECT id, parent_id, agent, model, cost,
           tokens_input, tokens_output, tokens_reasoning, tokens_cache_read,
           time_created, time_updated, 0 AS depth
    FROM session_v2 WHERE id = ?
    UNION ALL
    SELECT s.id, s.parent_id, s.agent, s.model, s.cost,
           s.tokens_input, s.tokens_output, s.tokens_reasoning, s.tokens_cache_read,
           s.time_created, s.time_updated, t.depth + 1
    FROM session_v2 s JOIN tree t ON s.parent_id = t.id
  )
  SELECT id, depth, agent, model,
         ROUND((time_updated - time_created) / 60000.0, 2) AS dur_min,
         ROUND(cost, 4) AS db_cost,
         tokens_input, tokens_output, tokens_reasoning, tokens_cache_read
  FROM tree ORDER BY time_created;
`).all(rootId);

console.table(sessions);

const win = db.prepare("SELECT time_created, time_updated FROM session_v2 WHERE id = ?").get(rootId);
const logPath = path.join(home, ".config", "opencode", "factory-auto-router.log");
const routerEvents = {};
const adaptiveReasons = {};

for (const line of fs.readFileSync(logPath, "utf8").split(/\r?\n/)) {
  if (!line.trim()) continue;
  const rec = JSON.parse(line);
  const t = Date.parse(rec.ts);
  if (t >= win.time_created && t <= win.time_updated) {
    routerEvents[rec.event] = (routerEvents[rec.event] || 0) + 1;
    if (rec.event === "adaptive_effort") {
      const key = `${rec.mode}:${rec.target}:${rec.reason}`;
      adaptiveReasons[key] = (adaptiveReasons[key] || 0) + 1;
    }
  }
}

console.log("ROUTER_EVENTS_IN_WINDOW:", routerEvents);
console.log("ADAPTIVE_EFFORT_BREAKDOWN:", adaptiveReasons);
```
