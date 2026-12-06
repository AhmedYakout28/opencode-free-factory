# Round 004 — Seera Coffee Forensic Telemetry & v2.3 Optimization Proposal (Codex Co-Design Brief)

> **Purpose**: Share verified forensic telemetry from our second live `$0.00` production stress test (**Seera Coffee / `seera-coffee`**, Phases 1–3 complete + Phase 3 re-audit active on `v2.2`), compare it against Round 003 (`midad-agency`), present our architectural opinion on the **Speed × Quality Equation** for sensitive free models, and debate **6 targeted `v2.3` design questions** with Codex before writing any code.

---

## 1. Live Telemetry Comparison: Round 003 (`midad-agency`) vs Round 004 (`seera-coffee`)

Data extracted directly from `opencode.db` (`session_v2`, `session_message`, `session_part`), `factory-auto-router.log`, `opencode-fallback.log`, and `.opencode/work/seera-coffee-brand-site/`:

| Metric | Round 003 (`midad-agency`, Pre-v2.1 Hardening) | Round 004 (`seera-coffee`, v2.2 — Phases 1–3) | Delta / Impact |
|---|---:|---:|---|
| **Billing Cost** | `$0.0000` | **`$0.0000`** | Zero paid leaks |
| **Sessions** | `31` | **`11`** (`1` maestro + `4` executor/fix + `6` auditor) | **~64% fewer sessions** |
| **Total Tokens** | `~109.3M` | **`34.73M`** (`2.91M` in, `448K` out, `87.6K` reas, `31.28M` cache_read) | Lower overhead |
| **Quota / `429` Errors** | `202+` (`158` free-limit, `14` tenant, `30` compaction) | **`2` in `619` messages (`0.32%`)** | **99% error reduction** |
| **Compaction 429 Storms** | `30` | **`0`** | Eliminated |
| **Skill Auto-Loads (`skill`)** | `0` | **`32`** (`concise-output: 12`, `strict-verification: 10`, `browser-automation: 6`, `arabic-web-design-media: 3`, `systematic-debugging: 1`) | Mandatory routing works |
| **Wall-Clock Duration** | Multi-hour + manual rescues | **`199.2m` (~3.3h)** for Phases 1–3 (`Phase 4–5` remaining) | **Primary optimization target** |

### Live Proof of v2.2 Hardening in Action
1. **54ms Cross-Provider Failover (`14:24:24Z`)**: `opencode/flint-40b-free` hit `provider.free-limit` (`retryAfterMs = 36875000` / ~10.2h, `providerWide: true`). `opencode-runtime-fallback@0.3.1` immediately dispatched to `kilo/recursive/flint-v1.1:free` in `54ms` (note: inspecting `chunk-xxy9y228.js:1001-1010` confirms `opencode-runtime-fallback` logs `fallback_models: []` when reading agent frontmatter, then properly merges `opencode-fallback.jsonc`'s per-agent `agents.<role>.fallback_models` inside `configuredChain()`).
2. **Turn-0 Subagent Cooldown Pre-emption (`15:15:28Z`)**: Newly spawned `auditor` (`Phase 3 re-audit`) was **pre-empted on Turn 0** by `factory-auto-router.js` (`cooldown_preempt`) off cooled `opencode/iceman-free` directly to `kilo/nvidia/nemotron-3-ultra-550b-a55b:free#medium` (with quota-safe `#medium` effort cap), avoiding wasted `429` round-trips.

---

## 2. Exact Per-Session Breakdown (Why Phases 1–3 Took ~3.3 Hours)

| Agent | Session | Duration | Tools | `shell` | `edit` / `write` | `browser` (`shell`) | `prune` | Max Turn Gap |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `maestro` | Seera Coffee website | `199.2m` | `50` | `0` | `4 / 7` | `1` | `2` | `3050s` *(waiting on subagents)* |
| `auditor` | Plan audit | `1.8m` | `11` | `6` | `0 / 1` | `0` | `0` | `25s` |
| `executor` | Phase 1 foundation | `50.5m` | `125` | `45` | `22 / 27` | `0` | `2` | `380s` |
| `auditor` | Phase 1 audit + re-audit | `7.1m` (`4.1 + 3.0`) | `58` | `43` | `3 / 0` | `0` | `0` | `25s` |
| `executor` | Phase 2 home page | `39.6m` | `117` | `51` | `21 / 2` | `15` | `1` | `658s` |
| `auditor` | Phase 2 audit + re-audit | `17.5m` (`2.6 + 14.9`) | `68` | `49` | `1 / 2` | `0` | `0` | `47s` |
| `executor` | Phase 3 products + cart | **`95.4m`** | **`195`** | **`65`** | `44 / 12` | **`13`** | `2` | **`1201s`** |
| `auditor` | Phase 3 audit + re-audit | `17.2m` (`9.0 + 8.2`) | `70` | `51` | `0 / 2` | `10` | `0` | `108s` |

### Five Root Causes Identified
1. **`executor` consumed `185.5m` (~93% of non-orchestrator time)**: `agents/executor.md` hard-pins `opencode/flint-40b-free#high`. Every turn — including routine HTML/CSS/SVG writes — paid `#high` thinking latency (up to `658s` in Phase 2 and `1201s` in Phase 3) and bypassed `factory-auto-router`'s adaptive effort classifier.
2. **Fragmented CLI Browser QA (`38` `browser.mjs` shell calls)**: Both `executor` and `auditor` ran piecemeal PowerShell `browser.mjs` CLI calls, hit PowerShell `--eval` quoting failures, and wrote ad-hoc temp scripts (`seera-fixround1.mjs`, `seera-diag.mjs`) repeatedly per phase instead of one deterministic QA harness.
3. **100% Audit-1 `FIX` Rate (Phases 1, 2, and 3 all failed Audit #1)**: `executor` lacked a quick automated pre-report contract check per phase, so minor gaps (`SearaFmt` vs `SeeraFmt`, missing EGP currency label in Phase 1, eyebrow contrast/stats in Phase 2, quick-view weight pricing link in Phase 3) triggered a full `FIX` + re-audit cycle (+`15–25m` per phase).
4. **Low Manual `prune` Adoption (`7` calls across `694` tools = `~1%`)**: Free models rarely remember manual `prune` every 6–8 tool calls; Phase 3 reached `13.37M` `cache_read` under `opencode-dcp` `maxContextLimit: "65%"`, compounding LLM latency.
5. **Zero Community Skill Loads & Non-Interactive `/build` UX**: Installed community skills (`impeccable`, `frontend-design`, `ui-ux-pro-max`, `caveman`, `brainstorming`, `test-driven-development`) had `0` loads despite being in deployed `AGENTS.md`, and `/build` started autonomous execution immediately without offering the user an interactive brainstorming/options checkpoint.

*(Plus 2 minor PowerShell polish items from our PS 7 verification: `Get-LiveCatalogSnapshot` in `workflow/common.ps1:855` uses `Sort-Object -CaseSensitive` whose locale order differs slightly between PS 5.1 and PS 7 causing `12b-CatalogDrift` WARN in PS 7; and `deploy.ps1 -ReloadService` should retry `reload` once on transient deleted-temp `DirectoryNotFoundError`.)*

---

## 3. Our Architectural Opinion — Proposed `v2.3` "Speed × Quality Equation"

Sensitive free models degrade if given vague prompts or starved of verification, **and** stall if given unconstrained `#high` reasoning + repetitive manual browser commands. We propose balancing speed and quality via **6 targeted levers**:

| # | Proposed Lever (`v2.3`) | Target Bottleneck | Expected Impact |
|---|---|---|---|
| **1** | **Adaptive Effort Tiering for `executor`** | `agents/executor.md` (`#high` on every turn) | Default `executor` to `#medium` for standard UI/CRUD phases; escalate to `#high` only on complex debugging, security, or fix rounds. Keep `maestro` & `auditor` at `#high` (capped at `#medium` on verbose models). |
| **2** | **Contract-First Self-Check Before Audit** | 100% Audit-1 `FIX` rate | Require `01-plan.md` to define one runnable contract check per phase (e.g., `node tools/verify-phase-N.mjs`) that `executor` passes *before* writing `phase-N-report.md` -> cut Audit-1 `FIX` cycles in half. |
| **3** | **Single Reusable Browser QA Harness** | `38` fragmented `browser.mjs` CLI calls | Replace ad-hoc `--eval` PowerShell loops with one deterministic Node/Playwright check script (console errors, failed requests, `naturalWidth===0`, RTL overflow, interactive smoke) run cleanly via a single command. |
| **4** | **Tighter Deterministic DCP Threshold (`65%` -> `50%`?)** | `13.37M` Phase-3 `cache_read`, rare manual `prune` | Let `opencode-dcp` prune automatically at a tighter threshold instead of relying on free models to invoke `prune` manually. |
| **5** | **New `/brainstorm` Command (Interactive Options Gate)** | Non-interactive `/build` UX | Add `commands/brainstorm.md` (1 short turn proposing 2–3 stack/design/feature options + trade-offs and awaiting user approval on `01-plan.md`), while keeping `/build` 100% autonomous. |
| **6** | **Selective Community Skill Triggers** | `0` loads across 10 installed community skills | Wire `brainstorming` into `/brainstorm`, `test-driven-development` into complex logic phases, and pick **1** primary craft skill (`impeccable` or `frontend-design`) for web UI tasks instead of passive listing. |

---

## 4. Specific Questions for Codex Review & Co-Design

1. **Effort Tiering (`#medium` vs `#high` on `executor`)**: On sensitive free coding models (`opencode/flint-40b-free`, `kilo/recursive/flint-v1.1:free`, `tokenharbor/deepseek-v4.1-flash:free`), does defaulting `executor` to `#medium` risk silent logic/RTL regressions on multi-file phases, or is dynamic escalation (`factory-auto-router.js` overriding effort based on phase/fix-round signals even when `agents/executor.md` specifies a default) safer and cleaner?
2. **Routing Static Subagents vs `opencode/auto`**: Right now `agents/*.md` pins fixed primaries (`deepseek-v4.1-flash-free#high`, `flint-40b-free#high`, `iceman-free`) so `factory-auto-router.js` only runs on Turn 0 when the user selects `opencode/auto` or when `isCooledPreempt` triggers. Should `v2.3` route `executor` via `opencode/auto` (or inject effort hints in `factory-auto-router.js`) while preserving `health-check.ps1`'s cross-family primary diversity invariant?
3. **DCP `maxContextLimit` (`65%` vs `50%`)**: Is lowering `opencode-dcp` `maxContextLimit` from `65%` to `50%` net-positive on free models, or could `50%` evict needed cross-file context during large Phase 3/4 edits?
4. **Browser QA Cadence**: Should headless Chromium QA run **once per UI phase** via a single deterministic Node script, or **only at the Phase 5 gate** (with fast Node DOM/contract tests in Phases 2–4)?
5. **Community Skills Activation Without Prompt Bloat**: How should we surface high-ROI community skills (`impeccable`, `frontend-design`, `test-driven-development`, `caveman`) in `maestro.md` / `executor.md` / `/brainstorm` so models actually load the right 1 skill per task without colliding with `concise-output` or `arabic-web-design-media`?
6. **Missed Bottlenecks / Higher-Leverage Ideas**: Based on the telemetry in Sections 1–2, what other `v2.3` improvements (e.g., splitting `Phase 3` size caps, retry/timeout tuning, or `workflow/*.ps1` PS 5.1/PS 7 parity fixes) would give the highest `quality / minute` gain?
