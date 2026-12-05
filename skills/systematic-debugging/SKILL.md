---
name: systematic-debugging
description: Root-cause debugging discipline to fix bugs on the first attempt without blind retry loops that burn free model quotas. Use whenever tests fail, commands exit non-zero, builds break, or runtime behavior diverges from expectations.
compatibility: opencode
metadata:
  tier: S
  category: debugging
---

# Systematic Debugging (1-Strike Root Cause)

1. **Reproduce cleanly**: Run the smallest failing command once and capture the exact error message, exit code, and stack trace before proposing any edit.
2. **Isolate before editing**:
   - Inspect only the failing function and its direct inputs/environment variables (never rewrite unrelated modules).
   - On Windows PowerShell 5.1, explicitly check `$LASTEXITCODE`, BOM/encoding (`UTF8NoBom`), `$env:HOME` vs `$env:USERPROFILE`, and single-item array unwrapping in `ConvertTo-Json`.
3. **Form 1 falsifiable hypothesis**: State the exact root cause in one sentence and the smallest patch that fixes it.
4. **1-Strike escalation rule**: Apply the fix once and re-run the exact reproduction command. If it still fails, **stop guessing** — summarize observed stdout/stderr and escalate back to `maestro` or switch strategy instead of looping blind edits.
5. **Lock the win**: Keep any regression check or boundary assertion lightweight and repeatable.
