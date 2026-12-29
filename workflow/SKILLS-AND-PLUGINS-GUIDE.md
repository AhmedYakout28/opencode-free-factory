# Complete Skills & Plugins Guide (Quality x Token Efficiency x Performance)

> **Golden Rule**: OpenCode loads only YAML frontmatter (`name` + `description`, ~50 tokens per skill) at startup and injects the full `SKILL.md` only when relevant. Keeping global skills **small, sharp, and lean** gives you frontier engineering discipline while saving **40-65% of free quota tokens**.

---

## 1. Active Plugins Inside OpenCode (`plugins/` + `opencode.json`)

| Plugin | Source / Location | Purpose | Config Notes |
|---|---|---|---|
| **`factory-auto-router`** *(auto-discovered local plugin)* | Local [`plugins/factory-auto-router.js`](../plugins/factory-auto-router.js) + `lib/*.js` | Single active router & unified round-robin failover engine (`opencode-fallback.jsonc`), `opencode/auto` Smart Role & Effort picker, adaptive executor effort (`#medium` default -> `#high` on fix/security/complex via `OPENCODE_EXECUTOR_EFFORT=medium\|high\|auto`), persisted `retryAfterMs` cooldowns, subagent pre-emption, Workspace Guard, and Executor Guard | Auto-loaded from `~/.config/opencode/plugins/` with zero `opencode.json` schema noise *(replaces legacy `opencode-runtime-fallback`, removed in v2.3)* |
| **`opencode-dcp`** *(Dynamic Context Pruning)* | `arafays/opencode-dcp` (`2.0.6` in [`opencode.json`](../opencode.json)) | Prunes stale tool outputs & bloated turns dynamically so sessions don't choke free context windows | `allowSubAgents: true`, `maxContextLimit: "65%"`, protects `.opencode/work/**` |

> **Important Note on Plugin Allowlist & Dual-Router Prevention**: `workflow/health-check.ps1` enforces an explicit npm plugin allowlist in `opencode.json` (`opencode-dcp` only) alongside local `plugins/factory-auto-router.js`, and **fails closed** if `opencode-runtime-fallback` is configured (to prevent dual fallback ownership). Never install, configure, or allowlist `opencode-runtime-fallback`. If you intentionally install another non-routing npm plugin, add its package name to `$allowedPlugins` in [`health-check.ps1`](./health-check.ps1) — or better yet for skills, install only the curated skills you need into `~/.config/opencode/skills/` with zero plugin bloat!
>
> **Workspace Guard Boundary**: The built-in Workspace Guard in `factory-auto-router` + `lib/workspace-guard.js` provides application-layer defense-in-depth inside OpenCode file, search, and shell tool hooks; it is **not** an OS/kernel/container sandbox while host shell execution remains OS-unrestricted. See [workflow/README.md](./README.md#workspace-guard-boundary-application-layer-defense-in-depth) for details.

---

## 2. Tier-S Bundled Native OpenCode Skills (Deployed Automatically to `~/.config/opencode/skills/`)

These **5** ultra-lean skills (`< 35` lines each) live in this repo under `skills/` and deploy automatically via `.\workflow\deploy.ps1 -ReloadService`:

| Skill Name | File | Trigger Condition | Measured Benefit on Free Models |
|---|---|---|---|
| **`concise-output`** | [SKILL.md](../skills/concise-output/SKILL.md) | Every planning, coding, and review turn | Removes conversational filler & wordiness (critical on GLM/large thinkers) -> saves **40-65% output tokens** |
| **`caveman-mode`** | [SKILL.md](../skills/caveman-mode/SKILL.md) | Internal `phase-N-report.md`, `phase-N-audit.md`, subagent summaries & handoffs | Telegraphic reports keeping code/paths/errors 100% verbatim -> **77.2%** smaller vs verbose report in [`workflow/compression-benchmark.mjs`](../workflow/compression-benchmark.mjs) |
| **`systematic-debugging`** | [SKILL.md](../skills/systematic-debugging/SKILL.md) | Any failing test, non-zero exit code, build break, or runtime mismatch | Forces 1 reproduce + 1 root-cause hypothesis + 1-strike escalation -> eliminates 4-turn trial-and-error loops |
| **`strict-verification`** | [SKILL.md](../skills/strict-verification/SKILL.md) | End of every `executor` phase and every `auditor` verdict | Blocks fake "looks good" / stale test claims -> catches regressions before commits |
| **`arabic-web-design-media`** | [SKILL.md](../skills/arabic-web-design-media/SKILL.md) | Any Arabic/bilingual web, landing, marketing, or frontend UI task | Enforces paired Arabic typography, WCAG AA contrast, anti-AI-slop restraint, and authentic SVGs/royalty-free visuals instead of generic `placeholder.svg` boxes |

---

## 3. Dynamic Skill Auto-Discovery (`deploy.ps1`)

Because every user has different community and IDE skills on their machine, `AGENTS.md` in the repository stays 100% portable with only the 4 bundled Tier-S skills above. When you run `.\workflow\deploy.ps1`:

1. It scans three local skill roots in priority order:
   - `~/.config/opencode/skills/` (`opencode`)
   - `~/.agents/skills/` (`agents`)
   - `~/.claude/skills/` (`claude`)
2. It validates each skill's YAML frontmatter (`name` + `description`), deduplicates across roots, and skips the 4 bundled Tier-S skills already listed statically.
3. It automatically filters out dormant IDE/platform skills (e.g., `bdk-*`, `cursor-*`, `origin`, `new-repo`, `share`, `canvas`, `env-setup`, `migrate-*`, `update-*-settings`, `create-*`, `walkthrough-artifacts`) so they never bloat your routing table.
4. It injects a deterministic `<!-- AUTO-DISCOVERED LOCAL SKILLS -->` routing table **into the live deployed `~/.config/opencode/AGENTS.md` only** — never modifying the git repository's `AGENTS.md`.

---

## 4. Curated Community Skills Pack (`.\workflow\install-community-skills.ps1`)

> **`v2.6` Skill Tuning**: `lib/skill-router.js` allows **`1–4` skills max** per task, keeps **`caveman-mode` opt-in** (`OPENCODE_CAVEMAN_MODE=true` or explicit mention in prompt), keeps the default base lean (`concise-output`, `grilling`, `systematic-debugging`, `strict-verification`), and routes `amElnagdy/guard-skills` (`clean-code-guard`, `test-guard`, `docs-guard`) strictly **On-Demand for `auditor`**.

Install all **26** verified, high-signal community skills across **6 categorized packs** (`CoreQuality`, `PlanningArch`, `DesignUI`, `ReactWeb`, `QADocs`, `Capability`) using git sparse-checkout:

```powershell
# Preview catalog or dry-run a specific pack
.\workflow\install-community-skills.ps1 -List
.\workflow\install-community-skills.ps1 -Pack CoreQuality -WhatIf

# Install all 18 curated skills (or a pack) into ~/.config/opencode/skills/, then deploy
.\workflow\install-community-skills.ps1 -Pack All
.\workflow\deploy.ps1 -ReloadService

# Or selectively install + bridge curated host skills (~/.gemini/config/skills)
.\workflow\install-community-skills.ps1 -Pack CoreQuality,DesignUI
.\workflow\deploy.ps1 -IncludeGeminiSkills -ReloadService
```

| Folder Id | Frontmatter `name` | GitHub Repo | Subpath | What It Adds & Nuances |
|---|---|---|---|---|
| **`ui-ux-pro-max`** | `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` | `.claude/skills/ui-ux-pro-max` | Design intelligence: 80 styles, 194 palettes, 74 font pairings, 141 UX rules |
| **`impeccable`** | `impeccable` | `pbakaus/impeccable` | `.opencode/skills/impeccable` | Native OpenCode design vocabulary, critique, polish & anti-slop craft (sparse checkout grabs only 2.2 MB out of ~965 MB repo) |
| **`frontend-design`** | `frontend-design` | `anthropics/skills` | `skills/frontend-design` | Intentional aesthetic direction and typography beyond templated defaults |
| **`taste-skill`** | `design-taste-frontend` | `Leonxlnx/taste-skill` | `skills/taste-skill` | Anti-slop art direction & layout taste; frontmatter name is `design-taste-frontend` and its Claude `Stop` hook is safely ignored by OpenCode |
| **`web-design-guidelines`** | `web-design-guidelines` | `vercel-labs/agent-skills` | `skills/web-design-guidelines` | Vercel Web Interface Guidelines UI & accessibility audit |
| **`react-best-practices`** | `vercel-react-best-practices` | `vercel-labs/agent-skills` | `skills/react-best-practices` | 70 React and Next.js performance optimization rules |
| **`composition-patterns`** | `vercel-composition-patterns` | `vercel-labs/agent-skills` | `skills/composition-patterns` | Scalable React component composition & React 19 patterns |
| **`test-driven-development`** | `test-driven-development` | `obra/superpowers` | `skills/test-driven-development` | Red-Green-Refactor TDD discipline before implementation |
| **`brainstorming`** | `brainstorming` | `obra/superpowers` | `skills/brainstorming` | Structured requirement discovery & design alignment before coding |
| **`caveman`** | `caveman` | `JuliusBrussee/caveman` | `skills/caveman` | Ultra-terse output mode saving ~65% output tokens while preserving technical facts |
| **`karpathy-skills`** | `karpathy-guidelines` | `forrestchang/andrej-karpathy-skills` | `skills/karpathy-guidelines` | Simplicity first, surgical minimal diffs, goal-driven verification (`CoreQuality`) |
| **`ponytail`** | `ponytail` | `DietrichGebert/ponytail` | `skills/ponytail` | YAGNI discipline: smallest complete change, zero bloat (`CoreQuality`) |
| **`grilling`** | `grilling` | `mattpocock/skills` | `skills/productivity/grilling` | Design-tree interview to resolve requirements & trade-offs (`PlanningArch`) |
| **`archify`** | `archify` | `tt-a1i/archify` | `archify` | Codebase architecture diagnosis & visual walkthroughs (`PlanningArch`) |
| **`graphify`** | `graphify` | `Graphify-Labs/graphify` (`v8`) | `skills/graphify` | AST knowledge graph mapping before broad raw file scans (`PlanningArch`) |
| **`diagram-design`** | `diagram-design` | `cathrynlavery/diagram-design` | `skills/diagram-design` | Editorial HTML + SVG architecture & flow diagrams (`DesignUI`) |
| **`design-hillclimb`** | `design-hillclimb` | `amElnagdy/design-hillclimb` | `skills/design-hillclimb` | Iterative UI screenshot council hill-climbing; reverts losing edits (`DesignUI`; use free judges) |
| **`playwright-skill`** | `playwright-skill` | `lackeyjb/playwright-skill` | `skills/playwright-skill` | Browser E2E automation beyond smoke checks (`QADocs`, `Capability`) |
| **`humanizer`** | `humanizer` | `blader/humanizer` | `skills/humanizer` | Removes AI writing cliches & filler from docs and copy (`QADocs`) |
| **`agent-reach`** | `agent-reach` | `Panniantong/Agent-Reach` | `agent_reach/skill` | On-Demand `$0` web, X/Twitter, Reddit, YouTube, GitHub & RSS search CLI (`Capability`) |
| **`defuddle`** | `defuddle` | `kepano/obsidian-skills` | `skills/defuddle` | On-Demand clean HTML-to-Markdown extraction via Defuddle CLI (`Capability`) |
| **`context7-mcp`** | `context7-mcp` | `upstash/context7` | `skills/context7-mcp` | On-Demand live library & framework documentation lookup via Context7 (`Capability`) |
| **`context-mode`** | `context-mode` | `mksglu/context-mode` | `skills/context-mode` | On-Demand sandbox execution & indexed search for bulky logs/JSON (`Capability`) |

### On-Demand Capability Pack & Standalone Arabic RTL QA (`v2.8`)
- Preview or install the **On-Demand Capability Pack** (zero-duplicate NTFS Junction reuse from existing local roots):
  ```powershell
  .\workflow\install-community-skills.ps1 -Pack Capability -List
  .\workflow\install-community-skills.ps1 -Pack Capability
  ```
- Capability skills trigger strictly via keyword boosts in `lib/skill-router.js` (never loaded on plain coding prompts, preserving the `1–4` skill cap).
- Run standalone Arabic RTL browser QA directly:
  ```powershell
  node .\workflow\browser-qa.mjs --dir dist --arabic-rtl --json
  node .\workflow\browser-qa.mjs --help
  # Or via package.json bin entrypoints after npm link:
  arabic-rtl-qa --dir dist --arabic-rtl
  ```

### Additional Ecosystem Tools (Optional)
- **`rtk-ai/rtk`** (`https://github.com/rtk-ai/rtk`): Rust CLI proxy that filters verbose `git`, `pytest`, `npm`, and `cargo` stdout (**60-90% fewer input tokens**). Discovered optionally by [`lib/output-compressor.js`](../lib/output-compressor.js) via `OPENCODE_RTK_BIN` or `PATH` (rewrite opt-in via `OPENCODE_RTK_REWRITE=true`); automatic JS fallback otherwise.
- **`anthropic-hillclimb`** *(optional host-bridged skill, NOT auto-installed by `install-community-skills.ps1`)* — backed by official `anthropics/skills` (`skills/claude-api/shared/evals/`: `build-eval.md`, `eval-hillclimb.md`, `cost-hillclimb.md`, `eval-audit.md`) and mirrored with companion files via `.\workflow\deploy.ps1 -IncludeGeminiSkills` when present under `~/.gemini/config/skills/anthropic-hillclimb`. Eval-driven optimization loop with train/test split, paired-difference CI noise floor, staircase model x effort search, and automatic rollback on regression. Compare with `design-hillclimb` (reproducibly installable via `install-community-skills.ps1 -Pack DesignUI`, including `scripts/council.mjs`, `references/`, `assets/`): use `design-hillclimb` for visual screens and `anthropic-hillclimb` for code/prompts/agents/cost/benchmarks.
- **`foxswat/opencode-qwen-auth`** (`v0.3.4`): **v1 SDK Compatibility Warning** — targets OpenCode v1 (`@opencode-ai/plugin ^1.0.150` and legacy `"plugin"` key); do **not** add to OpenCode v2 `"plugins"` until a V2 release ships.

---

## 5. Role x Skill Usage Matrix (How Our 3-Role Workflow Uses Them)

| Workflow Role | Primary Model Profile | Always-On Habits | Triggered On-Demand Skills |
|---|---|---|---|
| **1. `maestro`** *(Orch + Planner)* | Deep reasoning (`DeepSeek-V4.1`, `Kimi-K3.1-Pro`, `Nemotron-3-Ultra`) | Hard `<= 150`-line plan cap, Step-0 `FAST-TRACK` vs `FULL-2-GATE` triage | `concise-output`, `brainstorming`, `grilling`, `archify`, `graphify`, `arabic-web-design-media`, `ui-ux-pro-max` |
| **2. `executor`** *(Coder)* | Top coding + tool calling (`Flint-40B #medium` default + adaptive `#high`, `MiniMax-M3.1`, `Qwen3-Coder`) | Bounded file reads (`< 150` lines), 1 phase at a time, Contract-First `Acceptance Checks` + `workflow/browser-qa.mjs` for web UI, single fix attempt | `karpathy-guidelines`, `ponytail`, `systematic-debugging`, `concise-output`, `test-driven-development`, `frontend-design`, `ui-ux-pro-max`, `impeccable`, `diagram-design`, `playwright-skill` |
| **3. `auditor`** *(Critic + Verifier)* | Cross-family analytical reviewer (`Iceman`, `Mistral-Large-4`, `Nemotron-Ultra`) | Independent re-execution of `Acceptance Checks` (including `browser-qa.mjs`), `git diff` audit, rejects fake/literal-only assertions (`<= 100`-line verdict) | `strict-verification`, `concise-output`, `clean-code-guard`, `test-guard`, `docs-guard`, `ponytail`, `web-design-guidelines` |

---

## 6. 5 Golden Rules for Maximum Quality & Lowest Token Drain

1. **Always run `/compact` or `/resume` (via `commands/resume.md`)** between large milestones instead of stretching one 150K-token thread.
2. **Never dump whole files or un-truncated logs**: Let `executor` use targeted searches (`rg -n`) + bounded line ranges, and keep `opencode-dcp` (`maxContextLimit: "65%"`) enabled.
3. **Keep active skills focused**: Install only curated skills into `~/.config/opencode/skills/` and let `deploy.ps1` auto-filter dormant IDE skills.
4. **Pair verbose models (`GLM-5.3`, `Nemotron-Ultra`) with `concise-output` / `caveman`**: Keeps architectural intelligence high without burning twice the daily quota on prose.
5. **Run `.\workflow\connect-free-providers.ps1 -AuditSkills`** anytime you install new plugins or skills to verify everything is recognized and clean.
