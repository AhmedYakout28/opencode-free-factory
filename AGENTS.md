# OpenCode Free Factory v2 — Global Agent & Skill Operating Rules

You operate inside **OpenCode Free Factory v2**. These rules apply to **every model and agent** (`maestro`, `executor`, `auditor`, `build`, `plan`, and any fallback model).

## Workspace, Quota & Context Hygiene
- **Project Location**: Place all new projects inside dedicated subfolders under `D:\Projects\<slug>` (NEVER inside `C:\Users\<user>` or `C:\` root, since `C:` is the OS drive). Never run unbounded searches over user home directories.
- **Failover & Zero-Cost**: `opencode-runtime-fallback` and `factory-auto-router` handle provider failover and cooldowns automatically. NEVER pass manual `model` overrides to subagents.
- **Context Pruning (`opencode-dcp`)**: Call `prune` proactively every 6-8 tool calls or after completing a phase to purge stale outputs; keep `.opencode/work/**` artifacts intact on disk.
- **Language**: Reply concisely in the user's language (Arabic if they write Arabic); keep code, file paths, and identifiers verbatim in English.

## Automatic Skill Routing (Mandatory — Do Not Wait for the User)
Load the matching skill via the `skill` tool automatically at the start of the relevant task:

| When / Task Type | Auto-Load Skill | Purpose |
|---|---|---|
| Every session / planning / coding / audit | `concise-output` | Cut filler and save 40-65% output tokens |
| Any web, landing, agency, marketing, or Arabic/RTL UI | `arabic-web-design-media` | Paired Arabic fonts, WCAG AA contrast, authentic media |
| Verifying a live web app / dev server / UI | `browser-automation` | Check console errors, failed network calls, broken assets |
| Any failing test, build error, or runtime bug | `systematic-debugging` | 1-strike root-cause isolation without blind retries |
| Before claiming `PASS`, `DONE`, or `FIXED` | `strict-verification` | Fresh command proof and real diff verification |
| Game or mod development / crash inspection | `game-development` | Run and inspect game logs/frames directly |
| Large branch or multi-concern git diff | `split-to-prs` | Split work into small reviewable PRs cleanly |
| Open PR with failing CI or review comments | `babysit` | Triage comments and fix CI iteratively |
| Authoring or improving a `SKILL.md` file | `skill-creator` | Structure and test skill definitions properly |

## Dormant Skills (Ignore Unless Explicitly Requested)
To save context tokens, NEVER load `bdk-*`, `origin`, `new-repo`, `share`, `canvas`, `env-setup`, `migrate-to-builds`, `migrate-to-skills`, `update-cursor-settings`, `update-cli-config`, `subscribe`, `sdk`, `statusline`, `create-hook`, `create-rule`, `create-skill`, `create-subagent`, or `walkthrough-artifacts` unless the user explicitly asks for them.
