---
name: test-guard
description: On-demand auditor gate checking test diffs for behavioral proof, non-tautological assertions, isolation, and negative controls.
---

# Test Guard (Auditor On-Demand)

Use when auditing new or modified tests, regression suites, or verification claims.

## Audit Checklist
1. **Behavioral Over Static**: Reject source-text regex checks when real runtime behavior can be invoked.
2. **Fail-Against-Bug**: Verify each regression includes both positive and negative controls that would FAIL if the fix were reverted.
3. **No Silent Skips or Tautologies**: Reject `if (wrapper) { assert... }`, swallowed errors, or assertions comparing a mocked value to itself.
4. **Hermetic Fixtures**: Tests must use disposable temp dirs, clean up in `finally` blocks, preserve user env/configs, and never hit paid/live APIs unexpectedly.
5. **Cross-Platform Parity**: On Windows repos, confirm PS 5.1 & PS 7 compatibility and pure ASCII in `workflow/*.ps1`.

## Output Rule
List weak or missing assertions with `file:line`, why a bug could slip past them, and the exact behavioral check needed.
