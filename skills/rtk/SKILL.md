---
name: rtk
description: Token-efficient CLI output compression via optional rtk binary (PATH or OPENCODE_RTK_BIN) with strict read-only opt-in and automatic fallback to lib/output-compressor.js.
---

# RTK (CLI Output Compression)

Cuts verbose `git`, `test`, `build`, and directory-listing output by 60–90% while preserving 100% of diagnostic lines.

## Rules
1. **Portable Discovery Only**: Resolve `rtk` exclusively through `OPENCODE_RTK_BIN` or `PATH` (never hardcode machine paths).
2. **Read-Only Opt-In**: Rewrite only demonstrably safe read-only commands; reject compound, mutating, or ambiguous invocations.
3. **Strict Diagnostic Preservation**: Never strip errors, `FAIL`, stack traces, warnings, assertions, `file:line`, exit codes, or git diff hunks/whitespace.
4. **No Blind Retries**: Fall back to the original command + internal JS compressor (`lib/output-compressor.js`) only on confirmed structured launch failure.
5. **Kill Switch**: Honor `OPENCODE_OUTPUT_COMPRESSION=off` to bypass both RTK and JS compression.
