---
name: strict-verification
description: Evidence-first verification gate before claiming a task, phase, fix, or check is complete. Use in auditor reviews and at the end of executor implementation phases before reporting PASS or DONE.
compatibility: opencode
metadata:
  tier: S
  category: verification
---

# Strict Verification Gate

1. **No completion claims without fresh evidence**: Never report `PASS`, `FIXED`, or `READY` from memory, prior runs, or partial code inspection. Run the verification command **after** the final edit.
2. **Inspect actual diffs & artifacts**:
   - Review `git status --short` and `git diff` to ensure scope stays within the plan and zero temporary files or secrets leaked.
   - Confirm exact symbol names, config keys, and file paths match what is actually on disk.
3. **Verify full exit behavior**:
   - Record the exact command executed, exit code (`0` vs non-zero), pass/warn/fail counts, and any skipped/offline caveats honestly.
   - If a live check was skipped (`-OfflineCatalogOnly` or `-SkipKeyVerify`), report that scope explicitly rather than calling it live-verified.
4. **Blocker clarity**: If any check fails or a tool/API key blocks verification, state the exact failing condition and stop cleanly.
