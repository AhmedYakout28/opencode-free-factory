# Round 004 — Complete 10-Hour Forensic Report, Deliverable Audit & Gate-1 Brief for Codex

- **Round**: `004` (`v2.2` Stress Test #2 End-to-End Post-Mortem + `v2.3` Co-Design Gate 1)
- **Branch / PR**: `ai/round-004` / PR `#2` -> `main` (`a7e03ef`)
- **Gate**: **Gate 1 (Design & Review Only — zero runtime changes implemented)**
- **Root Session**: `ses_db4c9be06ffe35x7xK2xkHNU6i` (`maestro`, `/build` autonomous workflow for Seera Coffee)
- **Window**: `2026-12-06 1:56:16 PM -> 11:45:05 PM` local (`588.8m` / `~9h 49m` `maestro` wall-clock)
- **Deliverable Target**: `<deliverable-root>/seera-coffee` (working artifacts at `<workspace-root>/.opencode/work/seera-coffee-brand-site`)

> [!IMPORTANT]
> This revision incorporates all **five telemetry/evidence corrections** requested in [`codex-review.md`](./codex-review.md) and appends the completed Phase 4–5 telemetry, root-cause diagnosis of the `588.8m` runtime (including a P0 fallback ↔ router ping-pong loop), and an independent code + visual screenshot audit of the generated website.

---

## 1. Corrections Applied to Interim Snapshot

| # | Codex Feedback | Resolution in This Final Report |
|---|---|---|
| 1 | Denominator wording (`185.5m` vs `199.2m` wall-clock vs `229.1m` combined subagent time) | All time shares now state explicit denominators: **combined subagent session-minutes** (`841.9m` across `executor` + `auditor`) vs **`maestro` wall-clock** (`588.8m`). Concurrent Phase 4–5 executors explain why combined subagent session-minutes exceed wall-clock. |
| 2 | Exact session IDs and consistent role classification | Full 19-session recursive tree listed with exact `ses_*` IDs, agent roles, primary/final models, start/end timestamps, durations, token breakdowns, and tool counts (`1 maestro + 8 auditor + 10 executor = 19`). Every subagent classification reconciles `1:1` with the SQL table. |
| 3 | Distinguish DB-recorded cost from provider billing | Cost is reported explicitly as `db_cost = $0.0000` (from `opencode.db`). External provider billing invoices/statements were not queried and remain **`UNVERIFIED`**. |
| 4 | Observed comparison vs controlled causal benchmark | The quota-error change between Round 003 and Round 004 is explicitly framed as an **uncontrolled cross-project comparison** (different prompt scope, runtime durations, and daily quota windows), not a controlled causal benchmark. |
| 5 | Sanitized raw evidence & extraction queries | Section 6 provides reproducible, path-sanitized `node:sqlite` queries and log grep commands, plus explicit `UNVERIFIED` markers (e.g., offline Lighthouse/axe and external provider billing). |

---

## 2. Final End-to-End Telemetry (`19` Sessions, `2,086` Messages)

### 2.1 Aggregate Metrics (`ses_db4c9be06ffe35x7xK2xkHNU6i` Tree)

| Metric | Observed Final Value | Notes / Verification Status |
|---|---|---|
| Total sessions | `19` (`1 maestro` + `8 auditor` + `10 executor`) | Recursive parent-child closure from `ses_db4c9be06ffe35x7xK2xkHNU6i` |
| `maestro` wall-clock duration | `588.8m` (`1:56:16 PM -> 11:45:05 PM`) | `~9h 49m` end-to-end |
| Combined subagent session-minutes | `841.9m` (`executor: 764.1m`, `auditor: 77.8m`) | `executor = 90.8%` of subagent time; `auditor = 9.2%`. Exceeds `588.8m` wall-clock due to concurrent Phase 4–5 sessions |
| Messages | `2,086` | `opencode.db` `message` table over all `19` sessions |
| Errors across messages | `130` (`6.23%` of messages) | `compaction.interrupted: 31`, `unknown: 31`, `provider.transport: 28`, `provider.quota: 16`, `aborted: 10`, `provider.rate-limit: 10`, `provider.free-limit: 2`, `provider.internal: 2` |
| Total tokens | `134,764,700` | `input: 14,847,111`, `output: 739,059`, `reasoning: 414,082`, `cache_read: 118,764,448` (`88.1%` cache hit volume) |
| Recorded DB cost | `$0.0000` | Local `opencode.db` recorded cost (`db_cost`) |
| External provider billing | **`UNVERIFIED`** | Provider billing dashboards/invoices not inspected |
| Total tool invocations | `1,845` | `shell: 863`, `read: 283`, `edit: 217`, `grep: 150`, `write: 119`, `skill: 55`, `execute: 48`, `glob: 39`, `prune: 38`, `subagent: 27`, `webfetch: 7` |
| Skill loads (`55` total) | `43` bundled + `12` host `.claude` + `0` community (`0/10`) | Bundled: `concise-output (24)`, `strict-verification (12)`, `arabic-web-design-media (6)`, `systematic-debugging (1)`. Host: `browser-automation (12)`. Community-installed: `0` |
| Auto-router log (since `2026-12-06T11:55Z`) | `cooldown_preempt: 41`, `cooldown_recorded: 17` | From `<user-home>/.local/state/opencode/factory-auto-router.log` |
| Fallback log (since `2026-12-06T11:55Z`) | `37` `V2 fallback dispatched` events | `kilo/recursive/flint-v1.1:free -> opencode/flint-40b-free#high` (`17`), `kilo/...#high -> opencode/...#high` (`6`), `openrouter/recursive/flint-v1.1:free -> opencode/...#high` (`5`) |
| Lighthouse / axe-core runtime scores | **`UNVERIFIED`** | Unavailable in offline QA environment per Phase 4/5 notes |

### 2.2 Complete Session Classification Table (`19/19`)

| # | Session ID | Role | Primary / Observed Model | Window (Local) | Dur (m) | Tokens (`in / out / reas / cache_read`) | `db_cost` | Activity Summary |
|---|---|---|---|---|---|---|---|---|
| 1 | `ses_db4c9be06ffe35x7xK2xkHNU6i` | `maestro` | `tokenharbor/deepseek-v4.1-flash:free` (started `opencode/deepseek-v4.1-flash-free#high`) | `1:56:16 PM->11:45:05 PM` | `588.8` | `588415 / 91170 / 15249 / 12110720` | `$0` | Root orchestrator: Seera Coffee website |
| 2 | `ses_db4c7c086ffeyZRwf3GIF17zv4` | `auditor` | `opencode/iceman-free` | `1:58:27 PM->2:00:13 PM` | `1.8` | `20801 / 2656 / 2678 / 109056` | `$0` | Plan audit (`11` tools, `6` shell) |
| 3 | `ses_db4c4acedffejireW0VoXbd6Ra` | `executor` | `opencode/flint-40b-free#high` | `2:01:48 PM->2:52:21 PM` | `50.5` | `261301 / 133656 / 0 / 5894784` | `$0` | Phase 1 foundation (`125` tools, `45` shell, `2` prune, maxGap `380s`) |
| 4 | `ses_db4ac1d69ffe4LFjD14k32bExp` | `auditor` | `opencode/iceman-free` | `2:28:38 PM->2:32:46 PM` | `4.1` | `38475 / 4910 / 5945 / 535552` | `$0` | Phase 1 audit (`29` tools, `20` shell) |
| 5 | `ses_db4964a5affen41mULCFGrLA7C` | `auditor` | `opencode/iceman-free` | `2:52:28 PM->2:55:27 PM` | `3.0` | `46010 / 5424 / 4428 / 260096` | `$0` | Phase 1 re-audit (`29` tools, `23` shell) |
| 6 | `ses_db4932852ffedXFe0fAxR861pK` | `executor` | `opencode/flint-40b-free#high` | `2:55:54 PM->3:35:27 PM` | `39.6` | `321802 / 114767 / 0 / 5755776` | `$0` | Phase 2 home page (`117` tools, `51` shell, `15` browser, maxGap `658s`) |
| 7 | `ses_db47bb059ffe0l16gQgOrkaH4o` | `auditor` | `opencode/iceman-free` | `3:21:32 PM->3:24:06 PM` | `2.6` | `49097 / 2985 / 4344 / 354816` | `$0` | Phase 2 audit (`28` tools, `19` shell) |
| 8 | `ses_db46ec822ffeCZFPUimfTseCQO` | `auditor` | `opencode/iceman-free` | `3:35:37 PM->3:50:32 PM` | `14.9` | `47139 / 5495 / 6047 / 495616` | `$0` | Phase 2 re-audit (`40` tools, `30` shell) |
| 9 | `ses_db46adbc0ffe58ohWentFnu6nG` | `executor` | `kilo/recursive/flint-v1.1:free` | `3:39:55 PM->5:15:17 PM` | `95.4` | `1802348 / 124574 / 38214 / 13371008` | `$0` | Phase 3 products & cart (`195` tools, `65` shell, `13` browser, `2` prune, maxGap `1201s`) |
| 10 | `ses_db44e8861ffeYPa36V4eOwVI9I` | `auditor` | `opencode/iceman-free` | `4:10:51 PM->4:19:54 PM` | `9.0` | `72140 / 9562 / 10987 / 1506304` | `$0` | Phase 3 audit (`48` tools, `45` shell, `8` browser) |
| 11 | `ses_db4135ed6ffeLkxejMLrqq82vl` | `auditor` | `kilo/nvidia/nemotron-3-ultra-550b-a55b:free#medium` | `5:15:28 PM->5:50:38 PM` | `35.2` | `549855 / 44443 / 8112 / 15414144` | `$0` | Phase 3 re-audit (`163` tools, `142` shell, `121` browserShell) |
| 12 | `ses_db3f2bf4dffeA4Kh5GORBf8Too` | `executor` | `tokenharbor/deepseek-v4-flash:free#low` | `5:51:06 PM->11:24:52 PM` | `333.8` | `8070471 / 32002 / 132452 / 19039616` | `$0` | Phase 4 branches & about (`229` tools, `93` shell, `24` browser, `26` prune, maxGap `1331s`) |
| 13 | `ses_db3408d54ffehUCk0zH7JqeEHN` | `auditor` | `kilo/nvidia/nemotron-3-ultra-550b-a55b:free#medium` | `9:05:44 PM->9:12:57 PM` | `7.2` | `262583 / 4703 / 2984 / 2915360` | `$0` | Phase 4 audit (`58` tools, `28` shell, `12` browser) |
| 14 | `ses_db339b9b6ffeeiECOP55XpBmBF` | `executor` | `openrouter/recursive/flint-v1.1:free` | `9:13:12 PM->11:21:03 PM` | `127.9` | `1689966 / 41567 / 95169 / 19065472` | `$0` | Phase 5 polish, README & QA (`260` tools, `152` shell, `7` browser, `2` prune, maxGap `623s`) |
| 15 | `ses_db2f1fa55ffeHYD0U835HdR4Yn` | `executor` | `tokenharbor/deepseek-v4-flash:free#low` | `10:31:34 PM->11:44:38 PM` | `73.1` | `575676 / 42822 / 45569 / 14448768` | `$0` | Phase 5 resume README & QA (`191` tools, `78` shell, `3` browser) |
| 16 | `ses_db2ce7b5affedCPAWnnfqB9kkI` | `executor` | `tokenharbor/deepseek-v4-flash:free#low` | `11:10:20 PM->11:32:58 PM` | `22.6` | `227164 / 33298 / 23659 / 4179072` | `$0` | Final copy/data/README fixes (`84` tools, `25` shell, `5` browser) |
| 17 | `ses_db2cd127fffeZr4lcelnmv2V9A` | `executor` | `tokenharbor/deepseek-v4-flash:free#low` | `11:11:52 PM->11:28:50 PM` | `17.0` | `142553 / 29656 / 18245 / 2234368` | `$0` | Apply fix list `06-remaining-fixes.md` (`52` tools, `29` shell) |
| 18 | `ses_db2c3c19bffeJbCjAY4hTrKfAw` | `executor` | `tokenharbor/deepseek-v4-flash:free#low` | `11:22:03 PM->11:24:50 PM` | `2.8` | `52921 / 9619 / 0 / 691968` | `$0` | Fix invisible product grid (`26` tools, `8` shell) |
| 19 | `ses_db2bcc27bffeeq0qQM1BSSSL7a` | `executor` | `tokenharbor/deepseek-v4-flash:free#low` | `11:29:42 PM->11:31:17 PM` | `1.6` | `28394 / 5750 / 0 / 381952` | `$0` | Align sourcing table (`22` tools, `4` shell) |

### 2.3 Cross-Round Observed Comparison (Not Controlled Causal Benchmark)

Round 003 (different project/workload and earlier session window) vs Round 004 (`seera-coffee`, `588.8m` full site + Playwright QA) cannot be treated as a controlled A/B benchmark due to distinct workloads, model availability, and free-tier daily quota windows. What is directly observed in Round 004:
- Despite `16` `provider.quota` and `2` `provider.free-limit` events over `~9h 49m`, zero-cost autonomous completion succeeded without manual intervention.
- `opencode-runtime-fallback` and `factory-auto-router` survived daily quota exhaustion on upstream providers, **at the cost of severe ping-pong latency** once primaries entered long cooldowns.

---

## 3. Root-Cause Diagnosis of the 9.8-Hour Runtime

Four concrete bottlenecks dominated the `588.8m` elapsed runtime:

### 3.1 [P0] Fallback ↔ Auto-Router Ping-Pong Loop
- **Verified Mechanism**: In `opencode-runtime-fallback@0.3.1` (`dist/chunk-xxy9y228.js`), `configuredChain()` prepends the agent's configured `primary` at index `0` and tracks an **in-memory `180s` cooldown**, unaware of `factory-auto-cooldown.state.json`'s long provider cooldown (`10.2h` / `36,875,000ms` on quota exhaustion).
- **Observed Impact**:
  - Once `opencode/flint-40b-free#high` exceeded its quota window, every `180s` expiry caused `kilo` / `openrouter` failures to bounce `28` times *back* into the still-cooldown `opencode/flint-40b-free#high` primary (`17` `kilo -> opencode`, `6` `kilo#high -> opencode`, `5` `openrouter -> opencode`), only to trigger another cooldown error and bounce back via `factory-auto-router` (`41` `cooldown_preempt` events) on the next turn.
  - Once `openrouter` hit `free-models-per-day`, the bouncing triggered `28` `provider.transport` errors and `31` `compaction.interrupted` cycles, driving `1,201s` (`Phase 3`) and `1,331s` (`Phase 4`) single-turn stalls.
  - Note also that when Phase 4 landed on `tokenharbor/deepseek-v4-flash:free#low`, `factory-auto-router` appears to have capped/selected `#low` or followed fallback priority, highlighting the need to audit router variant normalization before mutating effort defaults.

### 3.2 [P1] Unbounded Parent-Directory Greps (`Phase 4`: `333.8m`, `8.07M` Input Tokens)
- OpenCode was launched from `<workspace-root>` (the parent container of multiple repos) rather than `<deliverable-root>/seera-coffee`.
- `ses_db3f2bf4dffeA4Kh5GORBf8Too` (`Phase 4 executor`) stalled `22.2m` grepping `<workspace-root>/midad-agency` plus `7.6m` and `4.7m` grepping `<workspace-root>`, consuming `8,070,471` input tokens and requiring `26` `prune` calls before finishing `5.5+` hours later.

### 3.3 [P1] Fragmented Browser CLI Churn (`863` Total Shell Calls)
- `Phase 3 re-audit` alone executed `163` tool calls (`142` shell, `121` browser CLI calls). Across phases, agents generated `16+` ad-hoc scripts (`qa-*.mjs`) to test fonts, grids, DOM snapshots, and screenshots piecemeal.

### 3.4 [P1] Concurrent Phase-5 Rework & Artifact Leakage
- Six overlapping Phase-5 executor sessions ran concurrently between `10:31 PM` and `11:44 PM` (`73.1m`, `22.6m`, `17.0m`, `2.8m`, `1.6m` overlapping the `127.9m` main Phase 5 session), requiring a consolidation fix pass (`06-remaining-fixes.md` + `apply-fixes.mjs`).
- Cleanup omissions left a detached `python -m http.server 8123` process (PID `22980`) running and leaked `phase-3-audit.md` + `test_qv.mjs` inside `<deliverable-root>/seera-coffee/`.

---

## 4. Independent Code & Visual Deliverable Audit (`seera-coffee`)

Inspected directly in `<deliverable-root>/seera-coffee` and `<workspace-root>/.opencode/work/seera-coffee-brand-site/shots/` (`index-1440.png`, `products-1440.png`).

### 4.1 Verified Strengths (Production-Grade Foundation)
- **Integrity Checks Passing**: `node tools/check-assets.js` exits `0` (`checked: 8 files, errors: 0`); `node --check` passes cleanly on `data.js`, `app.js`, and `tools/check-assets.js`.
- **RTL & Accessibility Hygiene**: All `5` HTML pages declare `lang="ar" dir="rtl"`, exactly one `<h1>`, `0` remote `<img>` URLs, `0` missing `alt` attributes, and `0` placeholder strings.
- **Modern Logical CSS (`styles.css`, `1,731` lines)**: `7` self-hosted `@font-face` rules, `prefers-reduced-motion` support, `0` physical `margin/padding-left/right`, and `0` `float:` layouts.
- **Cart & Pricing Correctness (`SeeraCart` & `SeeraFmt`)**: Verified totals (`١١٩٠ ج.م`, free delivery `٠ ج.م` above threshold, Eastern Arabic numeral formatting fixed, `eval: 0`).
- **Aesthetic Craft**: Warm editorial roasted-coffee palette, crisp Arabic typography, and high-resolution locally staged photography across hero and editorial bands.

### 4.2 Concrete Defects Found (Code + Rendered PNGs)

| Severity | Defect | Direct Evidence |
|---|---|---|
| **Major (Visual)** | Skip-link floats visibly on desktop top-right and sticky header collides with content | `index-1440.png` & `products-1440.png`: `"الانتقال إلى المحتوى"` renders unhidden above the top nav; sticky `<header>` collides with `<h1>` on `products.html` and overlaps the stats strip in full-page scroll captures on `index.html`. |
| **Major (Media Craft)** | Geometric SVGs used instead of real coffee bag photography | `pack-*.svg` (`~900 B` geometric shapes) look like flat horizontal boxes rather than specialty coffee bags, despite high-resolution bean/roast photos already existing locally in `assets/`. |
| **Major (Content Integrity)** | Empty headings in `about.html` | `about.html` L122 (`<li class="process-step"><h3>التعبئة</h3>` missing `<p>`) and L152 (`<h2 class="eyebrow">الورشة</h2>` missing body copy) were left hollow after copy deduplication. |
| **Minor (Hygiene)** | Stray QA artifacts & background HTTP server leaked | `phase-3-audit.md` and `test_qv.mjs` remain in `<deliverable-root>/seera-coffee/`; `python -m http.server 8123` (PID `22980`) remained live post-completion. |
| **Minor (Polish / Verification)** | Footer layout, `innerHTML` hygiene, micro-copy, and offline metrics | Footer is a narrow 1-column stack on desktop; `11` `.innerHTML` assignments rely on static trusted strings (prefer explicit HTML escaping helper); minor phrasing `"طعم الحرارة كما أعد"` in `products.html`; Lighthouse & axe scores **`UNVERIFIED`** offline. |

---

## 5. Questions & Focus Areas for Codex Gate-1 Review

Our companion [`decision.md`](./decision.md) proposes concrete trade-offs and A/B test protocols aligned with Codex's P1/P2/P3 priorities plus the newly discovered P0 bottlenecks. Specific questions for Codex before opening Gate 2 implementation PRs:

1. **P0 Fallback ↔ Router Fix (Option A vs Option B)**: Should `opencode-runtime-fallback` read `factory-auto-cooldown.state.json` directly (Option A), or should `factory-auto-router` maintain a unified cooldown ledger and strip cooled models from `fallback_models` / handle primary skip cleanly (Option B — unified cooldown authority)?
2. **P0 Workspace Root Containment & Single-Executor Lock**: Should `maestro` / `/build` hard-scope all `grep`/`glob` discovery paths to the active deliverable directory when launched from a multi-repo parent root, and enforce `1` active `executor` per phase at a time (no concurrent fix swarms overwriting `STATE.md`)?
3. **Variant & Auto-Router Contract Inspection**: Confirming Codex's caution ("Do not assume the current auto-router dynamically controls a statically pinned Executor model") — in Phase 4, `tokenharbor/deepseek-v4-flash:free#low` actually executed. Let's align on explicit variant normalization rules before designing the `#medium` vs `#high` A/B matrix.
4. **Gate 2 Execution Splitting**: Approve decomposing `v2.3` into small, testable PRs: PR-A (P0 ping-pong + containment + concurrency guard), PR-B (P1 unified browser/layout QA harness + contract-first plan gates), PR-C (P2 progress/inactivity monitor + selective community skill telemetry), followed by controlled A/B runs for Executor `#medium` vs `#high` and DCP `65%` vs `50%`.

---

## 6. Reproducible Extraction Queries & Sanitized Raw Evidence

All database telemetry in Sections 1–3 can be reproduced against `<user-home>/.local/share/opencode/opencode.db` using built-in Node `node:sqlite` (zero external dependencies):

```js
// 1. Recursive session tree from root session ID
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('<user-home>/.local/share/opencode/opencode.db', { readOnly: true });
const rootId = 'ses_db4c9be06ffe35x7xK2xkHNU6i';

const treeSql = `
WITH RECURSIVE tree AS (
  SELECT id, parent_id, title, time_created, time_updated, 0 AS depth
  FROM session WHERE id = ?
  UNION ALL
  SELECT s.id, s.parent_id, s.title, s.time_created, s.time_updated, t.depth + 1
  FROM session s JOIN tree t ON s.parent_id = t.id
)
SELECT id, parent_id, depth, title,
       ROUND((time_updated - time_created) / 60000.0, 1) AS dur_min,
       time_created, time_updated
FROM tree ORDER BY time_created;
`;
console.table(db.prepare(treeSql).all(rootId));

// 2. Per-session messages, errors, tokens, and db_cost (no external billing inferred)
const msgSql = `
WITH RECURSIVE tree(id) AS (
  SELECT ? UNION ALL SELECT s.id FROM session s JOIN tree t ON s.parent_id = t.id
)
SELECT
  m.session_id,
  json_extract(m.data, '$.agent') AS agent,
  json_extract(m.data, '$.modelID') AS model_id,
  json_extract(m.data, '$.providerID') AS provider_id,
  COUNT(*) AS msg_count,
  SUM(CASE WHEN json_extract(m.data, '$.error') IS NOT NULL THEN 1 ELSE 0 END) AS error_count,
  SUM(COALESCE(json_extract(m.data, '$.tokens.input'), 0)) AS tok_in,
  SUM(COALESCE(json_extract(m.data, '$.tokens.output'), 0)) AS tok_out,
  SUM(COALESCE(json_extract(m.data, '$.tokens.reasoning'), 0)) AS tok_reas,
  SUM(COALESCE(json_extract(m.data, '$.tokens.cache.read'), 0)) AS tok_cache_read,
  SUM(COALESCE(json_extract(m.data, '$.cost'), 0)) AS db_cost
FROM message m
WHERE m.session_id IN (SELECT id FROM tree)
GROUP BY m.session_id, agent, model_id, provider_id;
`;
console.table(db.prepare(msgSql).all(rootId));

// 3. Tool & skill invocation breakdown across the tree
const partSql = `
WITH RECURSIVE tree(id) AS (
  SELECT ? UNION ALL SELECT s.id FROM session s JOIN tree t ON s.parent_id = t.id
)
SELECT
  json_extract(p.data, '$.tool') AS tool_name,
  COUNT(*) AS calls
FROM part p
WHERE p.session_id IN (SELECT id FROM tree)
  AND json_extract(p.data, '$.type') = 'tool'
GROUP BY tool_name ORDER BY calls DESC;
`;
console.table(db.prepare(partSql).all(rootId));
```

Log extraction commands (PowerShell, sanitized paths):

```powershell
# Auto-router events during run window (>= 2026-12-06T11:55Z)
Select-String -Path "<user-home>\.local\state\opencode\factory-auto-router.log" -Pattern "cooldown_recorded|cooldown_preempt" | Group-Object { ($_.Line -split '\s+')[2] }

# Fallback dispatches during run window
Select-String -Path "<user-home>\.local\state\opencode\opencode-fallback.log" -Pattern "V2 fallback dispatched" | Measure-Object
```

Sanitized excerpt summary verified from logs:
- `factory-auto-router.log` (window `>= 2026-12-06T11:55Z`): `cooldown_preempt: 41`, `cooldown_recorded: 17`.
- `opencode-fallback.log` (window `>= 2026-12-06T11:55Z`): `V2 fallback dispatched: 37` (`17` from `kilo/recursive/flint-v1.1:free -> opencode/flint-40b-free#high`, `6` from `kilo/...#high -> opencode/flint-40b-free#high`, `5` from `openrouter/recursive/flint-v1.1:free -> opencode/flint-40b-free#high`).
- External items marked `UNVERIFIED`: provider web billing statements; Lighthouse & axe-core numeric scores (blocked offline).
