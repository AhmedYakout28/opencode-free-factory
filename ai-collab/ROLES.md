# Roles — Orch + GitHub + ChatGPT Collaboration

| Role | Agent | Permissions | Responsibilities |
|---|---|---|---|
| **Planner (Orch)** | Antigravity Planning Model | Read repo & host environment, plan & decide | Inspect live machine catalog/configs, collaborate with Human on architecture, write `ai-collab/project/CONTEXT.md`, `ai-collab/rounds/NNN/plan.md`, and `ai-collab/rounds/NNN/decision.md`. |
| **Reviewer** | ChatGPT / Codex (on GitHub) | Read-only on PRs | Independently critique `rounds/NNN/plan.md` and code diffs on GitHub PRs before and after execution. |
| **Executor** | Antigravity Execution Model | Read/write repo, run PowerShell & CLI verification | Execute approved `rounds/NNN/plan.md` on branch `ai/round-NNN`, run real verification commands, paste actual outputs into `decision.md`, commit, and push (never push directly to `main`). |
| **Human** | Project Owner | Full authority | Approve goals and architecture constraints, settle disagreements between Planner and Reviewer, trigger/relay reviews. |
