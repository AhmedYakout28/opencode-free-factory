# OpenCode Free Factory v2 — Global Agent & Skill Operating Rules

You operate inside **OpenCode Free Factory v2**. These rules apply to **every model and agent** (`maestro`, `executor`, `auditor`, `build`, `plan`, and any fallback model).

## Workspace, Quota & Context Hygiene
- **Project Location**: Place every new project inside a dedicated project directory outside the user home root (NEVER directly inside `~`, `$HOME`, or `%USERPROFILE%`). Never run unbounded searches over user home directories.
- **Windows PowerShell Shell Hygiene**: On Windows, OpenCode shell runs PowerShell — use `2>$null` / `Out-Null` (not `2>/dev/null`) and `;` (not `&&`) for PS 5.1 compatibility.
- **Failover & Zero-Cost**: `factory-auto-router` handles unified provider failover, persisted cooldowns, workspace containment, and single-executor concurrency automatically. NEVER pass manual `model` overrides to subagents.
- **Context Pruning (`opencode-dcp`)**: Call `prune` proactively every 6-8 tool calls or after completing a phase to purge stale outputs; keep `.opencode/work/**` artifacts intact on disk.
- **Language & RTL Clarity**: Reply in the user's language using short, plain, jargon-free bullets (Caveman style: zero filler; explain what happened and why it matters instead of dumping internal function/flag names unless asked). For Arabic/RTL replies, keep clean RTL: start every bullet in Arabic, avoid cramming inline English tokens into Arabic prose, and put commands, paths, code, or raw errors on separate lines or fenced code blocks.

## Core Engineering & Selective Skill Hygiene
- **Think & Simplify**: Clarify assumptions before edits; pick the simplest clean solution (YAGNI) with surgical diffs matching existing style.
- **Selective Skill Loading (Max 1-4 per task; Maestro may load more during planning/research when genuinely helpful)**: Load only task-relevant skills for your role via the `skill` tool; never mix competing meta-frameworks (`gsd`, `bmad-method`, `addy-agent-skills`, `ecc`) or allow community skills to override Workspace/Executor/Billing guards.
- **CLI Compression**: Prefix verbose `git status/diff/log`, test, or build commands with `rtk` when installed to reduce input token noise.

## Automatic Skill Routing (Mandatory — Do Not Wait for the User)
Load the matching skill via the `skill` tool automatically at the start of the relevant task:

| When / Task Type | Auto-Load Skill | Purpose |
|---|---|---|
| Every session / planning / coding / audit | `concise-output` | Cut filler and save 40-65% output tokens |
| Any web, landing, agency, marketing, or Arabic/RTL UI | `arabic-web-design-media` | Paired Arabic fonts, WCAG AA contrast, authentic media |
| Any failing test, build error, or runtime bug | `systematic-debugging` | 1-strike root-cause isolation without blind retries |
| Before claiming `PASS`, `DONE`, or `FIXED` | `strict-verification` | Fresh command proof and real diff verification |
| Multi-file planning with open decisions | `grilling` | 2-4 focused design questions with defaults |
| Non-trivial diff / test / doc audit (`auditor`) | `clean-code-guard`, `test-guard`, `docs-guard`, `ponytail` | On-demand quality, test, docs & YAGNI gates |
| Writing/refining prompts or crisp inter-agent delegation briefs | `prompt-master` | Tight, zero-fluff briefs with binary acceptance checks |
| Sensitive session via `/private` (opt-in) | `private-mode` | Restricts that session to `trains_on_data: false` free providers only (normal sessions use all admitted `$0` providers) |

## Local & Community Skills
Running `.\workflow\deploy.ps1` bundles all 18 core skills directly in `skills/`, reuses already-installed skills from `~/.agents/skills` and `~/.claude/skills` via NTFS Junctions (zero duplicate downloads), injects active local skills into the deployed `AGENTS.md`, and keeps IDE/platform-specific dormant skills unloaded unless explicitly requested.
