# Stress Test #3 — `noor-dental` Arabic RTL Clinic Site (`v2.3.1 -> v2.3.3` Live Hardening)

- **Workload**: Single-branch, customer-facing Arabic **RTL** cosmetic dental clinic web app (`React 18 + Vite 5 + strict TypeScript + Tailwind 3 + Playwright click QA + Vitest`) built inside `<project-root>` (`opencode/auto`, `strict-free-no-copilot`).
- **Execution Window**: `2026-12-07T14:03:51Z` to `2026-12-07T22:04:36Z` (live hardening across `PR #6` / `v2.3.1`, `PR #7` / `v2.3.2`, and `PR #8` / `v2.3.3`).
- **Measurement Scope Note**: `db_cost = $0.000000` is recorded locally in `opencode.db`; external provider billing remains `UNVERIFIED`. Comparisons before vs. after `v2.3.3` (`19:54:07Z` live reload) reflect different phases within the same project workload rather than an isolated controlled A/B harness.

---

## 1. Deliverable Verification Results

| Check | Scope & Command | Observed Result |
|---|---|---|
| **TypeScript & Production Build** | `npm run build` (`tsc --noEmit` app + node + `vite build`) | **PASS** (exit `0` in `1.35s`; `31` files under `src/`, `dist/`: `1.48 kB` HTML, `11.18 kB` CSS, `183.09 kB` JS) |
| **Unit Tests** | `npm test` (`vitest run`) | **PASS** (**3 files / 24/24 tests** in `999ms`: `sanitize.test.ts` 6, `estimate.test.ts` 7, `booking.test.ts` 11) |
| **Playwright Click QA** | `npm run qa:clicks -- --only all` (`<project-root>/scripts/qa-clicks.mjs`) | **PASS** (**22/22 checks**, `0` console/page/network errors across `filter`, `theme`, `booking`, `map`, `print`) |
| **Independent Phase Audits** | Phases 1–4 (`01-plan.md`, `02-plan-audit.md`, `phase-[1-4]-{report,audit}.md`) | **ALL PASS** (`0` blocking issues; Phase 2 contrast/copy fix resolved & re-audited) |

### Non-Blocking Launch Checklist Items (`<project-root>/README.md`)
1. Replace placeholder phone / WhatsApp (`+966550000000`), Google Maps link (`googleMapsUrl`), and real doctor photos in `src/data/clinic.ts`.
2. Reconcile advertised clinic hours (`10:00 – 21:00` in `src/data/clinic.ts`) with booking slot generation (`10:00–20:30` last start in `src/lib/booking.ts`).
3. Have a native Arabic medical copywriter review specialized dental terms in `src/data/services.ts` and check SVG/favicon assets (`public/favicon.svg`).

---

## 2. Full Telemetry (`opencode.db`, 14 Sessions / 988 Turns / \$0.0000)

| Metric | Observed Value | Notes |
|---|---:|---|
| **Total Sessions** | **14** | `1 maestro` + `4 auditor` + `9 executor` |
| **Assistant Turns** | **988** | Zero fatal unrecovered session hangs after `v2.3.3` |
| **Tokens Processed** | **15.77M** | `15,046,093` input, `480,394` output, `243,315` reasoning |
| **DB-Recorded Cost** | **\$0.000000** | Strictly `$0.0000` across all 14 sessions (`strict-free-no-copilot`) |

### Per-Model Performance Breakdown

| Model & Variant | Turns | Avg Turn | Max Turn | Total Time | Errors | Output Tok | Reasoning Tok |
|---|---:|---:|---:|---:|---:|---:|---:|
| `kilo/recursive/flint-v1.1:free#high` | `345` | `55.9s` | `623.9s` | `321.4m` | `2` | `65,482` | `183,917` |
| `opencode/flint-40b-free#high` | `163` | `24.9s` | `592.6s` | `67.5m` | `1` | `163,987` | `0` |
| `tokenharbor/deepseek-v4.1-flash:free#high` | `100` | `9.7s` | `80.9s` | `16.2m` | `0` | `94,970` | `0` |
| `opencode/deepseek-v4.1-flash-free#high` | `88` | `9.7s` | `91.4s` | `14.2m` | `0` | `29,617` | `15,213` |
| `kilo/nvidia/nemotron-3-ultra-550b-a55b:free#medium` | `63` | `29.9s` | `95.1s` | `31.4m` | `1` | `50,335` | `5,628` |
| `opencode/iceman-free#default` | `58` | `17.2s` | `104.2s` | `16.6m` | `2` | `24,267` | `16,866` |
| `opencode/deepseek-v4.1-flash-free#default` | `56` | `9.3s` | `57.8s` | `8.7m` | `0` | `14,938` | `13,047` |
| `openrouter/recursive/flint-v1.1:free#default` | `53` | `25.3s` | `174.4s` | `22.3m` | `1` | `10,390` | `7,614` |
| `tokenharbor/deepseek-v4-flash:free#high` | `35` | `35.2s` | `850.8s` | `20.5m` | `1` | `18,546` | `0` |
| `tokenharbor/deepseek-v4.1-flash:free#default` | `14` | `9.1s` | `25.2s` | `2.1m` | `0` | `7,468` | `0` |
| `nvidia/nvidia/nemotron-3-ultra-550b-a55b#default` | `10` | `73.0s` | `300.0s` | `12.2m` | `2` | `386` | `288` |
| `openrouter/nvidia/nemotron-3-ultra-550b-a55b:free#default` | `2` | `45.0s` | `45.0s` | `1.5m` | `2` | `0` | `0` |
| `kilo/nvidia/nemotron-3-ultra-550b-a55b:free#default` | `1` | `45.0s` | `45.0s` | `0.8m` | `1` | `0` | `0` |

---

## 3. Live Hardening Fixes Shipped During the Run (`PR #6` -> `PR #8`)

### `v2.3.1` (`PR #6`) — Workspace Guard Assets & Adaptive Effort
- Added read-only runtime asset allowances for `~/.config/opencode/workflow/browser-qa.mjs` and OpenCode shell `.out` spillover files in `lib/workspace-guard.js`.
- Fixed Windows slash flags (`/F`, `/PID`), `node -e` string escapes (`s:\n`), and regex literals inside `evaluateShellWorkspaceAccess`.
- Added initial adaptive `#medium`/`#high` executor effort escalation in `plugins/factory-auto-router.js`.

### `v2.3.2` (`PR #7`) — Subagent Quota Recovery, Deduplication & Timeout Parity
- Added Layer 1 (`prompt`/`context` hook `<background-result state="error">` interception) and Layer 2 (sync `subagent.execute` wait/re-dispatch across `st.active` for throwing and non-throwing failures) so child `free usage limit` errors recover silently without halting `maestro`.
- Fixed follow-up `targetChildSessionID` lease reuse in `lib/executor-guard.js`, reload singleton disposal, cooldown/dispatch event deduplication, `Error` instance matching in `lib/cooldown-fallback.js` (`stringifyErrorForMatch`), `2>/dev/null` / `NUL` & `hex.match(/../g)` shell false positives, and aligned `timeout_seconds = 90`.

### `v2.3.3` (`PR #8`) — Live Forensic Fixes (QA Deletion, Executor Speed & Shell False Positives)
- **Stopped deleting `scripts/qa-clicks.mjs` (`lib/executor-guard.js`)**: `isTempQaArtifactPath` previously only exempted `tools/`, `assets/`, and `src/` — causing `executor_cleanup` to delete `scripts/qa-clicks.mjs` (`filesRemoved: 1`) three times in a row, which made `maestro` falsely accuse `executor` of fabricating reports and waste >2 hours repeating Phase 2 fixes. Restricted auto-cleanup strictly to unreferenced top-level scratch files directly in `deliverableRoot` while exempting project subdirectories (`scripts/`, `tests/`, `test/`, `e2e/`, etc.) and `package.json` `"scripts"` targets.
- **Executor speed & adaptive effort (`plugins/factory-auto-router.js`, `workflow/allowlist.json`, `workflow/sync-providers.ps1`)**: Promoted `tokenharbor/deepseek-v4.1-flash:free` (`executor: 93`) ahead of throttled `kilo/recursive/flint-v1.1:free` (`executor: 91`), dropped `tokenharbor/deepseek-v4-flash:free` below `4.1` so `4.1` always wins tie-breakers, applied adaptive `#medium` effort during `cooldown_preempt` (ignoring benign phrases like `"0 console errors"`), and added a `15s` cap on `awaitingExecutionUntilMs` cleared by `session.step.started` so `session.execution.succeeded` never wedges leases.
- **Eliminated remaining shell containment false positives (`lib/workspace-guard.js`, `AGENTS.md`)**: Skipped multiline/CSS block comments (`/* ... */` + `@media print { ... }`) during shell brace expansion & `/` absolute-path checks, allowed read-only Playwright cache dir & Chromium binary checks (`ms-playwright` / `chrome.exe`), supported PowerShell `2>$null`, and documented Windows PowerShell 5.1 shell hygiene in `AGENTS.md`.

---

## 4. Before vs. After `v2.3.3` Live Cutover (`19:54:07Z`)

| Telemetry Signal (`factory-auto-router.log` & `opencode.db`) | Before `v2.3.3` (`14:03Z–19:54Z`) | After `v2.3.3` (`19:54Z–22:04Z`) |
|---|---:|---:|
| **`workspace_containment_blocked` events** | `61` (incl. `browser-qa`, `ms-playwright`, `/* ... */` CSS, `NUL` false positives) | `6` (all `6` legitimate multi-repo parent containment blocks; **0 false positives**) |
| **Accidental `scripts/qa-clicks.mjs` deletions** | `3` (`filesRemoved: 1` on `executor_cleanup`) | **0** (survived all `4` post-`v2.3.3` executor sessions intact) |
| **Cooldown-preempted `executor` model** | `kilo/recursive/flint-v1.1:free#high` | **`tokenharbor/deepseek-v4.1-flash:free`** |
| **Executor session avg / max turn latency** | `42.8s–104.8s` avg, max `623.9s` | **`3.9s–14.6s` avg, max `80.9s`** (Phase 3 closeout + full Phase 4 finished in `10.2m`) |
| **`cooldown_recorded` / `fallback_dispatched` retries** | `16` / `11` | **`0` / `0`** (every post-`v2.3.3` session succeeded on first route) |
