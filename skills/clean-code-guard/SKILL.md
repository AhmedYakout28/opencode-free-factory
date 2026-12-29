---
name: clean-code-guard
description: On-demand auditor quality gate reviewing production diffs for Clean Code, SOLID, DRY, KISS, YAGNI, and AI-generated failure modes.
---

# Clean Code Guard (Auditor On-Demand)

Use during `PHASE_AUDIT` or code review on non-trivial production diffs (not pure docs or test-only files).

## Audit Checklist
1. **Correctness & Edge Cases**: Check null/empty/malformed inputs, error propagation (no silent catch blocks), boundary conditions, and async/cleanup safety.
2. **Surgical Scope (YAGNI)**: Flag speculative abstractions, unused helpers, dead branches, or edits outside the task scope.
3. **Single Responsibility & Readability**: Flag deeply nested logic, giant functions mixing I/O + policy + formatting, and unclear names.
4. **DRY Without Over-Abstraction**: Flag duplicated business rules that can drift (e.g. admission checks, validation parity across JS/PS).
5. **Security & Billing Hygiene**: Flag raw secret logging, hardcoded personal paths, unvalidated shell/path inputs, or fail-open defaults.

## Output Rule
Report only real, file:line-grounded findings sorted by severity (`P0` / `P1` / `P2`) with minimal fix guidance. No praise or filler.
