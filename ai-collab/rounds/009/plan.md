# Round `009` Gate-1 Plan — OpenCode Free Factory `v2.6`

- **Baseline**: `main` @ `f18f958` (`v2.5` + `v2.5.1` merged via PRs `#22`–`#26`)
- **Identity**: **"Free models, with proof — not promises"**
- **Execution Model**: 4 small, independent stacked PRs (NO auto-merge; human approval required)
- **Hard Rules**: Strict `$0` billing safety, zero hardcoded personal paths, zero npm dependencies, pure ASCII in `workflow/*.ps1`, Windows PowerShell 5.1 + PowerShell 7 compatibility.

## Phases (4 Stacked PRs)

| PR | Branch | Scope | Main Files |
|---|---|---|---|
| PR-1 | `feat/v2.6-phase1-transparency-status-footer` | Round 009 Gate-1 Plan, Maestro/Auditor transparency (`FAST-TRACK` stays fast; `FULL-2-GATE` `grilling` + 3–6 line `PLAN_AUDIT` summary + approval gate + `PHASE_AUDIT` card), deterministic `lib/status-footer.js` | `ai-collab/rounds/009/*`, `agents/maestro.md`, `commands/build.md`, `lib/status-footer.js`, `workflow/deploy.ps1`, `workflow/health-check.ps1`, Suite `48` |
| PR-2 | `feat/v2.6-phase2-receipt-snapshot-rollback` | Code-generated PR Verification Receipt + Safe File Snapshot Rollback (Windows-safe, no `git worktree`, preserves `node_modules/` & NTFS junctions) | `lib/verification-receipt.js`, `lib/workspace-snapshot.js`, `workflow/deploy.ps1`, `workflow/health-check.ps1`, Suite `49` |
| PR-3 | `feat/v2.6-phase3-privacy-mode-skill-tuning` | Fail-closed `OPENCODE_PRIVACY_MODE=true` + `trains_on_data` on every provider; `skill-router.js` max `1–4` skills, opt-in `caveman-mode`, `> 150`-line compressor threshold, `amElnagdy/guard-skills` On-Demand for `auditor` | `workflow/allowlist.json`, `lib/cooldown-fallback.js`, `plugins/factory-auto-router.js`, `workflow/common.ps1`, `lib/skill-router.js`, `lib/output-compressor.js`, `workflow/install-community-skills.ps1`, Suite `50` |
| PR-4 | `feat/v2.6-phase4-providers-docs-benchmark` | Optional `llm7` & `agnes` candidates (`-ProbeLive` required, `agnes` `trains_on_data: true`), docs & identity update, fresh benchmark, full 51-suite PS 5.1/7 gate | `workflow/allowlist.json`, `workflow/connect-free-providers.ps1`, `README.md`, `workflow/PROVIDERS-CATALOG.md`, `workflow/SKILLS-AND-PLUGINS-GUIDE.md`, Suite `51` |

## Explicitly Deferred to `v3.0` (Do NOT Build in `v2.6`)
1. Cross-platform Node.js CLI (`npx ... init | doctor | status | qa`) targeting **OpenCode + Claude Code** (CLI-first before MCP).
2. Standalone Arabic RTL `browser-qa.mjs` tool.
3. `v3.0` Capability Pack (On-Demand): `agent-reach`, `browser-use` / `playwright-skill`, `defuddle`/`firecrawl`, `context7`, `context-mode`.

## Verification Gates Per PR
- `node --check` on every new/changed JS/MJS file.
- PS 5.1 & PS 7 parser + pure ASCII scan on `workflow/*.ps1`.
- `.\workflow\health-check.ps1 -OfflineCatalogOnly` (`exit 0`, `PASS=12 WARN=1 FAIL=0`).
- Targeted suite(s) on PR-1..PR-3, FULL `51/51` `.\workflow\test-deploy.ps1` on PS 5.1 & PS 7 on PR-4.
