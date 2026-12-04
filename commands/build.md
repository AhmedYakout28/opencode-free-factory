---
description: Full plan → debate → execute → verify → review loop for a feature or fix
agent: maestro
---

Run the full multi-model workflow for this request:

$ARGUMENTS

Start at Step 0 of your protocol. Create `.opencode/work/<slug>/`, write `00-brief.md`,
then delegate to `planner`, `critic`, `executor`, and `verifier` exactly as your protocol says.

Do not ask me to approve the plan unless the critic and planner are still deadlocked after
2 debate rounds. Otherwise run the loop through to the end of all phases and report once at
the end of each phase in 3-5 lines.

If a model request drops, resume from `STATE.md` and the highest-numbered artifacts —
never restart from zero.
