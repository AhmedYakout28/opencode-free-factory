import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cfMod = await import(pathToFileURL(path.join(SRC, "lib", "cooldown-fallback.js")).href);
const plugMod = await import(pathToFileURL(path.join(SRC, "plugins", "factory-auto-router.js")).href);
const recMod = await import(pathToFileURL(path.join(SRC, "lib", "verification-receipt.js")).href);
const snapMod = await import(pathToFileURL(path.join(SRC, "lib", "workspace-snapshot.js")).href);
const sfMod = await import(pathToFileURL(path.join(SRC, "lib", "status-footer.js")).href);
const benchMod = await import(pathToFileURL(path.join(SRC, "workflow", "model-benchmark.mjs")).href);

function withTempDir(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
}

async function disposePlugin(disp) {
  if (typeof disp === "function") await disp();
  else if (disp && typeof disp.dispose === "function") await disp.dispose();
}

test("52a (F1): OPENCODE_PRIVACY_MODE=true enforces on static-pinned prompt, model.request, compaction, subagent", () =>
  withTempDir("ocf-52a-", async (tmp) => {
    const cfg = path.join(tmp, "52a-cfg");
    const proj = path.join(tmp, "52a-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    const al = {
      schema_version: 1,
      forbidden_runtime_prefixes: [],
      excluded_broken_models: {},
      presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
      provider_policies: {
        opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
        nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
      },
      models: {
        "opencode/flint-v1.1-free": { cost_class: "zero_billing", tier: 1, family: "flint", efficiency: "high", role_scores: { maestro: 82, executor: 84, auditor: 80 } },
        "nvidia/demo-safe": { cost_class: "zero_billing", tier: 1, family: "nv", efficiency: "high", role_scores: { maestro: 80, executor: 80, auditor: 80 } },
      },
    };
    fs.writeFileSync(path.join(cfg, "workflow", "allowlist.json"), JSON.stringify(al, null, 2), "utf8");
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 60,
        timeout_seconds: 30,
        max_fallback_attempts: 4,
        max_total_fallback_seconds: 30,
        retry_on_errors: [429],
        fallback_models: ["nvidia/demo-safe"],
      }),
      "utf8"
    );

    const prevPriv = process.env.OPENCODE_PRIVACY_MODE;
    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_PRIVACY_MODE = "true";
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const hooks = {};
    const switched = [];
    const sess = { pin1: { agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" } } };
    const origSubagentExec = async () => { subCalled++; return "ok"; };
    let subagentExec = null;
    let subCalled = 0;
    let switchError = null;
    try {
      const iso = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=52a");
      const disp = await iso.default.setup({
        location: { directory: proj },
        session: {
          hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => {
            if (switchError) throw switchError;
            switched.push({ sessionID, model });
            sess[sessionID].model = model;
          },
          prompt: async () => {},
        },
        tool: {
          transform: async (fn) => {
            const toolRec = { id: "subagent", name: "subagent", execute: origSubagentExec };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subagentExec = toolRec.execute;
            return { dispose() {} };
          },
        },
      });
      try {
        await hooks.prompt({ sessionID: "pin1", prompt: { text: "hello" } });
        assert.equal(sess.pin1.model.providerID, "nvidia", "static-pinned prompt must switch away from unknown-privacy opencode");
        assert.throws(
          () => hooks["model.request"]({ sessionID: "pin1", providerID: "opencode", model: { providerID: "opencode", id: "flint-v1.1-free" }, headers: { Authorization: "Bearer x" } }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );
        const provOnlyEvt = { sessionID: "pin1", providerID: "opencode", headers: { Authorization: "Bearer x" } };
        assert.throws(
          () => hooks["model.request"](provOnlyEvt),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED",
          "provider-only model.request must NOT inherit cached nvidia model and allow opencode"
        );
        assert.equal(provOnlyEvt.headers.Authorization, undefined, "provider-only blocked request must strip Authorization");
        const conflictEvt = { sessionID: "pin1", providerID: "nvidia", model: { providerID: "opencode", id: "flint-v1.1-free" }, headers: { Authorization: "Bearer x" } };
        assert.throws(
          () => hooks["model.request"](conflictEvt),
          (err) => err && err.code === "MODEL_PROVIDER_MISMATCH",
          "conflicting providerID and model.providerID must throw MODEL_PROVIDER_MISMATCH"
        );
        assert.equal(conflictEvt.headers.Authorization, undefined, "conflicting blocked request must strip Authorization");
        const missingEvt = { sessionID: "pin1", headers: { Authorization: "Bearer x" } };
        assert.throws(
          () => hooks["model.request"](missingEvt),
          (err) => err && err.code === "MISSING_MODEL_IDENTITY",
          "model.request missing model and providerID must fail closed"
        );
        assert.equal(missingEvt.headers.Authorization, undefined, "missing-identity blocked request must strip Authorization");

        sess.comp1 = { agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" } };
        await hooks.compaction({ sessionID: "comp1", model: { providerID: "opencode", id: "flint-v1.1-free" } });
        assert.equal(sess.comp1.model.providerID, "nvidia", "compaction must preempt unknown-privacy model");

        sess["comp-err"] = { agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" } };
        switchError = new Error("switch failed");
        await assert.rejects(
          () => hooks.compaction({ sessionID: "comp-err", model: { providerID: "opencode", id: "flint-v1.1-free" } }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED",
          "compaction must throw AdmissionBlockedError if switchModel fails on blocked model"
        );
        switchError = null;

        assert.equal(typeof subagentExec, "function", "subagent wrapper must be captured");
        assert.notEqual(subagentExec, origSubagentExec, "subagent execute must be wrapped by plugin");
        await assert.rejects(
          () => subagentExec({ agent: "executor", model: "opencode/flint-v1.1-free", prompt: "do work" }, { sessionID: "pin1" }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );
        assert.equal(subCalled, 0);

        delete al.provider_policies.nvidia;
        delete al.models["nvidia/demo-safe"];
        fs.writeFileSync(path.join(cfg, "workflow", "allowlist.json"), JSON.stringify(al, null, 2), "utf8");
        sess.pin2 = { agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" } };
        await assert.rejects(
          () => hooks.prompt({ sessionID: "pin2", prompt: { text: "hello" } }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevPriv === undefined) delete process.env.OPENCODE_PRIVACY_MODE; else process.env.OPENCODE_PRIVACY_MODE = prevPriv;
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR; else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("52b (F2): clamp agent budget > global ceiling (shipped opencode-fallback.jsonc)", () =>
  withTempDir("ocf-52b-", (tmp) => {
    const repoAllow = JSON.parse(fs.readFileSync(path.join(SRC, "workflow", "allowlist.json"), "utf8"));
    const shipped = cfMod.readFallbackConfig(SRC, null);
    assert.ok(shipped.agents.maestro.max_total_fallback_seconds > 0, "shipped maestro budget must NOT be zeroed");
    assert.ok(shipped.agents.plan.max_total_fallback_seconds > 0, "shipped plan budget must NOT be zeroed");
    assert.ok(shipped.agents.maestro.max_total_fallback_seconds <= shipped.max_total_fallback_seconds, "maestro budget must be <= global ceiling");
    assert.ok(shipped.agents.plan.max_total_fallback_seconds <= shipped.max_total_fallback_seconds, "plan budget must be <= global ceiling");
    const fbM = cfMod.planUnifiedFallback({ currentModel: "opencode/deepseek-v4.1-flash-free", agent: "maestro", fallbackConfig: shipped, allowlist: repoAllow });
    assert.equal(fbM.success, true, "shipped maestro fallback must succeed (got " + fbM.reason + ")");
    const fbP = cfMod.planUnifiedFallback({ currentModel: "opencode/deepseek-v4.1-flash-free", agent: "plan", fallbackConfig: shipped, allowlist: repoAllow });
    assert.equal(fbP.success, true, "shipped plan fallback must succeed (got " + fbP.reason + ")");

    const gDir = path.join(tmp, "52b-g");
    fs.mkdirSync(gDir, { recursive: true });
    fs.writeFileSync(
      path.join(gDir, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        max_fallback_attempts: 5,
        max_total_fallback_seconds: 210,
        timeout_seconds: 60,
        agents: {
          maestro: { max_total_fallback_seconds: 240, max_fallback_attempts: 9, timeout_seconds: 90 },
          badstr: { max_total_fallback_seconds: "240" },
          badzero: { max_total_fallback_seconds: 0 },
          badneg: { max_total_fallback_seconds: -5 },
        },
      }),
      "utf8"
    );
    const syn = cfMod.readFallbackConfig(gDir, null);
    assert.equal(syn.agents.maestro.max_total_fallback_seconds, 210, "240 > global 210 must clamp to 210");
    assert.equal(syn.agents.maestro.max_fallback_attempts, 5, "9 > global 5 must clamp to 5");
    assert.equal(syn.agents.maestro.timeout_seconds, 60, "90 > global 60 must clamp to 60");
    assert.equal(syn.agents.badstr.max_total_fallback_seconds, 0, "string budget must stay fail-closed 0");
    assert.equal(syn.agents.badzero.max_total_fallback_seconds, 0, "zero budget must stay fail-closed 0");
    assert.equal(syn.agents.badneg.max_total_fallback_seconds, 0, "negative budget must stay fail-closed 0");
  }));

test("52c (F3): strict exitCode type check in verification-receipt.js", () => {
  for (const bad of [null, "", false, "0", undefined, 0.5, Number.NaN, {}]) {
    const r = recMod.renderVerificationReceipt({ slug: "f3", diffStat: "1 file", commandsRun: [{ command: "cmd", exitCode: bad }], dbCostUsd: 0 });
    assert.equal(r.allCommandsPassed, false, `exitCode=${JSON.stringify(bad)} must NOT pass`);
    assert.ok(r.markdown.includes("**UNKNOWN**"), `exitCode=${JSON.stringify(bad)} must render UNKNOWN`);
  }
  const ok = recMod.renderVerificationReceipt({ slug: "f3ok", diffStat: "1 file", commandsRun: [{ command: "cmd", exitCode: 0 }], dbCostUsd: 0 });
  assert.equal(ok.allCommandsPassed, true);
  assert.ok(ok.markdown.includes("**PASS**"));
});

test("52d (F4): workspace-snapshot handles staged, commit, git mv, git rm, subdir, mode, baseline untracked & preflight abort", () =>
  withTempDir("ocf-52d-", (tmp) => {
    const repo52 = path.join(tmp, "repo52");
    const sub52 = path.join(repo52, "packages", "app");
    const ext52 = path.join(tmp, "ext52");
    const work52 = path.join(repo52, ".opencode", "work", "demo52");
    fs.mkdirSync(sub52, { recursive: true });
    fs.mkdirSync(ext52, { recursive: true });
    fs.mkdirSync(work52, { recursive: true });
    fs.writeFileSync(path.join(ext52, "keep-ext.txt"), "EXT_SAFE_52", "utf8");
    execFileSync("git", ["-C", repo52, "init"]);
    execFileSync("git", ["-C", repo52, "config", "user.name", "Test"]);
    execFileSync("git", ["-C", repo52, "config", "user.email", "test@example.invalid"]);
    fs.writeFileSync(path.join(repo52, "a.txt"), "A_HEAD", "utf8");
    fs.writeFileSync(path.join(repo52, "b.txt"), "B_HEAD", "utf8");
    fs.writeFileSync(path.join(repo52, "c.txt"), "C_HEAD", "utf8");
    fs.writeFileSync(path.join(repo52, "dirty.txt"), "DIRTY_HEAD", "utf8");
    fs.writeFileSync(path.join(sub52, "sub.txt"), "SUB_HEAD", "utf8");
    execFileSync("git", ["-C", repo52, "add", "."]);
    execFileSync("git", ["-C", repo52, "commit", "-m", "init52"]);
    fs.mkdirSync(path.join(repo52, "node_modules", "x"), { recursive: true });
    fs.writeFileSync(path.join(repo52, "node_modules", "x", "index.js"), "module.exports=1;", "utf8");
    const juncPath = path.join(repo52, "junc52");
    if (process.platform === "win32") {
      fs.symlinkSync(ext52, juncPath, "junction");
    } else {
      fs.symlinkSync(ext52, juncPath);
    }
    try {
      fs.writeFileSync(path.join(repo52, "dirty.txt"), "DIRTY_PRE_PHASE", "utf8");
      fs.writeFileSync(path.join(repo52, "pre-untracked.txt"), "UNTRACKED_PRE_PHASE", "utf8");

      execFileSync("git", ["-C", repo52, "update-index", "--chmod=+x", "a.txt"]);
      const stageBefore = execFileSync("git", ["-C", repo52, "ls-files", "--stage", "--", "a.txt"], { encoding: "utf8" }).trim();
      assert.ok(stageBefore.startsWith("100755 "), "precondition: a.txt index mode must be 100755 (got: " + stageBefore + ")");

      const snap = snapMod.createPhaseSnapshot({ repoDir: sub52, workDir: work52, phaseId: "f4" });
      const headBefore = execFileSync("git", ["-C", repo52, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

      fs.writeFileSync(path.join(repo52, "a.txt"), "A_STAGED_PHASE", "utf8");
      execFileSync("git", ["-C", repo52, "add", "a.txt"]);
      execFileSync("git", ["-C", repo52, "mv", "b.txt", "b-moved.txt"]);
      execFileSync("git", ["-C", repo52, "rm", "c.txt"]);
      fs.writeFileSync(path.join(repo52, "pre-untracked.txt"), "UNTRACKED_PHASE_COMMITTED", "utf8");
      execFileSync("git", ["-C", repo52, "add", "pre-untracked.txt"]);
      fs.writeFileSync(path.join(sub52, "sub.txt"), "SUB_MODIFIED", "utf8");
      fs.writeFileSync(path.join(repo52, "new-phase.txt"), "NEW_PHASE", "utf8");
      execFileSync("git", ["-C", repo52, "add", "packages/app/sub.txt"]);
      execFileSync("git", ["-C", repo52, "commit", "-m", "phase-commit"]);
      fs.writeFileSync(path.join(repo52, "dirty.txt"), "DIRTY_CLOBBERED", "utf8");

      const dirtyMeta = snap.manifest.dirtyTrackedBlobs["dirty.txt"];
      assert.ok(dirtyMeta && dirtyMeta.blob, "dirty.txt blob must exist");
      const blobPath = path.join(snap.snapshotDir, "blobs", dirtyMeta.blob);
      const origBlob = fs.readFileSync(blobPath);
      fs.writeFileSync(blobPath, "CORRUPTED", "utf8");
      assert.throws(() => snapMod.rollbackPhaseSnapshot({ repoDir: sub52, snapshotDir: snap.snapshotDir }));
      assert.equal(fs.readFileSync(path.join(repo52, "dirty.txt"), "utf8"), "DIRTY_CLOBBERED", "preflight abort must not mutate working tree");
      fs.writeFileSync(blobPath, origBlob);

      const manifestPath = path.join(snap.snapshotDir, "manifest.json");
      const origManifestText = fs.readFileSync(manifestPath, "utf8");
      const tamperedManifest = JSON.parse(origManifestText);
      tamperedManifest.trackedFiles = [];
      const headBeforeTamper = execFileSync("git", ["-C", repo52, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
      fs.writeFileSync(manifestPath, JSON.stringify(tamperedManifest, null, 2), "utf8");
      assert.throws(() => snapMod.rollbackPhaseSnapshot({ repoDir: sub52, snapshotDir: snap.snapshotDir }), "tampered manifest must throw during preflight");
      assert.equal(execFileSync("git", ["-C", repo52, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(), headBeforeTamper, "tampered manifest must NOT move HEAD");
      assert.equal(fs.readFileSync(path.join(repo52, "a.txt"), "utf8"), "A_STAGED_PHASE", "tampered manifest must NOT delete or modify a.txt");
      fs.writeFileSync(manifestPath, origManifestText, "utf8");

      const rb = snapMod.rollbackPhaseSnapshot({ repoDir: sub52, snapshotDir: snap.snapshotDir });
      assert.equal(rb.ok, true);
      assert.equal(execFileSync("git", ["-C", repo52, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(), headBefore, "HEAD must restore to snapshot SHA");
      assert.equal(fs.readFileSync(path.join(repo52, "a.txt"), "utf8"), "A_HEAD");
      const stageAfter = execFileSync("git", ["-C", repo52, "ls-files", "--stage", "--", "a.txt"], { encoding: "utf8" }).trim();
      assert.ok(stageAfter.startsWith("100755 "), "rollback must preserve 100755 index mode on a.txt (got: " + stageAfter + ")");
      assert.equal(fs.readFileSync(path.join(repo52, "b.txt"), "utf8"), "B_HEAD");
      assert.equal(fs.existsSync(path.join(repo52, "b-moved.txt")), false, "git mv dest must be removed");
      assert.equal(fs.readFileSync(path.join(repo52, "c.txt"), "utf8"), "C_HEAD", "git rm file must be restored");
      assert.equal(fs.readFileSync(path.join(sub52, "sub.txt"), "utf8"), "SUB_HEAD");
      assert.equal(fs.existsSync(path.join(repo52, "new-phase.txt")), false);
      assert.equal(fs.readFileSync(path.join(repo52, "dirty.txt"), "utf8"), "DIRTY_PRE_PHASE");
      assert.equal(fs.existsSync(path.join(repo52, "pre-untracked.txt")), true, "baseline untracked file committed during phase must NOT be deleted");
      assert.equal(fs.readFileSync(path.join(repo52, "pre-untracked.txt"), "utf8"), "UNTRACKED_PRE_PHASE", "baseline untracked file must restore exact pre-phase bytes");
      assert.equal(fs.readFileSync(path.join(repo52, "node_modules", "x", "index.js"), "utf8"), "module.exports=1;");
      assert.equal(fs.readFileSync(path.join(ext52, "keep-ext.txt"), "utf8"), "EXT_SAFE_52");
    } finally {
      try { fs.unlinkSync(juncPath); } catch {}
    }
  }));

test("52e/52f (F5/F6): missing/corrupt telemetry prints n/a and maestro/build wire installed absolute paths", () =>
  withTempDir("ocf-52ef-", (tmp) => {
    const emptyCfg = path.join(tmp, "52e-empty-cfg");
    fs.mkdirSync(emptyCfg, { recursive: true });
    const out = sfMod.renderLiveStatusFooter({ configRoot: emptyCfg, activeModel: "nvidia/demo", activeSkillsCount: 2, dayUtc: "2026-12-29" });
    assert.equal(out.snapshot.dailyQuota.available, false, "missing telemetry must mark dailyQuota.available=false");
    assert.equal(out.snapshot.dailyQuota.requests, null, "missing telemetry requests must be null, not 0");
    assert.ok(out.footer.includes("quota(2026-12-29): n/a"), "missing telemetry footer must print n/a (got: " + out.footer + ")");

    const corruptCfg = path.join(tmp, "52e-corrupt-cfg");
    fs.mkdirSync(path.join(corruptCfg, "telemetry"), { recursive: true });
    fs.writeFileSync(path.join(corruptCfg, "telemetry", "events.jsonl"), "BROKEN\n", "utf8");
    const outCorrupt = sfMod.renderLiveStatusFooter({ configRoot: corruptCfg, activeModel: "nvidia/demo", activeSkillsCount: 2, dayUtc: "2026-12-29" });
    assert.equal(outCorrupt.snapshot.dailyQuota.available, false, "all-corrupt telemetry must mark dailyQuota.available=false");
    assert.equal(outCorrupt.snapshot.dailyQuota.requests, null, "all-corrupt telemetry requests must be null, not 0");
    assert.ok(outCorrupt.footer.includes("quota(2026-12-29): n/a"), "all-corrupt telemetry footer must print n/a (got: " + outCorrupt.footer + ")");
    assert.ok(!outCorrupt.footer.includes("0 req"), "all-corrupt telemetry footer must NOT print 0 req");

    const maestro = fs.readFileSync(path.join(SRC, "agents", "maestro.md"), "utf8");
    const build = fs.readFileSync(path.join(SRC, "commands", "build.md"), "utf8");
    for (const [name, txt] of [["maestro.md", maestro], ["build.md", build]]) {
      assert.ok(txt.includes("$HOME/.config/opencode/lib/status-footer.js"), `${name} must use installed path for status-footer.js`);
      assert.ok(txt.includes("--work-dir") && txt.includes("--config-root") && txt.includes("--model"), `${name} must pass --work-dir/--config-root/--model`);
      assert.ok(txt.includes("$HOME/.config/opencode/lib/workspace-snapshot.js"), `${name} must wire workspace-snapshot.js`);
      assert.ok(txt.includes("$HOME/.config/opencode/lib/verification-receipt.js"), `${name} must wire verification-receipt.js`);
    }
  }));

test("52g (F7): Cohere Trial cap applied AFTER measured_scores in JS", () => {
  const repoAllow = JSON.parse(fs.readFileSync(path.join(SRC, "workflow", "allowlist.json"), "utf8"));
  const coMeta = repoAllow.models["cohere/north-mini-code-1.0"];
  const coPol = repoAllow.provider_policies.cohere;
  const mScore = plugMod.getModelRoleScore(coMeta, "maestro", coPol);
  assert.ok(mScore <= 69, `cohere/north-mini-code-1.0 maestro score must be capped <= 69 (got ${mScore})`);
  const ranked = Object.entries(repoAllow.models)
    .filter(([, m]) => m.cost_class === "zero_billing")
    .map(([id, m]) => ({ id, s: plugMod.getModelRoleScore(m, "maestro", repoAllow.provider_policies[id.split("/")[0]]) }))
    .sort((a, b) => b.s - a.s);
  const coRank = ranked.findIndex((x) => x.id === "cohere/north-mini-code-1.0");
  assert.ok(coRank >= 5, `cohere/north-mini-code-1.0 must NOT be top-5 for maestro (got rank #${coRank + 1})`);
});

test("52h (F8): hasEgyCue rejects pure MSA words and substring traps", () => {
  const base = {
    en_summary: "Measuring p95 latency prevents slow endpoints from blocking tasks while retry_on_errors separates HTTP 401 and HTTP 402 from transient limits.",
    ar_msa: "\u064a\u062c\u0628 \u0642\u064a\u0627\u0633 \u0627\u0644\u0627\u0633\u062a\u062c\u0627\u0628\u0629 p95 \u0648\u0641\u0635\u0644 HTTP 401 \u0648 HTTP 402 \u0641\u064a retry_on_errors \u0639\u0646 \u0623\u062e\u0637\u0627\u0621 \u0627\u0644\u0634\u0628\u0643\u0629.",
  };
  const msaWithOldCues = benchMod.scoreWritingResponse(JSON.stringify({
    ...base,
    ar_egyptian: "\u064a\u062a\u0648\u0642\u0641 \u0627\u0644\u0645\u0632\u0648\u062f \u0628\u0633\u0631\u0639\u0629 \u0644\u0645\u0627 \u064a\u0638\u0647\u0631 429 \u0641\u064a \u0627\u0644\u062e\u0627\u062f\u0645",
  }));
  assert.equal(msaWithOldCues.score, 88, `pure MSA with old cue words must score 88 (got ${msaWithOldCues.score})`);
  const msaSubstringTrap = benchMod.scoreWritingResponse(JSON.stringify({
    ...base,
    ar_egyptian: "\u0625\u0646 \u0627\u0646\u0634\u063a\u0627\u0644 \u0627\u0644\u062e\u0627\u062f\u0645 \u064a\u0624\u062f\u064a \u0625\u0644\u0649 \u0638\u0647\u0648\u0631 429",
  }));
  assert.equal(msaSubstringTrap.score, 88, `MSA containing substring 'shaghal' inside 'inshighal' must score 88 (got ${msaSubstringTrap.score})`);
  const trueEgy = benchMod.scoreWritingResponse(JSON.stringify({
    ...base,
    ar_egyptian: "\u0627\u0644\u0633\u064a\u0633\u062a\u0645 \u0628\u064a\u062d\u0648\u0644 \u0639\u0644\u0649 \u0637\u0648\u0644 \u0639\u0644\u0634\u0627\u0646 429",
  }));
  assert.equal(trueEgy.score, 100, `genuine Egyptian Arabic must score 100 (got ${trueEgy.score})`);
});

test("52i (F9): collectGitDiffStat includes staged, unstaged, untracked from subdir & UNKNOWN on git error", () =>
  withTempDir("ocf-52i-", (tmp) => {
    const r9 = path.join(tmp, "52i-repo");
    const nonGit = path.join(tmp, "52i-nongit");
    fs.mkdirSync(r9, { recursive: true });
    fs.mkdirSync(nonGit, { recursive: true });
    execFileSync("git", ["-C", r9, "init"]);
    execFileSync("git", ["-C", r9, "config", "user.name", "Test"]);
    execFileSync("git", ["-C", r9, "config", "user.email", "test@example.invalid"]);
    fs.writeFileSync(path.join(r9, "s.txt"), "S0", "utf8");
    fs.writeFileSync(path.join(r9, "u.txt"), "U0", "utf8");
    execFileSync("git", ["-C", r9, "add", "."]);
    execFileSync("git", ["-C", r9, "commit", "-m", "c0"]);

    const cleanRec = recMod.renderVerificationReceipt({ slug: "clean", repoDir: r9, dbCostUsd: 0 });
    assert.ok(cleanRec.markdown.includes("(clean working tree / no diff)"));

    fs.writeFileSync(path.join(r9, "s.txt"), "S1_STAGED", "utf8");
    execFileSync("git", ["-C", r9, "add", "s.txt"]);
    fs.writeFileSync(path.join(r9, "u.txt"), "U1_UNSTAGED", "utf8");
    fs.writeFileSync(path.join(r9, "new-untracked.txt"), "NT", "utf8");
    const mixRec = recMod.renderVerificationReceipt({ slug: "mix", repoDir: r9, dbCostUsd: 0 });
    assert.ok(mixRec.markdown.includes("s.txt"), "staged file s.txt must appear");
    assert.ok(mixRec.markdown.includes("u.txt"), "unstaged file u.txt must appear");
    assert.ok(mixRec.markdown.includes("new-untracked.txt"), "untracked file must appear");

    const subNested = path.join(r9, "sub", "nested");
    fs.mkdirSync(subNested, { recursive: true });
    const subDiff = recMod.collectGitDiffStat(subNested);
    assert.equal(subDiff.ok, true, "collectGitDiffStat from subdir must succeed");
    assert.ok(subDiff.stat.includes("new-untracked.txt"), "collectGitDiffStat from subdir must include root untracked file (got: " + subDiff.stat + ")");

    const errRec = recMod.renderVerificationReceipt({ slug: "err", repoDir: nonGit, dbCostUsd: 0 });
    assert.ok(errRec.markdown.includes("UNKNOWN"), "non-git dir must print UNKNOWN, not clean");
    assert.ok(!errRec.markdown.includes("(clean working tree / no diff)"), "non-git dir must NOT claim clean");
  }));

test("52j: cross-instance duplicate step telemetry & single route_admission_blocked log", () =>
  withTempDir("ocf-52j-", async (tmp) => {
    const cfg = path.join(tmp, "52j-cfg");
    const projA = path.join(tmp, "52j-proj-a");
    const projB = path.join(tmp, "52j-proj-b");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(projA, { recursive: true });
    fs.mkdirSync(projB, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    const al = {
      schema_version: 1,
      forbidden_runtime_prefixes: [],
      excluded_broken_models: {},
      presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
      provider_policies: {
        opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
        nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
      },
      models: {
        "opencode/flint-v1.1-free": { cost_class: "zero_billing", tier: 1, family: "flint", efficiency: "high", role_scores: { maestro: 82, executor: 84, auditor: 80 } },
        "nvidia/demo-safe": { cost_class: "zero_billing", tier: 1, family: "nv", efficiency: "high", role_scores: { maestro: 80, executor: 80, auditor: 80 } },
      },
    };
    fs.writeFileSync(path.join(cfg, "workflow", "allowlist.json"), JSON.stringify(al, null, 2), "utf8");
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 60,
        timeout_seconds: 30,
        max_fallback_attempts: 4,
        max_total_fallback_seconds: 30,
        retry_on_errors: [429],
        fallback_models: ["nvidia/demo-safe"],
      }),
      "utf8"
    );

    const prevPriv = process.env.OPENCODE_PRIVACY_MODE;
    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_PRIVACY_MODE = "true";
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const listeners = [];
    const broadcast = (ev) => { for (const fn of listeners) fn(ev); };
    const hooksA = {};
    const sess = {
      "dup-s1": { agent: "maestro", model: { providerID: "nvidia", id: "demo-safe" } },
      "blk-s1": { agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" } },
    };
    const makeCtx = (proj, outHooks) => ({
      location: { directory: proj },
      session: {
        hook: async (n, fn) => { outHooks[n] = fn; return { dispose() {} }; },
        get: async ({ sessionID }) => sess[sessionID] || null,
        switchModel: async ({ sessionID, model }) => { sess[sessionID].model = model; },
        prompt: async () => {},
      },
      event: {
        subscribe: async function* ({ signal } = {}) {
          const q = [];
          let wake = null;
          listeners.push((ev) => { q.push(ev); if (wake) { const f = wake; wake = null; f(); } });
          while (!signal || !signal.aborted) {
            if (q.length > 0) yield q.shift();
            else await new Promise((r) => {
              wake = r;
              if (signal) signal.addEventListener("abort", r, { once: true });
            });
          }
        },
      },
    });

    try {
      const iso = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=52j");
      const telMod = await import(pathToFileURL(path.join(cfg, "lib", "telemetry.js")).href + "?t=52j");
      const dispA = await iso.default.setup(makeCtx(projA, hooksA));
      const dispB = await iso.default.setup(makeCtx(projB, {}));
      try {
        await new Promise((r) => setTimeout(r, 40));
        broadcast({ type: "session.step.started", data: { sessionID: "dup-s1", agent: "maestro", assistantMessageID: "msg-dup-1", model: { providerID: "nvidia", id: "demo-safe" } } });
        broadcast({ type: "session.step.ended", data: { sessionID: "dup-s1", assistantMessageID: "msg-dup-1", tokens: { input: 12, output: 34, total: 46 } } });
        await new Promise((r) => setTimeout(r, 150));
        const day1 = telMod.readTelemetryEventsForDay(cfg);
        const stepEvts = day1.events.filter((e) => e.event === "session_step_completed" && e.correlation && e.correlation.sessionID === "dup-s1");
        assert.equal(stepEvts.length, 1, "two concurrent instances must emit ONLY 1 session_step_completed (got " + stepEvts.length + ")");
        const q = telMod.summarizeDailyQuotaUsage(day1.events, { coverageComplete: day1.coverageComplete });
        assert.equal(q.totals.estimatedTokens, 46, "cross-instance dedup must preserve estimatedTokens=46 (got " + q.totals.estimatedTokens + ")");

        delete al.provider_policies.nvidia;
        delete al.models["nvidia/demo-safe"];
        fs.writeFileSync(path.join(cfg, "workflow", "allowlist.json"), JSON.stringify(al, null, 2), "utf8");
        await assert.rejects(
          () => hooksA.prompt({ sessionID: "blk-s1", prompt: { text: "hello" } }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );
        const day2 = telMod.readTelemetryEventsForDay(cfg);
        const blkEvts = day2.events.filter((e) => e.event === "route_admission_blocked" && e.correlation && e.correlation.sessionID === "blk-s1");
        assert.equal(blkEvts.length, 1, "blocked prompt_static must log ONLY 1 route_admission_blocked event (got " + blkEvts.length + ")");
      } finally {
        await disposePlugin(dispA);
        await disposePlugin(dispB);
      }
    } finally {
      if (prevPriv === undefined) delete process.env.OPENCODE_PRIVACY_MODE; else process.env.OPENCODE_PRIVACY_MODE = prevPriv;
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR; else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));
