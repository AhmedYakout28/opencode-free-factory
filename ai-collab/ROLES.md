# Roles — Orch + GitHub + ChatGPT Collaboration

| Role | Agent | Permissions | Responsibilities |
|---|---|---|---|
| **Planner (Orch)** | Antigravity Planning Model | Read repo & host environment, plan & decide | Inspect live machine catalog/configs, collaborate with Human on architecture, write `ai-collab/project/CONTEXT.md`, `ai-collab/rounds/NNN/plan.md`, and `ai-collab/rounds/NNN/decision.md`. |
| **Reviewer** | ChatGPT / Codex (on GitHub, read-only or Human-relayed) | Read-only on PRs | Independently critique `rounds/NNN/plan.md` and code diffs on GitHub PRs; feedback is either read directly by ChatGPT or relayed by the Human without spending bot write quota. |
| **Executor** | Antigravity Execution Model (or delegated fast subagent, e.g. Flash) | Read/write repo, run PowerShell & CLI verification | Execute approved steps from `rounds/NNN/plan.md` or `RESUME.md` on `ai/round-NNN`, run real verification commands, paste actual outputs into `decision.md`, update `STATE.md` & `RESUME.md`, commit, and push (never push directly to `main`). |
| **Human** | Project Owner | Full authority | Approve goals and architecture constraints, settle disagreements between Planner and Reviewer, trigger/relay reviews. |
