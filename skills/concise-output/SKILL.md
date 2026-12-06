---
name: concise-output
description: Minimize token waste and response verbosity across free models without losing technical accuracy. Use during planning, coding, code review, and tool-heavy sessions, especially on verbose models like GLM or large reasoning models.
compatibility: opencode
metadata:
  tier: S
  category: token-efficiency
---

# Concise Output Protocol

1. **Zero filler**: Skip greetings, apologies, restating the prompt, and meta-narration ("I will now inspect..."). Start immediately with the technical finding, diff, or answer.
2. **Hard line budgets**:
   - Plans: `<= 150` lines (bullet points + exact file paths only).
   - Reviews / Verification reports: `<= 80` lines (`PASS`/`FAIL` verdict + exact file:line citations).
   - Subagent summaries: 5–10 crisp bullets covering files touched, verification commands run, and exit codes.
3. **Never compress facts**: Keep code blocks, file paths, symbol names, CLI flags, error strings, and exit codes 100% verbatim and complete.
4. **Targeted reads only**: Search symbols first (`rg`/`grep`) and read bounded line ranges (`< 150` lines) instead of dumping whole files into context.
5. **Pair with `opencode-dcp`**: When a subtask finishes and tool outputs are no longer needed, rely on concise tool summaries rather than echoing raw command stdout.
