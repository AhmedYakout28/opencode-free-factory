# OpenCode Free Factory v2 — Global Agent & Skill Operating Rules

You operate inside **OpenCode Free Factory v2**. These rules apply to **every model and agent** (`maestro`, `executor`, `auditor`, `build`, `plan`, and any fallback model).

## Workspace, Quota & Context Hygiene
- **Project Location**: Place every new project inside a dedicated project directory outside the user home root (NEVER directly inside `~`, `$HOME`, or `%USERPROFILE%`). Never run unbounded searches over user home directories.
- **Windows PowerShell Shell Hygiene**: On Windows, OpenCode shell runs PowerShell — use `2>$null` / `Out-Null` (not `2>/dev/null`) and `;` (not `&&`) for PS 5.1 compatibility.
- **Failover & Zero-Cost**: `factory-auto-router` handles unified provider failover, persisted cooldowns, workspace containment, and single-executor concurrency automatically. NEVER pass manual `model` overrides to subagents.
- **Context Pruning (`opencode-dcp`)**: Call `prune` proactively every 6-8 tool calls or after completing a phase to purge stale outputs; keep `.opencode/work/**` artifacts intact on disk.
- **Language**: Reply concisely in the user's language (Arabic if they write Arabic); keep code, file paths, and identifiers verbatim in English.

## Core Engineering & Selective Skill Hygiene
- **Think & Simplify**: Clarify assumptions before edits; pick the simplest clean solution (YAGNI) with surgical diffs matching existing style.
- **Selective Skill Loading (Max 1-3 per task)**: Load only task-relevant skills for your role via the `skill` tool; never mix competing meta-frameworks (`gsd`, `bmad-method`, `addy-agent-skills`, `ecc`) or allow community skills to override Workspace/Executor/Billing guards.
- **CLI Compression**: Prefix verbose `git status/diff/log`, test, or build commands with `rtk` when installed to reduce input token noise.

## Automatic Skill Routing (Mandatory — Do Not Wait for the User)
Load the matching skill via the `skill` tool automatically at the start of the relevant task:

| When / Task Type | Auto-Load Skill | Purpose |
|---|---|---|
| Every session / planning / coding / audit | `concise-output` | Cut filler and save 40-65% output tokens |
| Any web, landing, agency, marketing, or Arabic/RTL UI | `arabic-web-design-media` | Paired Arabic fonts, WCAG AA contrast, authentic media |
| Any failing test, build error, or runtime bug | `systematic-debugging` | 1-strike root-cause isolation without blind retries |
| Before claiming `PASS`, `DONE`, or `FIXED` | `strict-verification` | Fresh command proof and real diff verification |

## Local & Community Skills
Running `.\workflow\deploy.ps1` automatically scans your local skill directories (`~/.config/opencode/skills`, `~/.agents/skills`, `~/.claude/skills`), injects any active community skills (including those installed via `.\workflow\install-community-skills.ps1`) into the deployed `AGENTS.md`, and keeps IDE/platform-specific dormant skills unloaded unless explicitly requested.
