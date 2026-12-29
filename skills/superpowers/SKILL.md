---
name: superpowers
description: Structured engineering workflow covering discovery, capped planning, Red-Green-Refactor TDD, root-cause debugging, and fresh verification while respecting Factory guards.
---

# Superpowers (Structured Engineering Workflow)

Integrates cleanly with OpenCode Free Factory's 3-role flow (`maestro` -> `executor` -> `auditor`). Never overrides workspace, executor, or `$0` billing guards.

## Workflow
1. **Brainstorm & Align**: Clarify open requirements and trade-offs (`grilling` / `00-spec.md`) before multi-file implementation.
2. **Plan Small**: Break work into crisp, verifiable phases with explicit `Acceptance Checks`.
3. **Red -> Green -> Refactor**: Write a failing behavioral test first when fixing bugs or adding logic, confirm failure, implement the minimal fix, and re-run.
4. **Root-Cause Debugging**: Isolate exact cause before editing — no blind retry loops.
5. **Fresh Verification**: Prove completion with real command output and `git diff` inspection. Use safe file snapshots (`lib/workspace-snapshot.js`) on Windows rather than `git worktree`.
