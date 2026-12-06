# Round 003 — Codex Engineering Review Brief (Post-Live Stress Test Hardening)

> **Purpose**: Hand-off brief for Codex summarizing verbatim telemetry from our first real multi-phase `$0.00` production stress test (**"مداد" / `midad-agency`**), all **8 forensic bottlenecks** found inside `opencode.db`, `~/.local/share/opencode/log/opencode.log`, and `opencode-runtime-fallback@0.3.1`, the hardening fixes implemented on `ai/round-001`, and **5 targeted architecture questions** for Codex review.

---

## 1. Live Stress-Test Telemetry ("مداد" — `C:\Users\Administrator\midad-agency`)

Real autonomous multi-agent run executed end-to-end on OpenCode v2.4.5 with zero human code edits:

| Metric | Observed Value (`opencode.db` / `session_v2`) |
|---|---|
| **Total Billing Cost** | **`$0.0000`** |
| **Session Tree** | **31 sessions** (`1` root orchestrator + `30` subagents), **2,487** messages (`132` `model-switched`), **0** fatal chain exhaustions |
| **Token Volume Processed** | `10,006,063` input + `614,443` output + `300,852` reasoning + `98,404,368` cache_read (**~109.3M tokens at $0**) |
| **Deliverable Built & Verified** | **76** source files (`React 19 + TS 5.6 + Vite 6 + Tailwind 3`, 9 pages, 21 components, 16 services, 8 branches, RTL/LTR), `15/15` Vitest tests, WCAG `6/6` contrast script, `dist/` build + dev HTTP 200 smoke certified |
| **Top Sustaining `$0/0` Workhorses** | `kilo/recursive/flint-v1.1:free` (**421** msgs), `tokenharbor/deepseek-v4.1-flash:free` (**338** msgs), `opencode/iceman-free` (**264** msgs), `opencode/hy4-flash-free` (**157** msgs), `opencode/flint-40b-free#high` (**156** msgs) |

---

## 2. Eight Forensic Bottlenecks Found & Exact Fixes Applied

| # | Forensic Finding (`opencode.db` / `opencode.log` / Upstream) | Root Cause | Exact Fix Applied |
|---:|---|---|---|
| **1** | **158x `provider.free-limit` (`retryAfterMs ~34178000` / ~9.5h) wasted calls + repeated lockouts** | `factory-auto-router.js` used a static 180s memory-only cooldown instead of the server's `retryAfterMs` | Added `parseCooldownFromError` (extracts server `retryAfterMs`, clamped `3m..12h`) + disk persistence (`loadCooldownState` / `saveCooldownState` in `factory-auto-cooldown.state.json`) in [`plugins/factory-auto-router.js`](../../../plugins/factory-auto-router.js) |
| **2** | **Subagents (`executor`/`auditor`) bypassed `opencode/auto` and repeatedly collided with exhausted primaries (`14x` InferX tenant quota 429s)** | `agents/*.md` pinned static `opencode/*` primaries; each newly spawned subagent retried `opencode` -> `inferx` before reaching `kilo` / `tokenharbor` | Added **cooldown pre-emption** (`isCooledPreempt` in `plugins/factory-auto-router.js` `prompt` hook): only when a session's active model/provider is cooled down (and `.opencode/opencode-fallback.jsonc` does NOT have `enabled: false`), pre-emptively switch to `selectOptimalRoute(...)`; lowered `inferx/Qwen3-Coder-Next-FP8` executor score (`94 -> 89`), ranked `kilo/recursive/flint-v1.1:free` (`93`) & `tokenharbor/deepseek-v4.1-flash:free` (`92`) ahead of tight-quota gateways, and added `'quota exceeded'` / `'tenant'` to [`workflow/common.ps1`](../../../workflow/common.ps1) `retryable_error_patterns` |
| **3** | **Legacy session habits (`1,120`-line plan, `4` auditor rounds in Phase 2, concurrent duplicate `executor`, manual broken `aihubmix/*` model calls failing in `0.3s`)** | Legacy session started prior to v2.1 rules + lacked hard instructions forbidding manual model overrides & duplicate executors | Hardened [`agents/maestro.md`](../../../agents/maestro.md) (`150`-line cap, `1-Strike Fix Cap`, explicit ban on manual subagent model overrides & concurrent duplicate executors); refined [`agents/auditor.md`](../../../agents/auditor.md) with Semantic Accuracy Rule (verified DOM/AST imports over naive file-literal regex counts) |
| **4** | **Bundled skills loaded `0` times (`concise-output`, `strict-verification`, `systematic-debugging`); `1,006` shell calls vs only `7` `prune` calls** | Agents did not explicitly require skill activation or batched commands + regular `prune` cadence | Added mandatory `# Mandatory Skills` directives to [`agents/maestro.md`](../../../agents/maestro.md), [`agents/executor.md`](../../../agents/executor.md), and [`agents/auditor.md`](../../../agents/auditor.md), plus Executor command-batching and `prune` every 6–8 tool calls |
| **5** | **Generated inside `C:\Users\Administrator` root (`3x` 30s `grep` timeouts, `3x` `Permission denied: edit`, ambiguous "فروع" interpretation)** | Session opened in user profile root and skipped short upfront clarification | Added `Step 0.5 — Workspace & Ambiguity Safety Gate` to [`agents/maestro.md`](../../../agents/maestro.md) banning new projects directly in `%USERPROFILE%` / `~`, scoping all `grep`/`glob` searches, and asking `<= 2` brief clarifying questions on ambiguous domain terms |
| **6** | **Generated site relied on generic `placeholder.svg` boxes** | Factory had no bundled design/typography/media skill for Arabic/bilingual web projects | Created Tier-S skill [`skills/arabic-web-design-media/SKILL.md`](../../../skills/arabic-web-design-media/SKILL.md) (paired Arabic fonts, WCAG AA, anti-AI-slop, banning recycled generic gray `placeholder.svg` in favor of tailored editorial SVG artwork or verified royalty-free photos + `onError` SVG fallback); wired into [`workflow/deploy.ps1`](../../../workflow/deploy.ps1), [`workflow/health-check.ps1`](../../../workflow/health-check.ps1), [`workflow/connect-free-providers.ps1`](../../../workflow/connect-free-providers.ps1), and [`workflow/SKILLS-AND-PLUGINS-GUIDE.md`](../../../workflow/SKILLS-AND-PLUGINS-GUIDE.md) (`27` managed files) |
| **7** | **Compaction Overflow / 429 Loop (`30x` `Compaction fallback failed` / `compaction.interrupted` in `opencode.log`)** | During Phase 3, `kilo/recursive/flint-v1.1:free` hit `provider rejected the request as too long; compacting` 30 times, and compaction sessions using `opencode/*` (`small_model`) repeatedly failed with `429 FreeUsageLimitError` | Compaction child sessions created with a cooled `opencode/*` model fire the `prompt` hook and are pre-empted by `isCooledPreempt` (`selectOptimalRoute({ agent: 'compaction', ... })` routes onto healthy non-`opencode` `$0/0` models like `tokenharbor/deepseek-v4.1-flash:free`), paired with mandatory Executor `prune` cadence to prevent context overflow |
| **8** | **Upstream `opencode-runtime-fallback@0.3.1` `isProviderWideRateLimitError()` only detects Anthropic TPM** | In `chunk-7t89ck77.js:1198-1203`, upstream `isProviderWideRateLimitError()` only matches `/workspace\s+input\s+tokens?\s+per\s+minute/i`, so it never treats `provider.free-limit`, `free-models-per-day`, or `tenant ... quota exceeded` as provider-wide | `plugins/factory-auto-router.js` bridges this upstream gap via `parseCooldownFromError`: classifies `provider.free-limit`, `FreeUsageLimitError`, `free usage limit reached`, `free-models-per-day`, and `tenant <id> quota exceeded` as persisted `providerWide` lockouts across the entire provider |

---

## 3. Specific Review Questions for Codex

1. **Cooldown Clamping & False-Positive Safety (`plugins/factory-auto-router.js`)**:
   - `parseCooldownFromError` clamps `retryAfterMs` to `[3m, 12h]` and sets `providerWide: true` on `provider.free-limit|FreeUsageLimitError|free usage limit reached|free-models-per-day|tenant ... quota exceeded`. Are any of those patterns too broad or risky on legitimate transient single-model 429s?
2. **Subagent Pre-emption Interaction with `opencode-runtime-fallback`**:
   - When `isCooledPreempt` triggers on `executor`/`auditor` (`prompt` hook calling `ctx.session.switchModel(...)` without registering the session in `autoSessions`), could there be any edge case with `opencode-runtime-fallback` state or `smoke-test.ps1` cross-provider tests?
3. **Compaction `small_model` Resilience (`opencode.json`)**:
   - During the stress test, `opencode/nemotron-3.5-lightning-free` (`small_model`) suffered `30` compaction interruptions once `opencode` hit its daily free limit. Keeping `opencode.json` `small_model` on `opencode/nemotron-3.5-lightning-free` preserves zero-key out-of-the-box startup — is there a safe runtime hook (`session.hook("compaction")`) or better alternative when `provider:opencode` is in persisted cooldown?
4. **Prompt Token Budget of New Agent Guardrails & Design Skill**:
   - Are the new `agents/*.md` rules and `arabic-web-design-media/SKILL.md` crisp enough without inflating per-turn system prompts on tight-context free models?
5. **Merge Readiness**:
   - Besides items 1–4 above, are there any security, billing-gate, PS 5.1, or test coverage gaps blocking PR #1 approval into `main`?

---

## 4. Local & Live Verification Evidence (Post-Hardening)

- **`.\workflow\health-check.ps1`** (repo clean env): `SUMMARY: PASS=13 WARN=0 FAIL=0` (`27` v2.1 files, `strict-free-no-copilot` intact, `1322` baseline catalog match).
- **`.\workflow\test-deploy.ps1`**: `exit 0` across all **20** isolated regression groups (including **Test 19**: `parseCooldownFromError`, `loadCooldownState`/`saveCooldownState`, `isModelInActiveCooldown`, `isProjectFallbackDisabled`, and cooled-down `executor` & `compaction` pre-emption -> `kilo/recursive/flint-v1.1:free`; **Test 20**: 4th Tier-S design skill, agent guardrails, and `tenant`/`quota exceeded` fallback patterns).
- **`.\workflow\connect-free-providers.ps1 -AuditSkills`**: verified all 4 bundled Tier-S skills (`concise-output`, `systematic-debugging`, `strict-verification`, `arabic-web-design-media`).
- **Live Deploy Snapshot**: `C:\Users\Administrator\.config\opencode-backups\backup-20261206-111603-905` (`27` files deployed; live host also verified with `free-plus-google` opt-in).
- **Windows PowerShell 5.1 CI (PR #1)**: verified green via `gh pr checks 1` on pushed commit (recorded in `ai-collab/RESUME.md` and `ai-collab/STATE.md`).
