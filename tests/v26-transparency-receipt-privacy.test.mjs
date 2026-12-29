import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { buildLiveStatusSnapshot, formatLiveStatusFooter, renderLiveStatusFooter } = await import(
  pathToFileURL(path.join(SRC, "lib", "status-footer.js")).href
);
const { createInitialCheckpoint, writeCheckpointAtomic, markAuditorVerdict } = await import(
  pathToFileURL(path.join(SRC, "lib", "checkpoint.js")).href
);
const { emitTelemetryEvent } = await import(pathToFileURL(path.join(SRC, "lib", "telemetry.js")).href);
const { writeVerificationReceipt, renderVerificationReceipt } = await import(
  pathToFileURL(path.join(SRC, "lib", "verification-receipt.js")).href
);
const { createPhaseSnapshot, rollbackPhaseSnapshot, listPhaseSnapshots } = await import(
  pathToFileURL(path.join(SRC, "lib", "workspace-snapshot.js")).href
);
const { validateRuntimeModelAdmission, planUnifiedFallback } = await import(
  pathToFileURL(path.join(SRC, "lib", "cooldown-fallback.js")).href
);
const { selectOptimalRoute } = await import(
  pathToFileURL(path.join(SRC, "plugins", "factory-auto-router.js")).href
);
const { ROLE_SKILL_AFFINITY, selectSkillsForTask } = await import(
  pathToFileURL(path.join(SRC, "lib", "skill-router.js")).href
);
const { compressOutput, MIN_COMPRESS_LINES } = await import(
  pathToFileURL(path.join(SRC, "lib", "output-compressor.js")).href
);

function withTempDir(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
}

test("48: live status-footer deterministic rendering, empty n/a & CLI --json", () =>
  withTempDir("ocf-48-", (tmp) => {
    const workDir = path.join(tmp, "work");
    const cfgPop = path.join(tmp, "cfg-pop");
    const cfgEmpty = path.join(tmp, "cfg-empty");
    fs.mkdirSync(workDir, { recursive: true });
    fs.mkdirSync(cfgPop, { recursive: true });
    fs.mkdirSync(cfgEmpty, { recursive: true });

    const cp = createInitialCheckpoint({
      workDir,
      slug: "demo-v26",
      triageMode: "FULL-2-GATE",
      phases: [
        { phase: 1, title: "Phase 1" },
        { phase: 2, title: "Phase 2" },
        { phase: 3, title: "Phase 3" },
      ],
    });
    fs.writeFileSync(path.join(workDir, "phase-1-audit.md"), "# Phase 1 Audit\nVerdict: PASS\n", "utf8");
    markAuditorVerdict(cp, 1, { workDir, auditRelPath: "phase-1-audit.md", verdict: "PASS" });
    cp.currentStage = "execute";
    cp.currentPhase = 2;
    writeCheckpointAtomic(workDir, cp, { syncStateMd: true });

    const today = new Date().toISOString().slice(0, 10);
    emitTelemetryEvent(cfgPop, { event: "auto_route", provider: "nvidia", target: "nvidia/demo" });
    emitTelemetryEvent(cfgPop, { event: "session_step_completed", provider: "nvidia", inputTokens: 100, outputTokens: 50, totalTokens: 150 });
    emitTelemetryEvent(cfgPop, { event: "tool_output_compressed", provider: "nvidia", charsBefore: 4000, charsAfter: 1000, tokens_saved_estimate: 750 });

    const pop = renderLiveStatusFooter({
      workDir,
      configRoot: cfgPop,
      activeModel: "opencode/iceman-free",
      activeSkillsCount: 3,
      dayUtc: today,
    });
    assert.equal(pop.snapshot.stage, "execute");
    assert.equal(pop.snapshot.currentPhase, 2);
    assert.equal(pop.snapshot.totalPhases, 3);
    assert.equal(pop.snapshot.verifiedPhases, 1);
    assert.equal(pop.snapshot.activeModel, "opencode/iceman-free");
    assert.equal(pop.snapshot.activeSkillsCount, 3);
    assert.equal(pop.snapshot.dailyQuota.requests, 1);
    assert.equal(pop.snapshot.dailyQuota.estimatedTokens, 150);
    assert.equal(pop.snapshot.compression.compressedEvents, 1);
    assert.equal(pop.snapshot.compression.compressionRatioPct, 75);
    assert.equal(pop.snapshot.compression.tokensSavedEstimate, 750);
    assert.ok(pop.footer.includes("phase 2/3 (verified 1)"));
    assert.ok(pop.footer.includes("75% (~750 tok saved)"));
    assert.ok(pop.footer.includes("(approx)"));

    const empty = renderLiveStatusFooter({
      workDir,
      configRoot: cfgEmpty,
      activeModel: "",
      activeSkillsCount: -5,
      dayUtc: today,
    });
    assert.equal(empty.snapshot.activeModel, "unknown");
    assert.equal(empty.snapshot.activeSkillsCount, 0);
    assert.equal(empty.snapshot.dailyQuota.available, false);
    assert.equal(empty.snapshot.dailyQuota.requests, null);
    assert.equal(empty.snapshot.compression.compressedEvents, 0);
    assert.equal(empty.snapshot.compression.compressionRatioPct, null);
    assert.ok(empty.footer.includes("quota(") && empty.footer.includes("): n/a"));
    assert.ok(empty.footer.includes("compression: n/a"));

    const cliOut = execFileSync(
      process.execPath,
      [path.join(SRC, "lib", "status-footer.js"), "--work-dir", workDir, "--config-root", cfgPop, "--model", "nvidia/demo", "--skills", "2", "--day", today, "--json"],
      { encoding: "utf8" }
    );
    const cliParsed = JSON.parse(cliOut);
    assert.equal(cliParsed.snapshot.activeModel, "nvidia/demo");
    assert.equal(cliParsed.snapshot.activeSkillsCount, 2);
    assert.equal(cliParsed.snapshot.compression.tokensSavedEstimate, 750);

    const directLine = formatLiveStatusFooter(buildLiveStatusSnapshot({ activeModel: "opencode/flint-v1.1-free", activeSkillsCount: 1 }));
    assert.ok(directLine.includes("model: opencode/flint-v1.1-free") && directLine.includes("skills: 1"));
  }));

test("49a/49b: verification receipt & safe file snapshot rollback preserving junctions and node_modules", () =>
  withTempDir("ocf-49-", (tmp) => {
    const repo = path.join(tmp, "repo");
    const ext = path.join(tmp, "ext-junction-target");
    const work = path.join(repo, ".opencode", "work", "demo-slug");
    fs.mkdirSync(repo, { recursive: true });
    fs.mkdirSync(ext, { recursive: true });
    fs.mkdirSync(work, { recursive: true });
    fs.writeFileSync(path.join(ext, "precious.txt"), "DO_NOT_DELETE_EXT", "utf8");

    execFileSync("git", ["-C", repo, "init"]);
    execFileSync("git", ["-C", repo, "config", "user.name", "Test"]);
    execFileSync("git", ["-C", repo, "config", "user.email", "test@example.invalid"]);
    fs.writeFileSync(path.join(repo, "clean.txt"), "HEAD_CLEAN", "utf8");
    fs.writeFileSync(path.join(repo, "dirty.txt"), "HEAD_DIRTY", "utf8");
    fs.writeFileSync(path.join(repo, "del.txt"), "HEAD_DEL", "utf8");
    execFileSync("git", ["-C", repo, "add", "clean.txt", "dirty.txt", "del.txt"]);
    execFileSync("git", ["-C", repo, "commit", "-m", "init"]);

    fs.mkdirSync(path.join(repo, "node_modules", "pkg"), { recursive: true });
    fs.writeFileSync(path.join(repo, "node_modules", "pkg", "index.js"), "module.exports = 42;", "utf8");
    const juncPath = path.join(repo, "linked-dir");
    if (process.platform === "win32") fs.symlinkSync(ext, juncPath, "junction");
    else fs.symlinkSync(ext, juncPath);

    try {
      fs.writeFileSync(path.join(repo, "keep-me.txt"), "USER_PREEXISTING", "utf8");
      fs.writeFileSync(path.join(repo, "dirty.txt"), "PRE_PHASE_DIRTY", "utf8");

      const passRec = writeVerificationReceipt({
        workDir: work,
        repoDir: repo,
        slug: "demo-slug",
        commandsRun: [
          { command: "node --check app.js", exitCode: 0, durationMs: 120 },
          { command: "npm test", exitCode: 0, durationMs: 2450 },
        ],
        browserQaResult: { passed: true, rtlOk: true, overflowCount: 0, summary: "Clean RTL layout" },
        auditorVerdict: "PASS",
        auditorNotes: "Verified real diff and tests.",
        dbCostUsd: 0,
      });
      assert.equal(passRec.allCommandsPassed, true);
      assert.equal(passRec.zeroCostVerified, true);
      assert.ok(fs.existsSync(passRec.path));
      assert.ok(passRec.markdown.includes("dirty.txt"));
      assert.ok(passRec.markdown.includes("`$0.00` verified"));
      assert.ok(passRec.markdown.includes("## Browser QA"));
      assert.ok(passRec.markdown.includes("ALL_PASS"));

      const failRec = renderVerificationReceipt({
        slug: "fail-case",
        diffStat: "1 file changed",
        commandsRun: [{ command: "npm test", exitCode: 1, durationMs: 500 }],
        auditorVerdict: "FIX",
        dbCostUsd: 0.05,
      });
      assert.equal(failRec.allCommandsPassed, false);
      assert.equal(failRec.zeroCostVerified, false);
      assert.ok(failRec.markdown.includes("**FAIL**"));
      assert.ok(failRec.markdown.includes("ALERT: NON-ZERO COST"));

      const unvRec = renderVerificationReceipt({ slug: "unv", commandsRun: [], dbCostUsd: null });
      assert.equal(unvRec.zeroCostVerified, false);
      assert.ok(unvRec.markdown.includes("UNVERIFIED"));

      const snap = createPhaseSnapshot({ repoDir: repo, workDir: work, phaseId: "phase-2" });
      assert.ok(fs.existsSync(path.join(snap.snapshotDir, "manifest.json")));
      assert.equal(listPhaseSnapshots({ workDir: work }).length, 1);

      fs.writeFileSync(path.join(repo, "clean.txt"), "BROKEN_PHASE_CLEAN", "utf8");
      fs.writeFileSync(path.join(repo, "dirty.txt"), "BROKEN_PHASE_DIRTY", "utf8");
      fs.unlinkSync(path.join(repo, "del.txt"));
      fs.mkdirSync(path.join(repo, "sub", "newdir"), { recursive: true });
      fs.writeFileSync(path.join(repo, "sub", "newdir", "new-phase-file.js"), "bad", "utf8");

      const rb = rollbackPhaseSnapshot({ repoDir: repo, snapshotDir: snap.snapshotDir });
      assert.equal(rb.ok, true);
      assert.equal(fs.readFileSync(path.join(repo, "clean.txt"), "utf8"), "HEAD_CLEAN");
      assert.equal(fs.readFileSync(path.join(repo, "del.txt"), "utf8"), "HEAD_DEL");
      assert.equal(fs.readFileSync(path.join(repo, "dirty.txt"), "utf8"), "PRE_PHASE_DIRTY");
      assert.equal(fs.existsSync(path.join(repo, "sub", "newdir", "new-phase-file.js")), false);
      assert.equal(fs.existsSync(path.join(repo, "sub")), false);
      assert.equal(fs.readFileSync(path.join(repo, "keep-me.txt"), "utf8"), "USER_PREEXISTING");
      assert.equal(fs.readFileSync(path.join(repo, "node_modules", "pkg", "index.js"), "utf8"), "module.exports = 42;");
      assert.equal(fs.readFileSync(path.join(ext, "precious.txt"), "utf8"), "DO_NOT_DELETE_EXT");
      assert.ok(fs.existsSync(path.join(work, "verification-receipt.md")));
    } finally {
      try { fs.unlinkSync(juncPath); } catch {}
    }
  }));

test("50a: OPENCODE_PRIVACY_MODE=true fail-closed JS admission, routing & fallback", () => {
  const privAl = {
    schema_version: 1,
    forbidden_runtime_prefixes: [],
    excluded_broken_models: {},
    presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
    provider_policies: {
      safeprov: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
      trainprov: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: true },
      unkprov: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
      strprov: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "false" },
      missprov: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
    },
    models: {
      "safeprov/coder": { cost_class: "zero_billing", tier: 1, family: "a", efficiency: "high", role_scores: { maestro: 80, executor: 80, auditor: 80 } },
      "trainprov/coder": { cost_class: "zero_billing", tier: 1, family: "b", efficiency: "high", role_scores: { maestro: 95, executor: 95, auditor: 95 } },
      "unkprov/coder": { cost_class: "zero_billing", tier: 1, family: "c", efficiency: "high", role_scores: { maestro: 95, executor: 95, auditor: 95 } },
      "strprov/coder": { cost_class: "zero_billing", tier: 1, family: "d", efficiency: "high", role_scores: { maestro: 95, executor: 95, auditor: 95 } },
      "missprov/coder": { cost_class: "zero_billing", tier: 1, family: "e", efficiency: "high", role_scores: { maestro: 95, executor: 95, auditor: 95 } },
    },
  };
  const privEnv = { OPENCODE_PRIVACY_MODE: "true" };
  assert.equal(validateRuntimeModelAdmission("safeprov/coder", { allowlist: privAl, env: privEnv }).valid, true);
  for (const bad of ["trainprov/coder", "unkprov/coder", "strprov/coder", "missprov/coder"]) {
    const res = validateRuntimeModelAdmission(bad, { allowlist: privAl, env: privEnv });
    assert.equal(res.valid, false, `50a: ${bad} must be blocked in privacy mode`);
    assert.equal(res.code, "PRIVACY_MODE_BLOCKED");
  }
  const routePriv = selectOptimalRoute({ agent: "executor", promptText: "edit file", allowlist: privAl, activePreset: "strict-free-no-copilot", env: privEnv });
  assert.equal(routePriv.providerID, "safeprov");
  assert.equal(routePriv.explanation.excludedCounts.privacyMode, 4);
  const fbPriv = planUnifiedFallback({
    currentModel: "safeprov/coder",
    agent: "executor",
    fallbackConfig: { enabled: true, active_preset: "strict-free-no-copilot", max_fallback_attempts: 4, max_total_fallback_seconds: 30, fallback_models: ["trainprov/coder", "unkprov/coder"] },
    allowlist: privAl,
    env: privEnv,
  });
  assert.equal(fbPriv.success, false, "50a: fallback must reject training/unknown providers in privacy mode");
  assert.equal(validateRuntimeModelAdmission("trainprov/coder", { allowlist: privAl, env: {} }).valid, true);
});

test("50b: skill-router maxSkills=4, opt-in caveman-mode & auditor-only guard-skills", () => {
  const pool50 = [
    { name: "caveman-mode", description: "Ultra-terse telegraphic mode", source: "bundled" },
    { name: "systematic-debugging", description: "Debug bug error fix crash", source: "bundled" },
    { name: "karpathy-skills", description: "Bug fix minimal diff build", source: "local" },
    { name: "test-driven-development", description: "Test bug fix suite assert", source: "local" },
    { name: "ponytail", description: "YAGNI refactor clean bug fix", source: "local" },
    { name: "clean-code-guard", description: "Review audit diff code quality", source: "local" },
    { name: "test-guard", description: "Review audit test suite", source: "local" },
    { name: "docs-guard", description: "Review audit docs readme", source: "local" },
  ];
  const execDefault = selectSkillsForTask({ role: "executor", taskText: "fix multi-file bug with unit test suite", installedSkills: pool50, env: {} });
  assert.equal(execDefault.recommended.length, 4);
  assert.ok(!execDefault.recommended.some((r) => r.name === "caveman-mode"));
  assert.ok(execDefault.skipped.some((s) => s.name === "caveman-mode" && s.reason === "opt_in_required"));
  for (const g of ["clean-code-guard", "test-guard", "docs-guard"]) {
    assert.ok(!ROLE_SKILL_AFFINITY.executor.onDemand.includes(g));
    assert.ok(ROLE_SKILL_AFFINITY.auditor.onDemand.includes(g));
  }
  const execCavemanEnv = selectSkillsForTask({ role: "executor", taskText: "fix bug", installedSkills: pool50, env: { OPENCODE_CAVEMAN_MODE: "true" } });
  assert.ok(execCavemanEnv.recommended.some((r) => r.name === "caveman-mode"));
  const execCavemanPrompt = selectSkillsForTask({ role: "executor", taskText: "fix bug in caveman mode", installedSkills: pool50, env: {} });
  assert.ok(execCavemanPrompt.recommended.some((r) => r.name === "caveman-mode"));
  const audPick = selectSkillsForTask({ role: "auditor", taskText: "review PR diff, test suite and docs readme", installedSkills: pool50, env: {} });
  assert.ok(audPick.recommended.some((r) => r.name === "clean-code-guard"));
  assert.ok(audPick.recommended.some((r) => r.name === "test-guard"));
  assert.ok(audPick.recommended.some((r) => r.name === "docs-guard"));
});

test("50d: output-compressor enforces >150 lines threshold", () => {
  assert.equal(MIN_COMPRESS_LINES, 150);
  const medOut = Array.from({ length: 60 }, (_, i) => `    \u2713 test case number ${i} completed with padding string 123456`).join("\n");
  assert.ok(medOut.length > 1500 && medOut.length < 8000);
  const medRes = compressOutput(medOut, { command: "npm test", exitCode: 0 });
  assert.equal(medRes.compressed, false);
  assert.equal(medRes.reason, "below_min_lines");
  const largeOut = Array.from({ length: 220 }, (_, i) => `    \u2713 case ${i} (1 ms)`).join("\n") + "\nTests: 220 passed";
  const largeRes = compressOutput(largeOut, { command: "npm test", exitCode: 0 });
  assert.equal(largeRes.compressed, true);
  assert.ok(largeRes.text.includes("Tests: 220 passed"));
});
