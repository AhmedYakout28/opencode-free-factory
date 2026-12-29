---
name: design-hillclimb
description: Iterative UI screenshot hill-climbing with blind independent multi-model council scoring; keeps improvements and reverts regressions using free judges by default.
---

# Design Hillclimb (Blind UI Council)

Use only when the user requests iterative visual hill-climbing or a multi-model UI critique (skip for routine single-property CSS fixes).

## Rules
1. **You Build & Verify; Independent Judges Score**: Never grade your own screenshot, invent a missing reviewer vote, or silently substitute models.
2. **Blind Review**: Share the design brief and rendered screenshot(s) only — strip reasoning, prior votes, and which capture is newer.
3. **Zero-Cost Default**: Use free image-capable judges unless the user explicitly approves paid models.
4. **One Focused Visual Change Per Round**: Target the single highest-impact defect (hierarchy, spacing, RTL alignment, contrast, overflow).
5. **Keep Wins, Revert Losses**: Capture fresh desktop/mobile screenshots after each change and revert any edit that scores lower.
