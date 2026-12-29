---
name: anthropic-hillclimb
description: Eval-driven hill-climbing methodology (build-eval, eval-hillclimb, cost-hillclimb) using train/test splits, grader-noise checks, one root-cause patch per round, and automatic regression rollback.
---

# Anthropic Hillclimb (Eval-Driven Optimization)

Systematic, statistically guarded optimization loop for prompts, agents, routers, and skills.

## Procedure
1. **Build Eval First (`build-eval`)**: Define deterministic, reproducible eval cases with positive and negative controls before changing behavior.
2. **Split Train / Test**: Keep held-out cases separate from tuning cases so patches fix root causes rather than overfitting examples.
3. **Measure Grader Noise**: Re-run the baseline when variance is possible and record the exact score + noise band.
4. **One Root-Cause Patch Per Round (`eval-hillclimb` / `cost-hillclimb`)**: Change one focused lever per iteration to improve pass rate or cut token/latency cost without losing accuracy.
5. **Roll Back Regressions**: Revert immediately if held-out accuracy drops or safety/billing gates weaken. Keep wins only with fresh measured proof.
