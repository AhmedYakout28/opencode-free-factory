import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  MAX_DEBATE_REBUTTAL_ROUNDS,
  parseLatestAuditVerdict,
  parseDebateDispatch,
  createInitialCheckpoint,
  markAuditorVerdict,
  readCheckpoint,
  writeCheckpointAtomic,
  validateCheckpointForResume,
} from "../lib/checkpoint.js";
import { readRecentTelemetryEvents } from "../lib/telemetry.js";
import { savePrivacyState } from "../lib/cooldown-fallback.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTempDir(prefix) {
  const base = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
}

function createMockRouterEnv({ nativeImpl = null, privacySessionIds = [] } = {}) {
  const tmp = makeTempDir("ocf-debate-router-");
  const cfgRoot = path.join(tmp, "cfg");
  const projDir = path.join(tmp, "proj");
  const plugDir = path.join(cfgRoot, "plugins");
  const libDir = path.join(cfgRoot, "lib");
  fs.mkdirSync(plugDir, { recursive: true });
  fs.mkdirSync(libDir, { recursive: true });
  fs.mkdirSync(projDir, { recursive: true });
  fs.mkdirSync(path.join(cfgRoot, "workflow"), { recursive: true });

  for (const f of fs.readdirSync(path.join(REPO_ROOT, "lib"))) {
    if (f.endsWith(".js")) fs.copyFileSync(path.join(REPO_ROOT, "lib", f), path.join(libDir, f));
  }
  const copiedPlugin = path.join(plugDir, "factory-auto-router.js");
  fs.copyFileSync(path.join(REPO_ROOT, "plugins", "factory-auto-router.js"), copiedPlugin);

  fs.writeFileSync(
    path.join(cfgRoot, "workflow", "allowlist.json"),
    JSON.stringify({
      presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"] } },
      provider_policies: {
        provSafe: {
          admission: "admitted",
          tos_policy: "allowed",
          hard_stop_verified: true,
          card_required: false,
          billing_required: false,
          trains_on_data: false,
        },
        provTrain: {
          admission: "admitted",
          tos_policy: "allowed",
          hard_stop_verified: true,
          card_required: false,
          billing_required: false,
          trains_on_data: true,
        },
      },
      models: {
        "provSafe/auditor-m": {
          cost_class: "zero_billing",
          family: "famA",
          benchmark_evidence: { sample_count: 8, latency_ms: { p95: 100 } },
        },
        "provTrain/auditor-m": {
          cost_class: "zero_billing",
          family: "famB",
          benchmark_evidence: { sample_count: 8, latency_ms: { p95: 100 } },
        },
      },
    })
  );
  fs.writeFileSync(
    path.join(cfgRoot, "opencode-fallback.jsonc"),
    JSON.stringify({
      enabled: false,
      active_preset: "strict-free-no-copilot",
      timeout_seconds: 5,
      fallback_models: ["provSafe/auditor-m", "provTrain/auditor-m"],
      agents: {},
    })
  );

  if (privacySessionIds.length > 0) {
    const expMap = new Map();
    const exp = Date.now() + 60 * 60 * 1000;
    for (const sid of privacySessionIds) expMap.set(sid, exp);
    savePrivacyState(path.join(cfgRoot, "factory-privacy.state.json"), expMap, Date.now());
  }

  let calls = 0;
  const makeInstance = async (mod) => {
    let subagentTool = null;
    const tools = [
      {
        id: "subagent",
        name: "subagent",
        execute: async (input, context) => {
          calls += 1;
          if (typeof nativeImpl === "function") {
            return nativeImpl(input, context, calls);
          }
          return {
            output: { status: "completed", sessionID: `child-${calls}` },
            metadata: { status: "completed", sessionID: `child-${calls}` },
          };
        },
      },
    ];
    const ctx = {
      location: { directory: projDir },
      tool: {
        async transform(fn) {
          fn({
            list: () => tools,
            update(id, updater) {
              const target = tools.find((t) => t.id === id);
              if (target) updater(target);
            },
          });
          subagentTool = tools[0];
          return { dispose: async () => {} };
        },
      },
      event: {
        async *subscribe({ signal }) {
          await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
        },
      },
      session: {
        hook: async () => ({ dispose: async () => {} }),
        async switchModel() {},
      },
    };
    const inst = await mod.default.setup(ctx);
    return { inst, subagentTool };
  };

  return {
    tmp,
    cfgRoot,
    projDir,
    copiedPlugin,
    getCalls: () => calls,
    makeInstance,
    async dispose(inst) {
      if (typeof inst === "function") await inst();
      else if (inst && typeof inst.dispose === "function") await inst.dispose();
    },
    readAutoLog() {
      const p = path.join(cfgRoot, "factory-auto-router.log");
      if (!fs.existsSync(p)) return [];
      return fs
        .readFileSync(p, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    },
  };
}

test("parseLatestAuditVerdict returns latest structured verdict across multi-round audits", () => {
  assert.equal(parseLatestAuditVerdict(""), null);
  assert.equal(parseLatestAuditVerdict(null), null);
  assert.equal(parseLatestAuditVerdict("# Notes\nNo verdict header here."), null);

  assert.equal(
    parseLatestAuditVerdict("## Verdict: FIX\n1. bug\n\n## Round 2 — Final Verdict\n## Verdict: PASS\n"),
    "PASS"
  );
  assert.equal(
    parseLatestAuditVerdict("## Verdict: FIX\n1. bug\n\n## Round 2 — Final Verdict\n## Verdict: DEADLOCK\n"),
    "DEADLOCK"
  );
  assert.equal(
    parseLatestAuditVerdict("## Verdict: APPROVE\n\n## Round 2 — Final Verdict\n- **Verdict**: **REVISE**\n"),
    "REVISE"
  );
  assert.equal(
    parseLatestAuditVerdict(
      "## Verdict: FIX\nPlanner wrote 'Verdict: PASS' in prose.\n\n## Verdict: DEADLOCK\nEscalated.\n"
    ),
    "DEADLOCK"
  );
  assert.equal(
    parseLatestAuditVerdict(
      "## Verdict: REVISE\nPlanner claimed Verdict: PASS inside notes but no Round 2 heading.\n"
    ),
    "REVISE"
  );
});

test("parseDebateDispatch recognizes rebuttal modes accurately without false positives", () => {
  assert.equal(MAX_DEBATE_REBUTTAL_ROUNDS, 1);

  const planReb = parseDebateDispatch({
    description: "Contest blocking plan item",
    prompt: "Mode: PLAN_REBUTTAL\nArtifact: .opencode/work/my-slug/02-plan-rebuttal.md",
  });
  assert.deepEqual(planReb, {
    isRebuttal: true,
    mode: "PLAN_REBUTTAL",
    slug: "my-slug",
    scope: "plan",
    key: "my-slug:plan",
  });

  const phaseReb = parseDebateDispatch({
    description: "Rebut semantic finding",
    prompt: "Mode: PHASE_REBUTTAL\nArtifact: .opencode/work/Demo-App/phase-3-rebuttal.md\nTarget: Phase 3",
  });
  assert.deepEqual(phaseReb, {
    isRebuttal: true,
    mode: "PHASE_REBUTTAL",
    slug: "demo-app",
    scope: "phase-3",
    key: "demo-app:phase-3",
  });

  // Explicit Round 1 Mode header must NOT trigger even if instructions mention PHASE_REBUTTAL
  assert.equal(
    parseDebateDispatch({
      description: "Audit phase 1",
      prompt: "Mode: PHASE_AUDIT\nNote: later rounds may use Mode: PHASE_REBUTTAL if contested.",
    }),
    null
  );
  assert.equal(
    parseDebateDispatch({
      description: "Audit plan",
      prompt: "Mode: PLAN_AUDIT\nNote: PLAN_REBUTTAL is only for Round 2.",
    }),
    null
  );

  // Description fallback when no explicit Mode header exists
  const descOnly = parseDebateDispatch({
    description: "Run PHASE_REBUTTAL for .opencode/work/rtl-site/ phase 2",
    prompt: "Verify contested finding with path:line.",
  });
  assert.deepEqual(descOnly, {
    isRebuttal: true,
    mode: "PHASE_REBUTTAL",
    slug: "rtl-site",
    scope: "phase-2",
    key: "rtl-site:phase-2",
  });
});

test("checkpoint.js supports DEADLOCK, latest-verdict reconstruction, and CLI --verdict DEADLOCK", () => {
  const tmp = makeTempDir("ocf-debate-cp-");
  try {
    const workDir = path.join(tmp, ".opencode", "work", "debate-demo");
    fs.mkdirSync(workDir, { recursive: true });

    const cp = createInitialCheckpoint({ workDir, slug: "debate-demo", deliverableRoot: tmp, phases: ["P1"] });
    const audPath = path.join(workDir, "phase-1-audit.md");
    fs.writeFileSync(audPath, "## Verdict: FIX\n\n## Round 2 — Final Verdict\n## Verdict: DEADLOCK\n", "utf8");

    markAuditorVerdict(cp, 1, {
      workDir,
      auditRelPath: "phase-1-audit.md",
      verdict: "DEADLOCK",
      blockingReason: "Unresolved disagreement on schema",
    });
    assert.equal(cp.phases[0].status, "blocked");
    assert.equal(cp.phases[0].debateRounds, 2);
    assert.equal(cp.currentStage, "blocked");
    assert.equal(cp.activeAgent, "maestro");
    assert.equal(cp.phases[0].blockingReason, "Unresolved disagreement on schema");

    writeCheckpointAtomic(workDir, cp);

    // Markdown reconstruction: Round 1 FIX + Round 2 PASS -> auditor_passed
    const passWork = path.join(tmp, ".opencode", "work", "pass-after-reb");
    fs.mkdirSync(passWork, { recursive: true });
    fs.writeFileSync(path.join(passWork, "phase-1-report.md"), "# Report\n", "utf8");
    fs.writeFileSync(
      path.join(passWork, "phase-1-audit.md"),
      "## Verdict: FIX\n\n## Round 2 — Final Verdict\n## Verdict: PASS\n",
      "utf8"
    );
    const passRec = readCheckpoint(passWork).checkpoint;
    assert.equal(passRec.phases[0].status, "auditor_passed");

    // Markdown reconstruction: Round 1 FIX + Round 2 DEADLOCK -> blocked
    const dlWork = path.join(tmp, ".opencode", "work", "dl-after-reb");
    fs.mkdirSync(dlWork, { recursive: true });
    fs.writeFileSync(path.join(dlWork, "phase-1-report.md"), "# Report\n", "utf8");
    fs.writeFileSync(
      path.join(dlWork, "phase-1-audit.md"),
      "## Verdict: FIX\n\n## Round 2 — Final Verdict\n## Verdict: DEADLOCK\n",
      "utf8"
    );
    const dlVal = validateCheckpointForResume(dlWork);
    assert.equal(dlVal.checkpoint.phases[0].status, "blocked");
    assert.equal(dlVal.checkpoint.phases[0].debateRounds, 2);
    assert.equal(dlVal.resumePlan.nextAction, "blocked");

    // Plan audit reconstruction: DEADLOCK -> blocked, REVISE -> plan-audit, APPROVE -> execute
    for (const [md, expected] of [
      ["## Verdict: REVISE\n\n## Round 2 — Final Verdict\n## Verdict: DEADLOCK\n", "blocked"],
      ["## Verdict: REVISE\n1. Fix check\n", "plan-audit"],
      ["## Verdict: REVISE\n\n## Round 2 — Final Verdict\n## Verdict: APPROVE\n", "execute"],
    ]) {
      const pWork = path.join(tmp, ".opencode", "work", `plan-${expected}`);
      fs.mkdirSync(pWork, { recursive: true });
      fs.writeFileSync(path.join(pWork, "01-plan.md"), "# Plan\n", "utf8");
      fs.writeFileSync(path.join(pWork, "02-plan-audit.md"), md, "utf8");
      const res = validateCheckpointForResume(pWork);
      assert.equal(res.resumePlan.nextAction, expected, `plan md ${expected}`);
    }

    // CLI mark-auditor --verdict DEADLOCK
    const cliWork = path.join(tmp, ".opencode", "work", "cli-dl");
    fs.mkdirSync(cliWork, { recursive: true });
    fs.writeFileSync(path.join(cliWork, "phase-1-audit.md"), "## Verdict: DEADLOCK\n", "utf8");
    const cpCli = path.join(REPO_ROOT, "lib", "checkpoint.js");
    const cliRes = spawnSync(
      process.execPath,
      [cpCli, "mark-auditor", cliWork, "--phase", "1", "--audit", "phase-1-audit.md", "--verdict", "DEADLOCK", "--json"],
      { encoding: "utf8" }
    );
    assert.equal(cliRes.status, 0, cliRes.stderr || cliRes.stdout);
    const parsed = JSON.parse(cliRes.stdout);
    assert.equal(parsed.phases[0].status, "blocked");
    assert.equal(parsed.currentStage, "blocked");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("factory-auto-router enforces 1-rebuttal cap, sibling sharing, child replay block, refund on error, coder block, and /private", async () => {
  let failOnce = false;
  const env = createMockRouterEnv({
    privacySessionIds: ["ses_priv_debate"],
    nativeImpl: async (input, _ctx, n) => {
      if (failOnce) {
        failOnce = false;
        throw new Error("transient upstream crash");
      }
      return {
        output: { status: "completed", sessionID: `aud-child-${n}` },
        metadata: { status: "completed", sessionID: `aud-child-${n}` },
      };
    },
  });
  const prevCfg = process.env.OPENCODE_CONFIG_DIR;
  process.env.OPENCODE_CONFIG_DIR = env.cfgRoot;

  let a;
  let b;
  try {
    const mod = await import(pathToFileURL(env.copiedPlugin).href + `?t=${Date.now()}`);
    a = await env.makeInstance(mod);
    b = await env.makeInstance(mod);

    // 1. Round 1 PLAN_AUDIT + Round 2 PLAN_REBUTTAL succeed
    await a.subagentTool.execute(
      { agent: "auditor", description: "Plan Audit", prompt: "Mode: PLAN_AUDIT\n.opencode/work/alpha/01-plan.md" },
      { sessionID: "ses_debate_1" }
    );
    const r2 = await a.subagentTool.execute(
      { agent: "auditor", description: "Plan Rebuttal", prompt: "Mode: PLAN_REBUTTAL\n.opencode/work/alpha/02-plan-rebuttal.md" },
      { sessionID: "ses_debate_1" }
    );
    assert.equal(r2.output.status, "completed");
    assert.equal(env.getCalls(), 2);

    // 2. Round 3 (2nd PLAN_REBUTTAL) blocked on same instance AND on sibling instance sharing configRoot
    await assert.rejects(
      () =>
        a.subagentTool.execute(
          { agent: "auditor", description: "Plan Rebuttal Again", prompt: "Mode: PLAN_REBUTTAL\n.opencode/work/alpha/02-plan-rebuttal.md" },
          { sessionID: "ses_debate_1" }
        ),
      (err) => err instanceof mod.DebateCapError && err.code === "DEBATE_ROUND_CAP_EXCEEDED"
    );
    await assert.rejects(
      () =>
        b.subagentTool.execute(
          { agent: "auditor", description: "Sibling Plan Rebuttal", prompt: "Mode: PLAN_REBUTTAL\n.opencode/work/alpha/02-plan-rebuttal.md" },
          { sessionID: "ses_debate_1" }
        ),
      (err) => err instanceof mod.DebateCapError && err.code === "DEBATE_ROUND_CAP_EXCEEDED"
    );
    assert.equal(env.getCalls(), 2, "blocked rebuttals must never invoke nativeExecute");

    // 3. Completed child sessionID replay cannot bypass cap
    await a.subagentTool.execute(
      { agent: "auditor", description: "Phase 1 Rebuttal", prompt: "Mode: PHASE_REBUTTAL\n.opencode/work/alpha/phase-1-rebuttal.md" },
      { sessionID: "ses_debate_1" }
    );
    assert.equal(env.getCalls(), 3);
    await assert.rejects(
      () =>
        a.subagentTool.execute(
          {
            agent: "auditor",
            sessionID: "aud-child-3",
            description: "Replay completed child",
            prompt: "Mode: PHASE_REBUTTAL\n.opencode/work/alpha/phase-1-rebuttal.md",
          },
          { sessionID: "ses_debate_1" }
        ),
      (err) => err instanceof mod.DebateCapError && err.code === "DEBATE_ROUND_CAP_EXCEEDED"
    );
    assert.equal(env.getCalls(), 3);

    // 4. Separate phase (phase-2) and separate slug (beta) each get their own 1-rebuttal budget
    await a.subagentTool.execute(
      { agent: "auditor", description: "Phase 2 Rebuttal", prompt: "Mode: PHASE_REBUTTAL\n.opencode/work/alpha/phase-2-rebuttal.md" },
      { sessionID: "ses_debate_1" }
    );
    await a.subagentTool.execute(
      { agent: "auditor", description: "Other Slug Plan Rebuttal", prompt: "Mode: PLAN_REBUTTAL\n.opencode/work/beta/02-plan-rebuttal.md" },
      { sessionID: "ses_debate_1" }
    );
    assert.equal(env.getCalls(), 5);

    // 5. Transient nativeExecute failure refunds the rebuttal slot
    failOnce = true;
    await assert.rejects(
      () =>
        a.subagentTool.execute(
          { agent: "auditor", description: "Phase 3 Rebuttal fail", prompt: "Mode: PHASE_REBUTTAL\n.opencode/work/alpha/phase-3-rebuttal.md" },
          { sessionID: "ses_debate_1" }
        ),
      /transient upstream crash/
    );
    const retryOk = await a.subagentTool.execute(
      { agent: "auditor", description: "Phase 3 Rebuttal retry", prompt: "Mode: PHASE_REBUTTAL\n.opencode/work/alpha/phase-3-rebuttal.md" },
      { sessionID: "ses_debate_1" }
    );
    assert.equal(retryOk.output.status, "completed");
    assert.equal(env.getCalls(), 7);

    // 6. Coder (executor) is forbidden from joining debate BEFORE lock or nativeExecute
    await assert.rejects(
      () =>
        a.subagentTool.execute(
          { agent: "executor", description: "Coder tries rebuttal", prompt: "Mode: PHASE_REBUTTAL\n.opencode/work/alpha/phase-4-rebuttal.md" },
          { sessionID: "ses_debate_1" }
        ),
      (err) => err instanceof mod.DebateCapError && err.code === "DEBATE_EXECUTOR_FORBIDDEN"
    );
    await assert.rejects(
      () =>
        a.subagentTool.execute(
          { agent: "executor", description: "Coder tries plan rebuttal", prompt: "Mode: PLAN_REBUTTAL\n.opencode/work/alpha/02-plan-rebuttal.md" },
          { sessionID: "ses_debate_1" }
        ),
      (err) => err instanceof mod.DebateCapError && err.code === "DEBATE_EXECUTOR_FORBIDDEN"
    );
    assert.equal(env.getCalls(), 7);
    assert.equal(fs.existsSync(path.join(env.cfgRoot, "factory-executor-lock.state.json")), false);

    // 7. /private mode still blocks trains_on_data=true models on PLAN_REBUTTAL
    await assert.rejects(
      () =>
        a.subagentTool.execute(
          {
            agent: "auditor",
            model: "provTrain/auditor-m",
            description: "Private rebuttal on training provider",
            prompt: "Mode: PLAN_REBUTTAL\n.opencode/work/priv-slug/02-plan-rebuttal.md",
          },
          { sessionID: "ses_priv_debate" }
        ),
      /privacy|trains_on_data/i
    );
    assert.equal(env.getCalls(), 7);

    // Verify telemetry & log events recorded
    const logEvents = env.readAutoLog().map((e) => e.event);
    assert.ok(logEvents.includes("debate_rebuttal_cap_blocked"), "expected debate_rebuttal_cap_blocked in log");
    assert.ok(logEvents.includes("debate_executor_blocked"), "expected debate_executor_blocked in log");
    const telEvents = readRecentTelemetryEvents(env.cfgRoot, { limit: 100 }).map((e) => e.event);
    assert.ok(telEvents.includes("debate_rebuttal_dispatched"), "expected debate_rebuttal_dispatched in telemetry");
    assert.ok(telEvents.includes("debate_rebuttal_cap_blocked"), "expected debate_rebuttal_cap_blocked in telemetry");
    assert.ok(telEvents.includes("debate_executor_blocked"), "expected debate_executor_blocked in telemetry");
  } finally {
    if (a) await env.dispose(a.inst);
    if (b) await env.dispose(b.inst);
    if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
    else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    fs.rmSync(env.tmp, { recursive: true, force: true });
  }
});

test("agent prompts and commands document capped 2-round debate while preserving required contracts", () => {
  const maestro = fs.readFileSync(path.join(REPO_ROOT, "agents", "maestro.md"), "utf8");
  const auditor = fs.readFileSync(path.join(REPO_ROOT, "agents", "auditor.md"), "utf8");
  const executor = fs.readFileSync(path.join(REPO_ROOT, "agents", "executor.md"), "utf8");
  const buildCmd = fs.readFileSync(path.join(REPO_ROOT, "commands", "build.md"), "utf8");
  const resumeCmd = fs.readFileSync(path.join(REPO_ROOT, "commands", "resume.md"), "utf8");

  for (const tok of [
    "STRICTLY READ-ONLY",
    "grilling",
    "PLAN_AUDIT",
    "Transparency Card",
    "status-footer.js",
    "نفّذ على طول",
    "1-Strike Fix Cap",
    "02-plan-rebuttal.md",
    "phase-N-rebuttal.md",
    "PLAN_REBUTTAL",
    "PHASE_REBUTTAL",
    "DEADLOCK",
  ]) {
    assert.ok(maestro.includes(tok), `agents/maestro.md missing '${tok}'`);
  }

  for (const tok of ["PLAN_REBUTTAL", "PHASE_REBUTTAL", "DEADLOCK", "CONCEDED", "UPHELD", "Round 2"]) {
    assert.ok(auditor.includes(tok), `agents/auditor.md missing '${tok}'`);
  }

  for (const tok of ["PLAN_REBUTTAL", "PHASE_REBUTTAL", "debate"]) {
    assert.ok(executor.includes(tok), `agents/executor.md missing '${tok}'`);
  }

  for (const tok of ["FAST-TRACK", "grilling", "PLAN_AUDIT", "Transparency Card", "status-footer.js", "نفّذ على طول", "PLAN_REBUTTAL", "PHASE_REBUTTAL", "DEADLOCK"]) {
    assert.ok(buildCmd.includes(tok), `commands/build.md missing '${tok}'`);
  }

  for (const tok of ["DEADLOCK", "02-plan-audit.md", "phase-N-audit.md"]) {
    assert.ok(resumeCmd.includes(tok), `commands/resume.md missing '${tok}'`);
  }
});
