# Complete Skills & Plugins Guide (Quality x Token Efficiency x Performance)

> **Golden Rule**: OpenCode loads only YAML frontmatter (`name` + `description`, ~50 tokens per skill) at startup and injects the full `SKILL.md` only when relevant. Keeping global skills **small, sharp, and lean** gives you frontier engineering discipline while saving **40–65% of free quota tokens**.

---

## 1. Active Plugins Inside OpenCode (`opencode.json`)

| Plugin Package | Installed Version / Source | Purpose | Config Notes |
|---|---|---|---|
| **`opencode-runtime-fallback`** | `youngbinkim0/opencode-fallback` (`0.3.1`) | Automatic rate-limit (`429`) and HTTP (`401/402/408/500/502/503/504/529`) failover across `opencode-fallback.jsonc` | `max_fallback_attempts: 10+`, `cooldown_seconds: 180`, provider round-robin |
| **`opencode-dcp`** *(Dynamic Context Pruning)* | `arafays/opencode-dcp` (`2.0.6`) | Prunes stale tool outputs & bloated turns dynamically so sessions don't choke free context windows | `allowSubAgents: true`, `maxContextLimit: "65%"`, protects `.opencode/work/**` |
| **`factory-auto-router`** *(auto-discovered)* | Local [`plugins/factory-auto-router.js`](../plugins/factory-auto-router.js) | Exposes `opencode/auto` Smart Role & Effort picker, persists server `retryAfterMs` cooldowns, and pre-empts subagents off rate-limited providers | Auto-loaded from `~/.config/opencode/plugins/` with zero `opencode.json` schema noise |

> **Important Note on Adding Extra OpenCode Plugins**: `workflow/health-check.ps1` enforces an explicit plugin allowlist (`opencode-runtime-fallback`, `opencode-dcp`) to prevent broken/conflicting routers. If you intentionally install an extra OpenCode plugin (such as `foxswat/opencode-qwen-auth` or `obra/superpowers`), add its package name to `$allowedPlugins` in [`health-check.ps1`](./health-check.ps1) — or better yet for skills, **copy just the 2–3 skills you need** into `~/.config/opencode/skills/` with zero plugin bloat!

---

## 2. Tier-S Bundled Native OpenCode Skills (Deployed Automatically to `~/.config/opencode/skills/`)

These 4 ultra-lean skills (`< 35` lines each) live in this repo under `skills/` and deploy automatically via `.\workflow\deploy.ps1 -ReloadService`:

| Skill Name | File | Trigger Condition | Measured Benefit on Free Models |
|---|---|---|---|
| **`concise-output`** | [SKILL.md](../skills/concise-output/SKILL.md) | Every planning, coding, and review turn | Removes conversational filler & wordiness (critical on GLM/large thinkers) -> saves **40–65% output tokens** |
| **`systematic-debugging`** | [SKILL.md](../skills/systematic-debugging/SKILL.md) | Any failing test, non-zero exit code, build break, or runtime mismatch | Forces 1 reproduce + 1 root-cause hypothesis + 1-strike escalation -> eliminates 4-turn trial-and-error loops |
| **`strict-verification`** | [SKILL.md](../skills/strict-verification/SKILL.md) | End of every `executor` phase and every `auditor` verdict | Blocks fake "looks good" / stale test claims -> catches regressions before commits |
| **`arabic-web-design-media`** | [SKILL.md](../skills/arabic-web-design-media/SKILL.md) | Any Arabic/bilingual web, landing, marketing, or frontend UI task | Enforces paired Arabic typography, WCAG AA contrast, anti-AI-slop restraint, and authentic SVGs/royalty-free visuals instead of generic `placeholder.svg` boxes |

---

## 3. Audit of Existing Skills Already on Your Machine

OpenCode scans `~/.config/opencode/skills/`, `~/.agents/skills/` (**33** skills present), and `~/.claude/skills/` (**3** skills present). Use them **selectively** instead of activating everything:

### A. Tier-A Host Skills Worth Using in OpenCode (General Software Work)
| Skill | Host Path | When to Use | Token Cost |
|---|---|---|---|
| **`split-to-prs`** | `~/.agents/skills/split-to-prs` | When a branch grows too large and needs clean small PRs | Low |
| **`babysit`** | `~/.agents/skills/babysit` | Keeping an open PR clean across CI & review comments | Low–Medium |
| **`walkthrough-artifacts`** | `~/.agents/skills/walkthrough-artifacts` | Capturing final demo proof when finishing UI/app changes | Low |
| **`browser-automation`** | `~/.claude/skills/browser-automation` | Inspecting live web UI console/network failures headless | Medium |
| **`create-skill` / `skill-creator`** | `~/.agents/skills/skill-creator` | Authoring or tightening custom `SKILL.md` skills | Low |
| **`create-rule`** | `~/.agents/skills/create-rule` | Adding concise persistent project conventions | Low |

### B. Tier-C Host Skills to Keep Dormant Unless Needed (Domain-Specific)
These skills are valid for Antigravity/BDK/Cloud workflows, **not** needed for everyday free coding sessions (do not reference them manually unless working on those tools):
- `bdk-*` (12 skills: `bdk-create-agent`, `bdk-debug`, `bdk-deploy`, `bdk-evals`, `bdk-framework-map`, `bdk-github`, `bdk-hillclimb`, `bdk-mcp-auth`, `bdk-migrate-v2`, `bdk-otel`, `bdk-setup-slack`), plus `origin`, `env-setup`, `migrate-to-builds`, `update-cursor-settings`, `update-cli-config`, `canvas`.

---

## 4. Best Verified GitHub Plugins & Skill Repos to Install (Checked HTTP 200 on `2026-12-05`)

| Repo | Verified URL | What It Adds | Token / Quality Impact | How to Install Safely Without Bloat |
|---|---|---|---|---|
| **`JuliusBrussee/caveman`** | https://github.com/JuliusBrussee/caveman | Compressed technical phrasing while keeping code & errors intact | **~65% fewer output tokens** | Copy its core `SKILL.md` into `~/.config/opencode/skills/caveman/SKILL.md` (use alongside `concise-output` or switch selectively) |
| **`rtk-ai/rtk`** | https://github.com/rtk-ai/rtk | Rust CLI proxy that filters verbose `git`, `pytest`, `npm`, `cargo` stdout before the LLM reads it | **60–90% fewer input tokens** from terminal tools | Install CLI binary via GitHub Releases / Cargo and run noisy commands via `rtk <cmd>` |
| **`obra/superpowers`** | https://github.com/obra/superpowers | Battle-tested TDD (Red-Green-Refactor), Brainstorming, Writing Plans, Code Review | Huge jump in first-pass code accuracy | **Recommended**: Clone and copy only `test-driven-development`, `brainstorming`, and `requesting-code-review` into `~/.config/opencode/skills/` rather than loading all skills |
| **`foxswat/opencode-qwen-auth`** | https://github.com/foxswat/opencode-qwen-auth | OAuth bridge to Qwen account (~2,000 free requests/day) | Huge extra quota pool | **v1 SDK Compatibility Warning (`v0.3.4`)**: Targets OpenCode v1 (`@opencode-ai/plugin ^1.0.150` & legacy `"plugin"` key) — do **not** add to OpenCode v2.4.5 `"plugins"` until a V2 release ships |
| **`anthropics/skills`** | https://github.com/anthropics/skills | Official reference skills (documents, PDF/DOCX/XLSX, frontend design) | High output quality on specialized formats | Copy only the specific skill folder you need when working on docs/frontend |
| **`vercel-labs/agent-skills`** | https://github.com/vercel-labs/agent-skills | Production React / Next.js performance & best-practice rules | Eliminates common frontend anti-patterns | Copy only for TypeScript/React repos |

---

## 5. Role x Skill Usage Matrix (How Our 3-Role Workflow Uses Them)

| Workflow Role | Primary Model Profile | Always-On Habits | Triggered On-Demand Skills |
|---|---|---|---|
| **1. `maestro`** *(Orch + Planner)* | Deep reasoning (`DeepSeek-V4.1`, `Kimi-K3.1-Pro`, `Nemotron-3-Ultra`) | Hard `<= 150`-line plan cap, Step-0 `FAST-TRACK` vs `FULL-2-GATE` triage | `concise-output`, `brainstorming` *(optional)* |
| **2. `executor`** *(Coder)* | Top coding + tool calling (`Flint-40B`, `MiniMax-M3.1`, `Qwen3-Coder`) | Bounded file reads (`< 150` lines), 1 phase at a time, single fix attempt | `systematic-debugging`, `concise-output`, `strict-verification` |
| **3. `auditor`** *(Critic + Verifier)* | Cross-family analytical reviewer (`Iceman`, `Mistral-Large-4`, `Nemotron-Ultra`) | Independent `git diff` + live test exit-code inspection (`<= 80`-line verdict) | `strict-verification`, `concise-output` |

---

## 6. 5 Golden Rules for Maximum Quality & Lowest Token Drain

1. **Always run `/compact` or `/resume` (via `commands/resume.md`)** between large milestones instead of stretching one 150K-token thread.
2. **Never dump whole files or un-truncated logs**: Let `executor` use targeted searches (`rg -n`) + bounded line ranges, and keep `opencode-dcp` (`maxContextLimit: "65%"`) enabled.
3. **Never add 30 skills globally**: Copy only the 3–6 skills you actually invoke into `~/.config/opencode/skills/`.
4. **Pair verbose models (`GLM-5.3`, `Nemotron-Ultra`) with `concise-output`**: Keeps architectural intelligence high without burning twice the daily quota on prose.
5. **Run `.\workflow\connect-free-providers.ps1 -AuditSkills`** anytime you install new plugins or skills to verify everything is recognized and clean.
