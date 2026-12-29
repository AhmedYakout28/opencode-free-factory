---
name: docs-guard
description: On-demand auditor gate verifying READMEs, guides, commands, flags, file paths, and examples against real source code.
---

# Docs Guard (Auditor On-Demand)

Use after editing documentation, command specs, catalogs, or release summaries.

## Audit Checklist
1. **Source Verification**: Confirm every referenced file path, CLI flag, script parameter, env var, model ID, and skill count exists verbatim in the codebase.
2. **Shell Accuracy**: In Windows PowerShell 5.1 snippets, verify `;` (not `&&`), valid paths, and runnable commands.
3. **No Unverified Claims**: Mark pending audits, skipped live probes, or unmeasured benchmarks honestly — never copy stale percentages or invent PASS results.
4. **Conciseness & Clarity**: Strip filler, dead links, and obsolete v1 instructions.

## Output Rule
Report every doc-vs-code drift with exact `doc:line` vs `source:line` and the minimal correction.
