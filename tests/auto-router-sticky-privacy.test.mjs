import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cfMod = await import(pathToFileURL(path.join(SRC, "lib", "cooldown-fallback.js")).href);
const srMod = await import(pathToFileURL(path.join(SRC, "lib", "skill-router.js")).href);
const pluginMod = await import(pathToFileURL(path.join(SRC, "plugins", "factory-auto-router.js")).href);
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

function makeEventBus() {
  const subs = [];
  return {
    broadcast(ev) {
      for (const s of subs) s.push(ev);
    },
    subscribe() {
      const q = [];
      let wake = null;
      const push = (ev) => {
        q.push(ev);
        if (wake) {
          const f = wake;
          wake = null;
          f();
        }
      };
      subs.push({ push });
      return async function* ({ signal } = {}) {
        while (!signal || !signal.aborted) {
          if (q.length > 0) {
            yield q.shift();
          } else {
            await new Promise((resolve) => {
              wake = resolve;
              if (signal) signal.addEventListener("abort", resolve, { once: true });
            });
          }
        }
      };
    },
  };
}

test("47a: autoSessions stays sticky after real fallback", () =>
  withTempDir("ocf-47a-", async (tmp) => {
    const cfgDir = path.join(tmp, "47a-cfg");
    const projDir = path.join(tmp, "47a-proj");
    fs.mkdirSync(path.join(cfgDir, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfgDir, "plugins"), { recursive: true });
    fs.mkdirSync(projDir, { recursive: true });
    fs.writeFileSync(
      path.join(cfgDir, "workflow", "allowlist.json"),
      JSON.stringify(
        {
          schema_version: 1,
          forbidden_runtime_prefixes: [],
          excluded_broken_models: {},
          presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
          provider_policies: {
            opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
          },
          models: {
            "opencode/flint-v1.1-free": { cost_class: "zero_billing", tier: 1, family: "flint", efficiency: "high", role_scores: { maestro: 90, executor: 92, auditor: 88 } },
            "opencode/iceman-free": { cost_class: "zero_billing", tier: 1, family: "iceman", efficiency: "high", role_scores: { maestro: 82, executor: 84, auditor: 82 } },
            "opencode/hy4-flash-free": { cost_class: "zero_billing", tier: 1, family: "hy", efficiency: "high", role_scores: { maestro: 70, executor: 70, auditor: 70 } },
          },
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(cfgDir, "opencode-fallback.jsonc"),
      JSON.stringify(
        {
          enabled: true,
          active_preset: "strict-free-no-copilot",
          cooldown_seconds: 120,
          timeout_seconds: 30,
          max_fallback_attempts: 4,
          max_total_fallback_seconds: 30,
          retry_on_errors: [429, 503],
          fallback_models: ["opencode/iceman-free", "opencode/flint-v1.1-free"],
        },
        null,
        2
      ),
      "utf8"
    );
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfgDir, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfgDir, "lib"), { recursive: true });

    const prevCfgEnv = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfgDir;
    const hooks = {};
    const switched = [];
    const sess = {
      "s-auto": { agent: "executor", model: { providerID: "opencode", id: "auto" } },
      "s-manual": { agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" } },
    };
    const bus = makeEventBus();
    const isoMod = await import(pathToFileURL(path.join(cfgDir, "plugins", "factory-auto-router.js")).href + "?t=47a");
    const disp = await isoMod.default.setup({
      location: { directory: projDir },
      session: {
        hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
        get: async ({ sessionID }) => sess[sessionID] || null,
        switchModel: async ({ sessionID, model }) => {
          switched.push({ sessionID, model });
          if (sess[sessionID]) sess[sessionID].model = model;
        },
        prompt: async () => {},
      },
      provider: {
        transform: async (fn) => {
          const mMap = new Map([
            ["flint-v1.1-free", { id: "flint-v1.1-free", variants: [{ id: "low" }, { id: "medium" }, { id: "high" }] }],
            ["iceman-free", { id: "iceman-free", variants: [{ id: "low" }, { id: "medium" }, { id: "high" }] }],
            ["hy4-flash-free", { id: "hy4-flash-free", variants: [{ id: "low" }, { id: "medium" }, { id: "high" }] }],
          ]);
          fn({
            list: () => [{ provider: { id: "opencode" }, models: mMap }],
            get: () => ({ models: mMap }),
            models: { set: () => {} },
          });
          return { dispose() {} };
        },
      },
      event: { subscribe: bus.subscribe() },
    });
    try {
      await hooks.prompt({ sessionID: "s-auto", prompt: { text: "implement step 1" } });
      assert.equal(sess["s-auto"].model.id, "flint-v1.1-free", "47a: initial auto route should pick flint-v1.1-free");

      const swBeforeFb = switched.length;
      await hooks.retry({
        sessionID: "s-auto",
        agent: "executor",
        model: { providerID: "opencode", id: "flint-v1.1-free" },
        error: { status: 429, message: "rate limit" },
      });
      bus.broadcast({
        type: "session.execution.failed",
        data: { sessionID: "s-auto", agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" }, error: { status: 429, message: "rate limit" } },
      });
      await new Promise((r) => setTimeout(r, 150));
      assert.ok(switched.length > swBeforeFb, "47a: fallback should switchModel");
      assert.equal(sess["s-auto"].model.id, "iceman-free", "47a: fallback should land on iceman-free");

      const logPath47a = path.join(cfgDir, "telemetry", "events.jsonl");
      const countAutoRoutes = () => {
        if (!fs.existsSync(logPath47a)) return 0;
        return fs.readFileSync(logPath47a, "utf8").split(/\r?\n/).filter((l) => {
          if (!l.trim()) return false;
          try { return JSON.parse(l).event === "auto_route"; } catch { return false; }
        }).length;
      };
      const autoRoutesBeforeNext = countAutoRoutes();
      const swBeforeNext = switched.length;
      await hooks.prompt({ sessionID: "s-auto", prompt: { text: "continue step 2" } });
      assert.ok(switched.length > swBeforeNext, "47a: auto session must stay sticky and call switchModel via auto routing after fallback");
      assert.ok(countAutoRoutes() > autoRoutesBeforeNext, "47a: sticky auto session must emit an auto_route event on the next prompt");

      sess["s-auto"].model = { providerID: "opencode", id: "hy4-flash-free", variant: "medium" };
      const autoRoutesBeforeExit = countAutoRoutes();
      const swBeforeExit = switched.length;
      await hooks.prompt({ sessionID: "s-auto", prompt: { text: "hi" } });
      assert.equal(switched.length, swBeforeExit, "47a: manual switch to unrelated model must exit sticky auto mode");
      assert.equal(sess["s-auto"].model.id, "hy4-flash-free", "47a: manual switch must stay on hy4-flash-free");
      assert.equal(countAutoRoutes(), autoRoutesBeforeExit, "47a: exited session must not emit auto_route");

      await hooks.retry({
        sessionID: "s-manual",
        agent: "executor",
        model: { providerID: "opencode", id: "flint-v1.1-free" },
        error: { status: 429, message: "rate limit" },
      });
      bus.broadcast({
        type: "session.execution.failed",
        data: { sessionID: "s-manual", agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" }, error: { status: 429, message: "rate limit" } },
      });
      await new Promise((r) => setTimeout(r, 150));
      const autoRoutesBeforeManNext = countAutoRoutes();
      const swBeforeManNext = switched.length;
      await hooks.prompt({ sessionID: "s-manual", prompt: { text: "hi" } });
      assert.equal(switched.length, swBeforeManNext, "47a: non-auto session fallback must NOT enroll into sticky auto mode");
      assert.equal(countAutoRoutes(), autoRoutesBeforeManNext, "47a: non-auto session must not emit auto_route after fallback");
    } finally {
      await disposePlugin(disp);
      if (prevCfgEnv === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfgEnv;
    }
  }));

test("47c: hasEgyCue Egyptian Arabic alternation regex", () => {
  const baseObj = {
    en_summary: "Measuring p95 latency prevents slow endpoints from blocking tasks while retry_on_errors separates HTTP 401 and HTTP 402 from transient limits.",
    ar_msa: "\u064a\u062c\u0628 \u0642\u064a\u0627\u0633 \u0627\u0644\u0627\u0633\u062a\u062c\u0627\u0628\u0629 p95 \u0648\u0641\u0635\u0644 HTTP 401 \u0648 HTTP 402 \u0641\u064a retry_on_errors \u0639\u0646 \u0623\u062e\u0637\u0627\u0621 \u0627\u0644\u0634\u0628\u0643\u0629.",
  };
  const msaOnly = benchMod.scoreWritingResponse(
    JSON.stringify({
      ...baseObj,
      ar_egyptian: "\u0639\u0646\u062f \u062d\u062f\u0648\u062b \u062e\u0637\u0623 429 \u064a\u0642\u0648\u0645 \u0627\u0644\u0646\u0638\u0627\u0645 \u0628\u0627\u0644\u062a\u0628\u062f\u064a\u0644 \u0625\u0644\u0649 \u062e\u0627\u062f\u0645 \u0622\u062e\u0631",
    })
  );
  assert.equal(msaOnly.score, 88, `47c: pure MSA in ar_egyptian must score 88, got ${msaOnly.score}`);

  const egyText = benchMod.scoreWritingResponse(
    JSON.stringify({
      ...baseObj,
      ar_egyptian: "\u0627\u0644\u0633\u064a\u0633\u062a\u0645 \u0628\u064a\u062d\u0648\u0644 \u0628\u0633\u0631\u0639\u0629 \u0644\u0645\u0627 \u064a\u0631\u062c\u0639 429 \u0639\u0644\u0634\u0627\u0646 \u0627\u0644\u0634\u063a\u0644 \u0645\u0627 \u064a\u0642\u0641\u0634",
    })
  );
  assert.equal(egyText.score, 100, `47c: genuine Egyptian Arabic must score 100, got ${egyText.score}`);
});

test("47d: selectOptimalRoute does NOT pick cohere as default primary", () => {
  const repoAllow = JSON.parse(fs.readFileSync(path.join(SRC, "workflow", "allowlist.json"), "utf8"));
  for (const agent of ["maestro", "executor", "auditor"]) {
    const r = pluginMod.selectOptimalRoute({
      agent,
      promptText: "design and implement module",
      fileCount: 2,
      allowlist: repoAllow,
      activePreset: "strict-free-no-copilot",
      env: {},
    });
    assert.notEqual(r.providerID, "cohere", `47d: primary route for ${agent} must not default to cohere Trial key (got ${r.baseId})`);
  }
});

test("53a: /private per-session toggle keeps sibling normal session unaffected", () =>
  withTempDir("ocf-53a-", async (tmp) => {
    const cfg = path.join(tmp, "53a-cfg");
    const proj = path.join(tmp, "53a-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify(
        {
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
        },
        null,
        2
      ),
      "utf8"
    );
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
    delete process.env.OPENCODE_PRIVACY_MODE;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const hooks = {};
    const sess = {
      norm1: { agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" } },
      priv1: { agent: "executor", model: { providerID: "opencode", id: "flint-v1.1-free" } },
    };
    let subagentExec = null;
    let subCalled = 0;
    try {
      const iso = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=53a");
      const disp = await iso.default.setup({
        location: { directory: proj },
        session: {
          hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => { sess[sessionID].model = model; },
          prompt: async () => {},
        },
        tool: {
          transform: async (fn) => {
            const toolRec = { id: "subagent", name: "subagent", execute: async () => { subCalled++; return "ok"; } };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subagentExec = toolRec.execute;
            return { dispose() {} };
          },
        },
      });
      try {
        await hooks.prompt({ sessionID: "norm1", prompt: { text: "regular task" } });
        assert.equal(sess.norm1.model.providerID, "opencode");
        hooks["model.request"]({ sessionID: "norm1", providerID: "opencode", model: { providerID: "opencode", id: "flint-v1.1-free" }, headers: {} });

        await hooks.prompt({ sessionID: "priv1", prompt: { text: "/private check secret auth" } });
        assert.equal(sess.priv1.model.providerID, "nvidia", "/private session must preempt opencode to privacy-safe nvidia");
        assert.throws(
          () => hooks["model.request"]({ sessionID: "priv1", providerID: "opencode", model: { providerID: "opencode", id: "flint-v1.1-free" }, headers: { Authorization: "Bearer x" } }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );
        await assert.rejects(
          () => subagentExec({ agent: "executor", model: "opencode/flint-v1.1-free", prompt: "work" }, { sessionID: "priv1" }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );
        assert.equal(subCalled, 0);

        hooks["model.request"]({ sessionID: "norm1", providerID: "opencode", model: { providerID: "opencode", id: "flint-v1.1-free" }, headers: {} });

        sess.priv1.model = { providerID: "opencode", id: "flint-v1.1-free" };
        await hooks.prompt({ sessionID: "priv1", prompt: { text: "/private off" } });
        assert.equal(sess.priv1.model.providerID, "opencode");
        hooks["model.request"]({ sessionID: "priv1", providerID: "opencode", model: { providerID: "opencode", id: "flint-v1.1-free" }, headers: {} });
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevPriv === undefined) delete process.env.OPENCODE_PRIVACY_MODE; else process.env.OPENCODE_PRIVACY_MODE = prevPriv;
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR; else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("53b: 17 bundled skills, private-mode opt-in, grilling for maestro, guards auditor-only", () => {
  const skillsDir = path.join(SRC, "skills");
  const expectedBundled = [
    "concise-output", "systematic-debugging", "strict-verification", "arabic-web-design-media",
    "caveman-mode", "private-mode", "grilling", "clean-code-guard", "test-guard", "docs-guard", "ponytail",
    "anthropic-hillclimb", "design-hillclimb", "rtk", "caveman", "graphify", "superpowers",
  ];
  for (const name of expectedBundled) {
    const p = path.join(skillsDir, name, "SKILL.md");
    assert.ok(fs.existsSync(p), `missing bundled skill: ${name}`);
    const raw = fs.readFileSync(p, "utf8");
    const fm = srMod.parseFrontmatter(raw);
    assert.equal(fm.name, name, `frontmatter name mismatch for ${name}`);
    assert.ok(fm.description.length >= 15, `missing description for ${name}`);
    assert.ok(!/C:\\Users\\|D:\\Projects\\/i.test(raw), `hardcoded personal path found in bundled skill: ${name}`);
  }
  assert.ok(fs.existsSync(path.join(SRC, "commands", "private.md")), "commands/private.md must exist");

  const scanned = srMod.scanSkillsDirectory([{ path: skillsDir, source: "bundled" }]);
  const normSel = srMod.selectSkillsForTask({ role: "executor", taskText: "build a feature module", installedSkills: scanned, env: {} });
  assert.ok(!normSel.recommended.some((s) => s.name === "private-mode"), "private-mode must be opt-in only");
  assert.ok(normSel.skipped.some((s) => s.name === "private-mode" && s.reason === "opt_in_required"));

  const privSel = srMod.selectSkillsForTask({ role: "executor", taskText: "/private implement auth token", installedSkills: scanned, env: {} });
  assert.ok(privSel.recommended.some((s) => s.name === "private-mode"), "/private must activate private-mode skill");

  const mPlan = srMod.selectSkillsForTask({ role: "maestro", taskText: "plan architecture with unclear requirements", installedSkills: scanned, env: {} });
  assert.ok(mPlan.recommended.some((s) => s.name === "grilling"), "maestro planning must select grilling");

  const execNoGuards = srMod.selectSkillsForTask({ role: "executor", taskText: "review audit diff test doc", installedSkills: scanned, env: {} });
  for (const g of ["clean-code-guard", "test-guard", "docs-guard"]) {
    assert.ok(!execNoGuards.recommended.some((s) => s.name === g), `${g} must stay auditor-only`);
  }
  const audGuards = srMod.selectSkillsForTask({ role: "auditor", taskText: "review code diff and test suite docs", installedSkills: scanned, env: {} });
  assert.ok(audGuards.recommended.some((s) => s.name === "clean-code-guard"));
});

test("53d: zero-card free gateways enforce normal vs privacy parity and aihubmix/modelscope stay excluded in JS", () => {
  const al = JSON.parse(fs.readFileSync(path.join(SRC, "workflow", "allowlist.json"), "utf8"));
  for (const prov of ["orcarouter", "unorouter"]) {
    const norm = cfMod.evaluateProviderAdmission(al, prov, { env: {}, checkEnv: true });
    assert.equal(norm.status, "Admitted", `${prov} must be Admitted in normal mode`);
    const priv = cfMod.evaluateProviderAdmission(al, prov, { env: { OPENCODE_PRIVACY_MODE: "true" }, checkEnv: true });
    assert.notEqual(priv.status, "Admitted", `${prov} (trains_on_data=unknown) must be blocked in /private mode`);
  }
  const ahNorm = cfMod.evaluateProviderAdmission(al, "aihubmix", { env: {}, checkEnv: true });
  assert.notEqual(ahNorm.status, "Admitted", "aihubmix must be excluded in normal mode (10-try recharge paywall)");
  const ahPriv = cfMod.evaluateProviderAdmission(al, "aihubmix", { env: { OPENCODE_PRIVACY_MODE: "true" }, checkEnv: true });
  assert.notEqual(ahPriv.status, "Admitted", "aihubmix must be blocked in /private mode");
  const msNorm = cfMod.evaluateProviderAdmission(al, "modelscope", { env: {}, checkEnv: true });
  assert.notEqual(msNorm.status, "Admitted", "modelscope must be excluded in normal mode (Mainland China KYC)");
  const msPriv = cfMod.evaluateProviderAdmission(al, "modelscope", { env: { OPENCODE_PRIVACY_MODE: "true" }, checkEnv: true });
  assert.notEqual(msPriv.status, "Admitted", "modelscope must be blocked in /private mode");
});

test("53e: v2.7.0 opencode/auto schema, sticky restore, agent-switch guard, expanded /private & multi-instance race", () =>
  withTempDir("ocf-53e-", async (tmp) => {
    const cfg = path.join(tmp, "53e-cfg");
    const proj = path.join(tmp, "53e-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify(
        {
          schema_version: 1,
          forbidden_runtime_prefixes: [],
          excluded_broken_models: {},
          presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
          provider_policies: {
            opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
          },
          models: {
            "opencode/flint-v1.1-free": { cost_class: "zero_billing", tier: 1, family: "flint", efficiency: "high", role_scores: { maestro: 82, executor: 88, auditor: 80 } },
            "opencode/iceman-free": { cost_class: "zero_billing", tier: 1, family: "iceman", efficiency: "high", role_scores: { maestro: 80, executor: 70, auditor: 84 } },
          },
        },
        null,
        2
      ),
      "utf8"
    );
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
        fallback_models: ["opencode/iceman-free"],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const hooks = {};
    let emittedAuto = null;
    const sess = { "auto-keep": { agent: "executor", model: { providerID: "opencode", id: "auto" } } };
    const bus = makeEventBus();
    try {
      const iso = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=53e");
      const disp = await iso.default.setup({
        location: { directory: proj },
        provider: {
          transform: async (fn) => {
            const sample = {
              id: "deepseek-v4.1-flash-free",
              modelID: "deepseek-v4.1-flash-free",
              providerID: "opencode",
              cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
              variants: [{ id: "low" }, { id: "high" }],
            };
            const flint = { id: "flint-v1.1-free", modelID: "flint-v1.1-free", providerID: "opencode", cost: [{ input: 0, output: 0 }], variants: [{ id: "low" }, { id: "medium" }, { id: "high" }] };
            const iceman = { id: "iceman-free", modelID: "iceman-free", providerID: "opencode", cost: [{ input: 0, output: 0 }], variants: [{ id: "low" }, { id: "medium" }, { id: "high" }] };
            const mMap = new Map([["deepseek-v4.1-flash-free", sample], ["flint-v1.1-free", flint], ["iceman-free", iceman]]);
            fn({
              list: () => [{ provider: { id: "opencode" }, models: mMap }],
              get: () => ({ models: mMap }),
              models: { set: (_pid, arr) => { emittedAuto = arr.find((x) => x.id === "auto") || null; } },
            });
            return { dispose() {} };
          },
        },
        session: {
          hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => { sess[sessionID].model = model; },
          prompt: async () => {},
        },
        event: { subscribe: bus.subscribe() },
      });
      try {
        assert.ok(emittedAuto, "provider.transform must emit opencode/auto");
        assert.equal(emittedAuto.id, "auto");
        assert.equal(emittedAuto.modelID, "auto", "v2.7.0 requires modelID='auto'");
        assert.equal(emittedAuto.providerID, "opencode");
        assert.ok(Array.isArray(emittedAuto.cost) && emittedAuto.cost.length > 0, "v2.7.0 requires non-empty zero-cost array");
        assert.equal(Number(emittedAuto.cost[0].input), 0);
        assert.equal(Number(emittedAuto.cost[0].output), 0);

        await hooks.prompt({ sessionID: "auto-keep", prompt: { text: "implement module" } });
        assert.equal(sess["auto-keep"].model.id, "flint-v1.1-free");

        bus.broadcast({ type: "session.execution.succeeded", data: { sessionID: "auto-keep" } });
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(sess["auto-keep"].model.providerID, "opencode");
        assert.equal(sess["auto-keep"].model.id, "auto", "session.execution.succeeded must restore opencode/auto badge");

        await hooks.prompt({ sessionID: "auto-keep", prompt: { text: "implement module 2" } });
        assert.equal(sess["auto-keep"].model.id, "flint-v1.1-free");
        bus.broadcast({ type: "session.idle", data: { sessionID: "auto-keep" } });
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(sess["auto-keep"].model.id, "auto", "session.idle must restore opencode/auto badge");

        await hooks.prompt({ sessionID: "auto-keep", prompt: { text: "implement module 3" } });
        assert.equal(sess["auto-keep"].model.id, "flint-v1.1-free");
        bus.broadcast({ type: "session.execution.interrupted", data: { sessionID: "auto-keep" } });
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(sess["auto-keep"].model.id, "auto", "session.execution.interrupted must restore opencode/auto badge");

        bus.broadcast({ type: "session.model.selected", data: { sessionID: "auto-agent", model: { providerID: "opencode", id: "auto" } } });
        sess["auto-agent"] = { agent: "maestro", model: { providerID: "opencode", id: "iceman-free" } };
        bus.broadcast({ type: "session.agent.selected", data: { sessionID: "auto-agent", agent: "maestro" } });
        bus.broadcast({
          type: "session.model.selected",
          data: {
            sessionID: "auto-agent",
            model: { providerID: "opencode", id: "iceman-free" },
            previous: { providerID: "opencode", id: "auto" },
          },
        });
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(sess["auto-agent"].model.id, "auto", "agent-switch overwrite must restore opencode/auto");
        await hooks.prompt({ sessionID: "auto-agent", prompt: { text: "plan feature" } });
        assert.equal(sess["auto-agent"].model.id, "flint-v1.1-free", "prompt after agent-switch overwrite must still auto-route");

        bus.broadcast({ type: "session.model.selected", data: { sessionID: "auto-keep", model: { providerID: "opencode", id: "auto" } } });
        sess["auto-keep"].model = { providerID: "opencode", id: "iceman-free", variant: "medium" };
        bus.broadcast({
          type: "session.model.selected",
          data: {
            sessionID: "auto-keep",
            model: { providerID: "opencode", id: "iceman-free" },
            previous: { providerID: "opencode", id: "auto" },
          },
        });
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(sess["auto-keep"].model.id, "iceman-free", "manual switch without agent switch must not restore auto");
        await hooks.prompt({ sessionID: "auto-keep", prompt: { text: "hi" } });
        bus.broadcast({ type: "session.execution.succeeded", data: { sessionID: "auto-keep" } });
        bus.broadcast({ type: "session.idle", data: { sessionID: "auto-keep" } });
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(sess["auto-keep"].model.id, "iceman-free", "manual switch must stay exited from auto mode after terminal events");

        sess["priv-tpl"] = { agent: "executor", model: { providerID: "opencode", id: "iceman-free" } };
        await assert.rejects(
          () =>
            hooks.prompt({
              sessionID: "priv-tpl",
              prompt: { text: "# `/private` \u2014 Per-Session Privacy Mode\n\nMode request: ``\n" },
            }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED",
          "expanded /private template must enable privacy mode and block trains_on_data=unknown"
        );
        await hooks.prompt({
          sessionID: "priv-tpl",
          prompt: { text: "# `/private` \u2014 Per-Session Privacy Mode\n\nMode request: `off`\n" },
        });
        const logPath53e = path.join(cfg, "factory-auto-router.log");
        assert.ok(fs.existsSync(logPath53e), "router log must record privacy_mode_toggled events");
        const privEvents = fs
          .readFileSync(logPath53e, "utf8")
          .split(/\r?\n/)
          .filter(Boolean)
          .map((l) => { try { return JSON.parse(l); } catch { return null; } })
          .filter((e) => e && e.event === "privacy_mode_toggled" && e.sessionID === "priv-tpl");
        assert.equal(privEvents.length, 2, "expected on + off privacy_mode_toggled events from expanded template");
        assert.equal(privEvents[0].enabled, true);
        assert.equal(privEvents[1].enabled, false);
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR; else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }

    // 6. Multi-instance broadcast race (incident ses_d3e526fcdffebqUTXgVYGeWT7u)
    const mCfg = path.join(tmp, "53e-multi-cfg");
    const projA = path.join(tmp, "53e-proj-a");
    const projB = path.join(tmp, "53e-proj-b");
    fs.mkdirSync(path.join(mCfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(mCfg, "plugins"), { recursive: true });
    fs.mkdirSync(projA, { recursive: true });
    fs.mkdirSync(projB, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(mCfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(mCfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(mCfg, "workflow", "allowlist.json"),
      JSON.stringify(
        {
          schema_version: 1,
          forbidden_runtime_prefixes: [],
          excluded_broken_models: {},
          presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
          provider_policies: {
            opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
            nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
          },
          models: {
            "opencode/flint-v1.1-free": { cost_class: "zero_billing", tier: 1, family: "flint", efficiency: "high", role_scores: { maestro: 82, executor: 88, auditor: 80 } },
            "nvidia/nvidia/nemotron-3-ultra-550b-a55b": { cost_class: "zero_billing", tier: 1, family: "nemotron", efficiency: "high", role_scores: { maestro: 93, executor: 88, auditor: 94 } },
          },
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(mCfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 60,
        timeout_seconds: 30,
        max_fallback_attempts: 2,
        max_total_fallback_seconds: 30,
        retry_on_errors: [429],
        fallback_models: ["nvidia/nvidia/nemotron-3-ultra-550b-a55b"],
      }),
      "utf8"
    );

    const prevCfgM = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = mCfg;
    const multiSess = { "multi-priv": { agent: "build", model: { providerID: "opencode", id: "auto" } } };
    const multiRestoreCalls = [];
    const mBus = makeEventBus();
    const makeInst = async (mod, dir) => {
      const hInst = {};
      const d = await mod.default.setup({
        location: { directory: dir },
        provider: {
          transform: async (fn) => {
            const ocMap = new Map([["flint-v1.1-free", { id: "flint-v1.1-free", modelID: "flint-v1.1-free", providerID: "opencode", cost: [{ input: 0, output: 0 }], variants: [{ id: "low" }, { id: "medium" }] }]]);
            const nvMap = new Map([["nvidia/nemotron-3-ultra-550b-a55b", { id: "nvidia/nemotron-3-ultra-550b-a55b", modelID: "nvidia/nemotron-3-ultra-550b-a55b", providerID: "nvidia", cost: [{ input: 0, output: 0 }], variants: [{ id: "low" }, { id: "medium" }, { id: "high" }] }]]);
            fn({
              list: () => [{ provider: { id: "opencode" }, models: ocMap }, { provider: { id: "nvidia" }, models: nvMap }],
              get: (pid) => (pid === "opencode" ? { models: ocMap } : { models: nvMap }),
              models: { set: () => {} },
            });
            return { dispose() {} };
          },
        },
        session: {
          hook: async (n, fn) => { hInst[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => multiSess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => {
            if (model && model.providerID === "opencode" && model.id === "auto") multiRestoreCalls.push(dir);
            multiSess[sessionID].model = model;
          },
          prompt: async () => {},
        },
        event: { subscribe: mBus.subscribe() },
      });
      return { hooks: hInst, dispose: d };
    };
    try {
      const modM = await import(pathToFileURL(path.join(mCfg, "plugins", "factory-auto-router.js")).href + "?t=53e-multi");
      const instA = await makeInst(modM, projA);
      const instB = await makeInst(modM, projB);
      try {
        mBus.broadcast({ type: "session.agent.selected", data: { sessionID: "multi-priv", agent: "build" } });
        mBus.broadcast({ type: "session.model.selected", data: { sessionID: "multi-priv", model: { providerID: "opencode", id: "auto" } } });
        await new Promise((r) => setTimeout(r, 30));

        await instA.hooks.prompt({
          sessionID: "multi-priv",
          prompt: { text: "# `/private` \u2014 Per-Session Privacy Mode\n\nMode request: `on`\n" },
        });
        assert.equal(multiSess["multi-priv"].model.providerID, "nvidia");
        mBus.broadcast({
          type: "session.model.selected",
          data: {
            sessionID: "multi-priv",
            model: { providerID: "nvidia", id: "nvidia/nemotron-3-ultra-550b-a55b" },
            previous: { providerID: "opencode", id: "auto" },
          },
        });
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(multiSess["multi-priv"].model.providerID, "nvidia", "sibling instance must NOT revert plugin-routed nvidia model back to opencode/auto");

        mBus.broadcast({ type: "session.execution.succeeded", data: { sessionID: "multi-priv" } });
        await new Promise((r) => setTimeout(r, 60));
        assert.equal(multiSess["multi-priv"].model.id, "auto", "session.execution.succeeded must restore opencode/auto once");
        assert.equal(multiRestoreCalls.length, 1, "restoreAutoBadgeIfSticky must deduplicate across sibling workspace instances");
      } finally {
        await disposePlugin(instA.dispose);
        await disposePlugin(instB.dispose);
      }
    } finally {
      if (prevCfgM === undefined) delete process.env.OPENCODE_CONFIG_DIR; else process.env.OPENCODE_CONFIG_DIR = prevCfgM;
    }
  }));

test("54a: HTTP 404 model/function-not-found is retryable with model-scoped cooldown; generic 404 stays non-retryable", () => {
  const retryCodes = [401, 402, 408, 429, 500, 502, 503, 504, 529];

  const nim404 = {
    type: "provider.invalid-request",
    status: 404,
    message: "Function '8c5526a6-7ce6-4d65-b5d6-62c72144cf15': Not found for account '1Tcpsc-demo'",
  };
  assert.equal(cfMod.isRetryableFallbackError(nim404, retryCodes), true);
  const cdNim = cfMod.parseCooldownFromError(nim404);
  assert.ok(cdNim, "NVIDIA NIM function-not-found 404 must produce a cooldown");
  assert.equal(cdNim.durationMs, cfMod.AUTH_OR_BILLING_COOLDOWN_MS);
  assert.equal(cdNim.providerWide, false);

  const or404 = {
    status: 404,
    message: "No endpoints found for vendor/missing-model:free",
  };
  assert.equal(cfMod.isRetryableFallbackError(or404, retryCodes), true);
  const cdOr = cfMod.parseCooldownFromError(or404);
  assert.ok(cdOr);
  assert.equal(cdOr.durationMs, cfMod.AUTH_OR_BILLING_COOLDOWN_MS);
  assert.equal(cdOr.providerWide, false);

  const modelNotFound404 = {
    status: 404,
    message: "model_not_found: The model 'demo/retired' does not exist",
  };
  assert.equal(cfMod.isRetryableFallbackError(modelNotFound404, retryCodes), true);
  const cdModel = cfMod.parseCooldownFromError(modelNotFound404);
  assert.ok(cdModel);
  assert.equal(cdModel.durationMs, cfMod.AUTH_OR_BILLING_COOLDOWN_MS);
  assert.equal(cdModel.providerWide, false);

  const generic404 = {
    status: 404,
    message: "Resource not found",
  };
  assert.equal(cfMod.isRetryableFallbackError(generic404, retryCodes), false);
  assert.equal(cfMod.parseCooldownFromError(generic404), null);
});

test("54b: background auditor terminal failure releases single_auditor_limit slot immediately", () =>
  withTempDir("ocf-54b-", async (tmp) => {
    const cfg = path.join(tmp, "54b-cfg");
    const proj = path.join(tmp, "54b-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify(
        {
          schema_version: 1,
          forbidden_runtime_prefixes: [],
          excluded_broken_models: {},
          presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
          provider_policies: {
            opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
          },
          models: {
            "opencode/iceman-free": { cost_class: "zero_billing", tier: 1, family: "iceman", efficiency: "high", role_scores: { maestro: 82, executor: 84, auditor: 88 } },
          },
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 60,
        timeout_seconds: 30,
        max_fallback_attempts: 3,
        max_total_fallback_seconds: 30,
        retry_on_errors: [429, 503],
        fallback_models: ["opencode/iceman-free"],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const bus = makeEventBus();
    let subagentExec = null;
    let spawnSeq = 0;
    try {
      const iso = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=54b");
      const disp = await iso.default.setup({
        location: { directory: proj },
        session: {
          hook: async () => ({ dispose() {} }),
          get: async () => ({ agent: "auditor", model: { providerID: "opencode", id: "iceman-free" } }),
          switchModel: async () => {},
          prompt: async () => {},
        },
        tool: {
          transform: async (fn) => {
            const toolRec = {
              id: "subagent",
              name: "subagent",
              execute: async () => {
                spawnSeq++;
                const cid = `ses_auditor_fail_${spawnSeq}`;
                return { metadata: { sessionID: cid, status: "running" }, output: { sessionID: cid, status: "running" } };
              },
            };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subagentExec = toolRec.execute;
            return { dispose() {} };
          },
        },
        event: { subscribe: bus.subscribe() },
      });
      try {
        // 1. Non-retryable error releases slot immediately
        const r1 = await subagentExec({ agent: "auditor", background: true, prompt: "audit plan 1" }, { sessionID: "ses_parent_54b" });
        assert.equal(r1.metadata.sessionID, "ses_auditor_fail_1");
        bus.broadcast({
          type: "session.execution.failed",
          data: {
            sessionID: "ses_auditor_fail_1",
            agent: "auditor",
            model: { providerID: "opencode", id: "iceman-free" },
            error: { status: 400, message: "Bad request" },
          },
        });
        await new Promise((r) => setTimeout(r, 80));

        // 2. Retry succeeds immediately without readonly_concurrency_blocked
        const r2 = await subagentExec({ agent: "auditor", background: true, prompt: "audit plan 2" }, { sessionID: "ses_parent_54b" });
        assert.equal(r2.metadata.sessionID, "ses_auditor_fail_2");

        // 3. session.execution.failed without event.data.error also releases slot
        bus.broadcast({
          type: "session.execution.failed",
          data: { sessionID: "ses_auditor_fail_2" },
        });
        await new Promise((r) => setTimeout(r, 80));

        const r3 = await subagentExec({ agent: "auditor", background: true, prompt: "audit plan 3" }, { sessionID: "ses_parent_54b" });
        assert.equal(r3.metadata.sessionID, "ses_auditor_fail_3");
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("54c: background auditor NVIDIA NIM 404 fails over and cools down only the failing model", () =>
  withTempDir("ocf-54c-", async (tmp) => {
    const cfg = path.join(tmp, "54c-cfg");
    const proj = path.join(tmp, "54c-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    const failingModel = "nvidia/nvidia/nemotron-3-ultra-550b-a55b";
    const siblingModel = "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b";
    const nextModel = "opencode/iceman-free";
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify(
        {
          schema_version: 1,
          forbidden_runtime_prefixes: [],
          excluded_broken_models: {},
          presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
          provider_policies: {
            nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
            opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
          },
          models: {
            [failingModel]: { cost_class: "zero_billing", tier: 1, family: "nemotron", efficiency: "high", role_scores: { maestro: 90, executor: 90, auditor: 93 } },
            [siblingModel]: { cost_class: "zero_billing", tier: 1, family: "nemotron-vl", efficiency: "high", role_scores: { maestro: 82, executor: 82, auditor: 80 } },
            [nextModel]: { cost_class: "zero_billing", tier: 1, family: "iceman", efficiency: "high", role_scores: { maestro: 85, executor: 85, auditor: 88 } },
          },
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 120,
        timeout_seconds: 30,
        max_fallback_attempts: 4,
        max_total_fallback_seconds: 30,
        retry_on_errors: [401, 402, 408, 429, 500, 502, 503, 504, 529],
        fallback_models: [failingModel, nextModel, siblingModel],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const bus = makeEventBus();
    const switched = [];
    const resumed = [];
    const sess = {
      ses_auditor_404: { agent: "auditor", model: { providerID: "nvidia", id: "nvidia/nemotron-3-ultra-550b-a55b", variant: "medium" } },
    };
    let subagentExec = null;
    try {
      const iso = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=54c");
      const disp = await iso.default.setup({
        location: { directory: proj },
        provider: {
          transform: async (fn) => {
            const nvMap = new Map([
              ["nvidia/nemotron-3-ultra-550b-a55b", { id: "nvidia/nemotron-3-ultra-550b-a55b", variants: [{ id: "medium" }] }],
              ["nvidia/nemotron-3.5-super-vl-120b-a12b", { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", variants: [{ id: "medium" }] }],
            ]);
            const ocMap = new Map([["iceman-free", { id: "iceman-free", variants: [{ id: "medium" }] }]]);
            fn({
              list: () => [{ provider: { id: "nvidia" }, models: nvMap }, { provider: { id: "opencode" }, models: ocMap }],
              get: (pid) => (pid === "nvidia" ? { models: nvMap } : { models: ocMap }),
              models: { set: () => {} },
            });
            return { dispose() {} };
          },
        },
        session: {
          hook: async () => ({ dispose() {} }),
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => {
            switched.push({ sessionID, model });
            if (sess[sessionID]) sess[sessionID].model = model;
          },
          prompt: async (args) => { resumed.push(args); },
        },
        tool: {
          transform: async (fn) => {
            const toolRec = {
              id: "subagent",
              name: "subagent",
              execute: async () => ({
                metadata: { sessionID: "ses_auditor_404", status: "running" },
                output: { sessionID: "ses_auditor_404", status: "running" },
              }),
            };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subagentExec = toolRec.execute;
            return { dispose() {} };
          },
        },
        event: { subscribe: bus.subscribe() },
      });
      try {
        await subagentExec({ agent: "auditor", background: true, prompt: "audit plan" }, { sessionID: "ses_parent_54c" });
        bus.broadcast({
          type: "session.execution.failed",
          data: {
            sessionID: "ses_auditor_404",
            agent: "auditor",
            model: { providerID: "nvidia", id: "nvidia/nemotron-3-ultra-550b-a55b", variant: "medium" },
            error: {
              type: "provider.invalid-request",
              status: 404,
              message: "Function '8c5526a6-7ce6-4d65-b5d6-62c72144cf15': Not found for account '1Tcpsc-demo'",
            },
          },
        });
        await new Promise((r) => setTimeout(r, 150));

        assert.equal(switched.length, 1, "54c: auditor 404 function-not-found must trigger switchModel");
        assert.equal(`${switched[0].model.providerID}/${switched[0].model.id}`, nextModel, "54c: must failover to next admitted healthy model");
        assert.equal(resumed.length, 1, "54c: must resume child auditor session after failover");
        assert.equal(resumed[0].sessionID, "ses_auditor_404");

        const cdFile = path.join(cfg, "factory-auto-cooldown.state.json");
        assert.ok(fs.existsSync(cdFile), "54c: cooldown state file must be persisted");
        const cdState = JSON.parse(fs.readFileSync(cdFile, "utf8"));
        assert.ok(Number(cdState[failingModel]) > Date.now(), "54c: failing model must be cooled down");
        assert.equal(cdState["provider:nvidia"], undefined, "54c: sibling nvidia models must NOT be provider-wide cooled down");
        assert.equal(cdState[siblingModel], undefined, "54c: sibling nvidia model must remain unaffected");
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("55a: sticky opencode/auto parent keeps concrete model while background auditor runs and avoids MODEL_NOT_ALLOWLISTED on wake-up", () =>
  withTempDir("ocf-55a-", async (tmp) => {
    const cfg = path.join(tmp, "55a-cfg");
    const projA = path.join(tmp, "55a-proj-a");
    const projB = path.join(tmp, "55a-proj-b");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(projA, { recursive: true });
    fs.mkdirSync(projB, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify(
        {
          schema_version: 1,
          forbidden_runtime_prefixes: [],
          excluded_broken_models: {},
          presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
          provider_policies: {
            "amd-tokenlab": { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
            opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
          },
          models: {
            "amd-tokenlab/DeepSeek-V4-Flash": { cost_class: "zero_billing", tier: 1, family: "deepseek", efficiency: "high", role_scores: { maestro: 92, executor: 84, auditor: 80 } },
            "opencode/hy4-flash-free": { cost_class: "zero_billing", tier: 1, family: "hy", efficiency: "high", role_scores: { maestro: 75, executor: 80, auditor: 88 } },
          },
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 60,
        timeout_seconds: 30,
        max_fallback_attempts: 4,
        max_total_fallback_seconds: 30,
        retry_on_errors: [429, 503],
        fallback_models: ["amd-tokenlab/DeepSeek-V4-Flash", "opencode/hy4-flash-free"],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const bus = makeEventBus();
    const sess = {
      "ses_parent_55a": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
      "ses_bg_aud_55a": { agent: "auditor", model: { providerID: "opencode", id: "hy4-flash-free" } },
    };
    const makeInst = async (mod, dir) => {
      const h = {};
      let subExec = null;
      const d = await mod.default.setup({
        location: { directory: dir },
        session: {
          hook: async (n, fn) => { h[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => { if (sess[sessionID]) sess[sessionID].model = model; },
          prompt: async () => {},
        },
        tool: {
          transform: async (fn) => {
            const toolRec = {
              id: "subagent",
              name: "subagent",
              execute: async () => ({
                metadata: { sessionID: "ses_bg_aud_55a", status: "running" },
                output: { sessionID: "ses_bg_aud_55a", status: "running" },
              }),
            };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subExec = toolRec.execute;
            return { dispose() {} };
          },
        },
        event: { subscribe: bus.subscribe() },
      });
      return { hooks: h, subExec, dispose: d };
    };
    try {
      const mod = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=55a");
      const instA = await makeInst(mod, projA);
      const instB = await makeInst(mod, projB);
      try {
        await instA.hooks.prompt({ sessionID: "ses_parent_55a", prompt: { text: "plan and audit" } });
        assert.equal(`${sess["ses_parent_55a"].model.providerID}/${sess["ses_parent_55a"].model.id}`, "amd-tokenlab/DeepSeek-V4-Flash");

        await instA.subExec({ agent: "auditor", background: true, prompt: "audit plan" }, { sessionID: "ses_parent_55a" });

        // Parent turn ends while background auditor is STILL running (both workspace instances see event)
        bus.broadcast({ type: "session.execution.succeeded", data: { sessionID: "ses_parent_55a" } });
        await new Promise((r) => setTimeout(r, 80));
        assert.equal(
          `${sess["ses_parent_55a"].model.providerID}/${sess["ses_parent_55a"].model.id}`,
          "amd-tokenlab/DeepSeek-V4-Flash",
          "55a: parent must stay on concrete model while background auditor runs"
        );

        // Background auditor finishes -> parent wakes directly into context + model.request
        bus.broadcast({ type: "session.execution.succeeded", data: { sessionID: "ses_bg_aud_55a" } });
        await new Promise((r) => setTimeout(r, 80));
        const ctxEvt = { sessionID: "ses_parent_55a", agent: "maestro", model: { ...sess["ses_parent_55a"].model }, messages: [] };
        await instA.hooks.context(ctxEvt);
        const reqEvt = { sessionID: "ses_parent_55a", agent: "maestro", providerID: ctxEvt.model.providerID, model: { ...ctxEvt.model }, headers: {} };
        instA.hooks["model.request"](reqEvt);
        assert.equal(reqEvt.providerID, "amd-tokenlab");

        // Now parent finishes post-audit turn with zero active background children -> restores opencode/auto
        bus.broadcast({ type: "session.execution.succeeded", data: { sessionID: "ses_parent_55a" } });
        await new Promise((r) => setTimeout(r, 80));
        assert.equal(`${sess["ses_parent_55a"].model.providerID}/${sess["ses_parent_55a"].model.id}`, "opencode/auto");
      } finally {
        await disposePlugin(instA.dispose);
        await disposePlugin(instB.dispose);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("55b: context and model.request resolve virtual opencode/auto transparently and remain fail-closed in /private", () =>
  withTempDir("ocf-55b-", async (tmp) => {
    const cfg = path.join(tmp, "55b-cfg");
    const proj = path.join(tmp, "55b-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify(
        {
          schema_version: 1,
          forbidden_runtime_prefixes: [],
          excluded_broken_models: {},
          presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
          provider_policies: {
            opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
          },
          models: {
            "opencode/hy4-flash-free": { cost_class: "zero_billing", tier: 1, family: "hy", efficiency: "high", role_scores: { maestro: 88, executor: 85, auditor: 85 } },
          },
        },
        null,
        2
      ),
      "utf8"
    );
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 60,
        timeout_seconds: 30,
        max_fallback_attempts: 4,
        max_total_fallback_seconds: 30,
        retry_on_errors: [429, 503],
        fallback_models: ["opencode/hy4-flash-free"],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const hooks = {};
    const sess = {
      "ses_ctx_55b": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
      "ses_req_55b": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
      "ses_priv_55b": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
    };
    try {
      const mod = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=55b");
      const disp = await mod.default.setup({
        location: { directory: proj },
        session: {
          hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => { if (sess[sessionID]) sess[sessionID].model = model; },
          prompt: async () => {},
        },
      });
      try {
        // 1. Direct context wake-up on opencode/auto resolves to concrete model
        const ctxEvt = { sessionID: "ses_ctx_55b", agent: "maestro", model: { providerID: "opencode", id: "auto" }, messages: [] };
        await hooks.context(ctxEvt);
        assert.equal(`${ctxEvt.model.providerID}/${ctxEvt.model.id}`, "opencode/hy4-flash-free");
        assert.equal(`${sess["ses_ctx_55b"].model.providerID}/${sess["ses_ctx_55b"].model.id}`, "opencode/hy4-flash-free");

        // 2. Direct model.request on opencode/auto rewrites event.providerID & event.model in place
        const reqEvt = { sessionID: "ses_req_55b", agent: "maestro", providerID: "opencode", model: { providerID: "opencode", id: "auto" }, headers: {} };
        hooks["model.request"](reqEvt);
        assert.equal(reqEvt.providerID, "opencode");
        assert.equal(reqEvt.model.id, "hy4-flash-free");

        // 3. Under /private with zero trains_on_data:false providers, prompt AND model.request on opencode/auto stay fail-closed
        await assert.rejects(
          () => hooks.prompt({ sessionID: "ses_priv_55b", prompt: { text: "/private secret audit" } }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );
        const privReqEvt = {
          sessionID: "ses_priv_55b",
          agent: "maestro",
          providerID: "opencode",
          model: { providerID: "opencode", id: "auto" },
          headers: { Authorization: "Bearer secret" },
        };
        assert.throws(
          () => hooks["model.request"](privReqEvt),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );
        assert.equal(privReqEvt.headers.Authorization, undefined);
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("55c: 3-way cross-family separation across Maestro, Executor, Auditor routing and fallback with priority relaxation", () =>
  withTempDir("ocf-55c-", async (tmp) => {
    const cfg = path.join(tmp, "55c-cfg");
    const proj = path.join(tmp, "55c-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    const allowlistObj = {
      schema_version: 1,
      forbidden_runtime_prefixes: [],
      excluded_broken_models: {},
      presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
      provider_policies: {
        "amd-tokenlab": { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
        tokenharbor: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
        nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
        opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
      },
      models: {
        "amd-tokenlab/DeepSeek-V4-Flash": { cost_class: "zero_billing", tier: 1, family: "deepseek", efficiency: "high", role_scores: { maestro: 95, executor: 92, auditor: 80 } },
        "tokenharbor/deepseek-v4.1-flash:free": { cost_class: "zero_billing", tier: 1, family: "deepseek", efficiency: "high", role_scores: { maestro: 88, executor: 85, auditor: 90 } },
        "opencode/mimo-v2.6-flash-free": { cost_class: "zero_billing", tier: 1, family: "mimo", efficiency: "high", role_scores: { maestro: 75, executor: 90, auditor: 89 } },
        "nvidia/nvidia/nemotron-3-ultra-550b-a55b": { cost_class: "zero_billing", tier: 1, family: "nemotron", efficiency: "high", role_scores: { maestro: 80, executor: 80, auditor: 93 } },
        "opencode/hy4-flash-free": { cost_class: "zero_billing", tier: 1, family: "hy", efficiency: "high", role_scores: { maestro: 70, executor: 70, auditor: 82 } },
      },
    };
    fs.writeFileSync(path.join(cfg, "workflow", "allowlist.json"), JSON.stringify(allowlistObj, null, 2), "utf8");
    const fbObj = {
      enabled: true,
      active_preset: "strict-free-no-copilot",
      cooldown_seconds: 120,
      timeout_seconds: 30,
      max_fallback_attempts: 4,
      max_total_fallback_seconds: 30,
      retry_on_errors: [401, 402, 408, 429, 500, 502, 503, 504, 529],
      fallback_models: [
        "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
        "tokenharbor/deepseek-v4.1-flash:free",
        "opencode/mimo-v2.6-flash-free",
        "opencode/hy4-flash-free",
      ],
    };
    fs.writeFileSync(path.join(cfg, "opencode-fallback.jsonc"), JSON.stringify(fbObj, null, 2), "utf8");

    // Unit-level priority relaxation on planUnifiedFallback:
    // Only [executorFam="mimo", maestroFam="deepseek"] remain -> Auditor avoids executorFam and picks maestroFam
    const relaxToMaestro = cfMod.planUnifiedFallback({
      currentModel: "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
      agent: "auditor",
      fallbackConfig: {
        ...fbObj,
        fallback_models: ["opencode/mimo-v2.6-flash-free", "tokenharbor/deepseek-v4.1-flash:free"],
      },
      allowlist: allowlistObj,
      activePreset: "strict-free-no-copilot",
      env: {},
      excludeFamilies: ["mimo", "deepseek"],
    });
    assert.equal(relaxToMaestro.success, true);
    assert.equal(relaxToMaestro.baseId, "tokenharbor/deepseek-v4.1-flash:free");

    // Only executorFam="mimo" remains -> picks it rather than deadlocking
    const relaxToExec = cfMod.planUnifiedFallback({
      currentModel: "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
      agent: "auditor",
      fallbackConfig: { ...fbObj, fallback_models: ["opencode/mimo-v2.6-flash-free"] },
      allowlist: allowlistObj,
      activePreset: "strict-free-no-copilot",
      env: {},
      excludeFamilies: ["mimo", "deepseek"],
    });
    assert.equal(relaxToExec.success, true);
    assert.equal(relaxToExec.baseId, "opencode/mimo-v2.6-flash-free");

    // End-to-end plugin test
    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const bus = makeEventBus();
    const hooks = {};
    const sess = {
      "ses_m_55c": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
      "ses_e_55c": { agent: "executor", model: { providerID: "opencode", id: "auto" } },
      "ses_a_55c": { agent: "auditor", model: { providerID: "opencode", id: "auto" } },
    };
    let subExec = null;
    try {
      const mod = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=55c");
      const disp = await mod.default.setup({
        location: { directory: proj },
        session: {
          hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => { if (sess[sessionID]) sess[sessionID].model = model; },
          prompt: async () => {},
        },
        tool: {
          transform: async (fn) => {
            const toolRec = {
              id: "subagent",
              name: "subagent",
              execute: async (input) => {
                const cid = input.agent === "executor" ? "ses_e_55c" : "ses_a_55c";
                return { metadata: { sessionID: cid, status: "running" }, output: { sessionID: cid, status: "running" } };
              },
            };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subExec = toolRec.execute;
            return { dispose() {} };
          },
        },
        event: { subscribe: bus.subscribe() },
      });
      try {
        // 1. Maestro -> deepseek
        await hooks.prompt({ sessionID: "ses_m_55c", prompt: { text: "architect" } });
        assert.equal(`${sess["ses_m_55c"].model.providerID}/${sess["ses_m_55c"].model.id}`, "amd-tokenlab/DeepSeek-V4-Flash");

        // 2. Executor child may share Maestro's family to pick the strongest coding model (deepseek)
        await subExec({ agent: "executor", background: true, prompt: "code" }, { sessionID: "ses_m_55c" });
        await hooks.prompt({ sessionID: "ses_e_55c", prompt: { text: "implement" } });
        assert.equal(`${sess["ses_e_55c"].model.providerID}/${sess["ses_e_55c"].model.id}`, "amd-tokenlab/DeepSeek-V4-Flash");

        // 3. Auditor child avoids Maestro & Executor (deepseek) -> picks nemotron
        await subExec({ agent: "auditor", background: true, prompt: "audit" }, { sessionID: "ses_m_55c" });
        await hooks.prompt({ sessionID: "ses_a_55c", prompt: { text: "audit plan" } });
        assert.equal(`${sess["ses_a_55c"].model.providerID}/${sess["ses_a_55c"].model.id}`, "nvidia/nvidia/nemotron-3-ultra-550b-a55b");

        // 4. Auditor's nemotron hits HTTP 404 -> fallback skips deepseek (Maestro/Executor family) -> lands on mimo
        bus.broadcast({
          type: "session.execution.failed",
          data: {
            sessionID: "ses_a_55c",
            agent: "auditor",
            model: { providerID: "nvidia", id: "nvidia/nemotron-3-ultra-550b-a55b" },
            error: {
              type: "provider.invalid-request",
              status: 404,
              message: "Function '8c5526a6-7ce6-4d65-b5d6-62c72144cf15': Not found for account '1Tcpsc-demo'",
            },
          },
        });
        await new Promise((r) => setTimeout(r, 180));
        assert.equal(
          `${sess["ses_a_55c"].model.providerID}/${sess["ses_a_55c"].model.id}`,
          "opencode/mimo-v2.6-flash-free",
          "55c: auditor fallback must skip deepseek (maestro/executor family) and land on mimo"
        );
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("55d: /private propagates to child subagent sessions while normal sibling parent and child stay unaffected", () =>
  withTempDir("ocf-55d-", async (tmp) => {
    const cfg = path.join(tmp, "55d-cfg");
    const proj = path.join(tmp, "55d-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify(
        {
          schema_version: 1,
          forbidden_runtime_prefixes: [],
          excluded_broken_models: {},
          presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
          provider_policies: {
            opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
            nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
          },
          models: {
            "opencode/hy4-flash-free": { cost_class: "zero_billing", tier: 1, family: "hy", efficiency: "high", role_scores: { maestro: 92, executor: 90, auditor: 92 } },
            "nvidia/demo-private": { cost_class: "zero_billing", tier: 1, family: "nv", efficiency: "high", role_scores: { maestro: 80, executor: 80, auditor: 80 } },
          },
        },
        null,
        2
      ),
      "utf8"
    );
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
        fallback_models: ["opencode/hy4-flash-free", "nvidia/demo-private"],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    const prevPriv = process.env.OPENCODE_PRIVACY_MODE;
    delete process.env.OPENCODE_PRIVACY_MODE;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const hooks = {};
    const sess = {
      "ses_priv_parent_55d": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
      "ses_priv_child_55d": { agent: "auditor", model: { providerID: "opencode", id: "auto" } },
      "ses_norm_parent_55d": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
      "ses_norm_child_55d": { agent: "executor", model: { providerID: "opencode", id: "auto" } },
    };
    let subExec = null;
    try {
      const mod = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=55d");
      const disp = await mod.default.setup({
        location: { directory: proj },
        session: {
          hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => { if (sess[sessionID]) sess[sessionID].model = model; },
          prompt: async () => {},
        },
        tool: {
          transform: async (fn) => {
            const toolRec = {
              id: "subagent",
              name: "subagent",
              execute: async (_input, context) => {
                const cid = context.sessionID === "ses_priv_parent_55d" ? "ses_priv_child_55d" : "ses_norm_child_55d";
                return { metadata: { sessionID: cid, status: "running" }, output: { sessionID: cid, status: "running" } };
              },
            };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subExec = toolRec.execute;
            return { dispose() {} };
          },
        },
      });
      try {
        await hooks.prompt({ sessionID: "ses_priv_parent_55d", prompt: { text: "/private audit repo" } });
        assert.equal(sess["ses_priv_parent_55d"].model.providerID, "nvidia");

        await subExec({ agent: "auditor", background: true, prompt: "audit" }, { sessionID: "ses_priv_parent_55d" });
        await hooks.prompt({ sessionID: "ses_priv_child_55d", prompt: { text: "run audit" } });
        assert.equal(sess["ses_priv_child_55d"].model.providerID, "nvidia", "55d: child of /private parent must inherit privacy routing");
        assert.throws(
          () => hooks["model.request"]({ sessionID: "ses_priv_child_55d", providerID: "opencode", model: { providerID: "opencode", id: "hy4-flash-free" }, headers: {} }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );

        await hooks.prompt({ sessionID: "ses_norm_parent_55d", prompt: { text: "normal task" } });
        assert.equal(sess["ses_norm_parent_55d"].model.providerID, "opencode");
        await subExec({ agent: "executor", background: true, prompt: "code" }, { sessionID: "ses_norm_parent_55d" });
        await hooks.prompt({ sessionID: "ses_norm_child_55d", prompt: { text: "implement" } });
        // Normal child executor may share Maestro's family ('hy') and stays on opencode without PRIVACY_MODE_BLOCKED
        assert.equal(sess["ses_norm_child_55d"].model.providerID, "opencode", "55d: normal sibling child stays on opencode");
        assert.doesNotThrow(
          () => hooks["model.request"]({ sessionID: "ses_norm_child_55d", providerID: "opencode", model: { providerID: "opencode", id: "hy4-flash-free" }, headers: {} }),
          "55d: normal sibling child must NOT be privacy-blocked on opencode/*"
        );
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
      if (prevPriv === undefined) delete process.env.OPENCODE_PRIVACY_MODE;
      else process.env.OPENCODE_PRIVACY_MODE = prevPriv;
    }
  }));

test("56a: retry hook skips cooldown on non-retryable errors and records redacted reason on retryable errors", () =>
  withTempDir("ocf-56a-", async (tmp) => {
    const cfg = path.join(tmp, "56a-cfg");
    const proj = path.join(tmp, "56a-proj");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify({
        schema_version: 1,
        forbidden_runtime_prefixes: [],
        excluded_broken_models: {},
        presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
        provider_policies: {
          opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
        },
        models: {
          "opencode/flint-v1.1-free": { cost_class: "zero_billing", tier: 1, family: "flint", efficiency: "high", role_scores: { maestro: 80, executor: 85, auditor: 80 } },
          "opencode/iceman-free": { cost_class: "zero_billing", tier: 1, family: "iceman", efficiency: "high", role_scores: { maestro: 80, executor: 82, auditor: 82 } },
        },
      }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 180,
        timeout_seconds: 30,
        max_fallback_attempts: 4,
        max_total_fallback_seconds: 30,
        retry_on_errors: [429, 503],
        fallback_models: ["opencode/flint-v1.1-free", "opencode/iceman-free"],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const hooks = {};
    try {
      const mod = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=56a");
      const disp = await mod.default.setup({
        location: { directory: proj },
        session: {
          hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
          get: async () => ({ agent: "maestro", model: { providerID: "opencode", id: "flint-v1.1-free" } }),
          switchModel: async () => {},
          prompt: async () => {},
        },
      });
      try {
        // Non-retryable error must NOT record cooldown
        await hooks.retry({
          sessionID: "ses_56a",
          agent: "maestro",
          model: { providerID: "opencode", id: "flint-v1.1-free" },
          error: { status: 400, message: "temporary validation blip" },
        });
        const cdPath = path.join(cfg, "factory-auto-cooldown.state.json");
        assert.equal(fs.existsSync(cdPath), false, "56a: non-retryable retry error must NOT record a cooldown");

        // Retryable 429 error MUST record cooldown with redacted reason
        await hooks.retry({
          sessionID: "ses_56a",
          agent: "maestro",
          model: { providerID: "opencode", id: "flint-v1.1-free" },
          error: { status: 429, type: "rate_limit", message: "Too many requests Bearer sk-secret12345678901234567890" },
        });
        assert.equal(fs.existsSync(cdPath), true, "56a: retryable 429 must record a cooldown");
        const logPath = path.join(cfg, "factory-auto-router.log");
        const lines = fs.readFileSync(logPath, "utf8").trim().split(/\r?\n/).map((l) => JSON.parse(l));
        const cdLog = lines.find((e) => e.event === "cooldown_recorded");
        assert.ok(cdLog && typeof cdLog.reason === "string" && cdLog.reason.includes("http_429"), "56a: cooldown_recorded must include reason");
        assert.ok(!cdLog.reason.includes("sk-secret12345678901234567890"), "56a: cooldown reason must be redacted");
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("56b: workspace-guard parses Markdown heading Deliverable Root identically to inline format", () =>
  withTempDir("ocf-56b-", async (tmp) => {
    const wgMod = await import(pathToFileURL(path.join(SRC, "lib", "workspace-guard.js")).href);
    const parent = path.join(tmp, "Projects");
    const target = path.join(parent, "my-app");
    const workSlugDir = path.join(parent, ".opencode", "work", "my-app-slug");
    fs.mkdirSync(target, { recursive: true });
    fs.mkdirSync(workSlugDir, { recursive: true });
    fs.writeFileSync(
      path.join(workSlugDir, "STATE.md"),
      `# STATE\n\n## Deliverable Root\n${target}\n\n## Next Step\nbuild\n`,
      "utf8"
    );
    const resolvedHeading = wgMod.resolveActiveProjectRoot({ launchDir: parent, workSlug: "my-app-slug" });
    assert.equal(wgMod.normalizeFsPath(resolvedHeading), wgMod.normalizeFsPath(target));

    const roots = wgMod.inspectWorkStateRoots(parent);
    assert.equal(roots.length, 1);
    assert.equal(wgMod.normalizeFsPath(roots[0].deliverableRoot), wgMod.normalizeFsPath(target));

    // Inline format still works
    fs.writeFileSync(
      path.join(workSlugDir, "STATE.md"),
      `# STATE\nDeliverable Root: ${target}\n`,
      "utf8"
    );
    const resolvedInline = wgMod.resolveActiveProjectRoot({ launchDir: parent, workSlug: "my-app-slug" });
    assert.equal(wgMod.normalizeFsPath(resolvedInline), wgMod.normalizeFsPath(target));
  }));

test("56d: sibling workspace instances share role families, parent-child /private, and dedupe fallback dispatches per attempt", () =>
  withTempDir("ocf-56d-", async (tmp) => {
    const cfg = path.join(tmp, "56d-cfg");
    const projA = path.join(tmp, "56d-proj-a");
    const projB = path.join(tmp, "56d-proj-b");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(projA, { recursive: true });
    fs.mkdirSync(projB, { recursive: true });
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify({
        schema_version: 1,
        forbidden_runtime_prefixes: [],
        excluded_broken_models: {},
        presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
        provider_policies: {
          "amd-tokenlab": { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
          tokenharbor: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
          nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
          opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
        },
        models: {
          "amd-tokenlab/DeepSeek-V4-Flash": { cost_class: "zero_billing", tier: 1, family: "deepseek", efficiency: "high", role_scores: { maestro: 95, executor: 92, auditor: 80 } },
          "tokenharbor/deepseek-v4.1-flash:free": { cost_class: "zero_billing", tier: 1, family: "deepseek", efficiency: "high", role_scores: { maestro: 88, executor: 85, auditor: 90 } },
          "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b": { cost_class: "zero_billing", tier: 1, family: "nemotron", efficiency: "high", role_scores: { maestro: 82, executor: 82, auditor: 93 } },
          "opencode/hy4-flash-free": { cost_class: "zero_billing", tier: 1, family: "hy", efficiency: "high", role_scores: { maestro: 70, executor: 70, auditor: 82 } },
        },
      }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({
        enabled: true,
        active_preset: "strict-free-no-copilot",
        cooldown_seconds: 120,
        timeout_seconds: 30,
        max_fallback_attempts: 4,
        max_total_fallback_seconds: 30,
        retry_on_errors: [401, 402, 408, 429, 500, 502, 503, 504, 529],
        fallback_models: [
          "tokenharbor/deepseek-v4.1-flash:free",
          "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
          "opencode/hy4-flash-free",
        ],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    const prevPriv = process.env.OPENCODE_PRIVACY_MODE;
    delete process.env.OPENCODE_PRIVACY_MODE;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const bus = makeEventBus();
    const sess = {
      "ses_m_56d": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
      "ses_a_56d": { agent: "auditor", model: { providerID: "nvidia", id: "nvidia/nemotron-3.5-super-vl-120b-a12b" } },
    };
    const audDispatches = [];
    const makeInst = async (mod, dir) => {
      const h = {};
      let subExec = null;
      const d = await mod.default.setup({
        location: { directory: dir },
        session: {
          hook: async (n, fn) => { h[n] = fn; return { dispose() {} }; },
          get: async ({ sessionID }) => sess[sessionID] || null,
          switchModel: async ({ sessionID, model }) => {
            if (sessionID === "ses_a_56d") audDispatches.push({ dir, model: `${model.providerID}/${model.id}` });
            if (sess[sessionID]) sess[sessionID].model = model;
          },
          prompt: async () => {},
        },
        tool: {
          transform: async (fn) => {
            const toolRec = {
              id: "subagent",
              name: "subagent",
              execute: async () => ({ metadata: { sessionID: "ses_a_56d", status: "running" }, output: { sessionID: "ses_a_56d", status: "running" } }),
            };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subExec = toolRec.execute;
            return { dispose() {} };
          },
        },
        event: { subscribe: bus.subscribe() },
      });
      return { hooks: h, subExec, dispose: d };
    };
    try {
      const mod = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=56d");
      const instA = await makeInst(mod, projA);
      const instB = await makeInst(mod, projB);
      try {
        // Instance A handles Maestro (/private + deepseek) and spawns Auditor child
        await instA.hooks.prompt({ sessionID: "ses_m_56d", prompt: { text: "/private architect" } });
        assert.equal(sess["ses_m_56d"].model.providerID, "amd-tokenlab");
        await instA.subExec({ agent: "auditor", background: true, prompt: "audit" }, { sessionID: "ses_m_56d" });

        // Instance B (never saw Maestro prompt or subagent spawn) MUST inherit child's /private state
        assert.throws(
          () => instB.hooks["model.request"]({ sessionID: "ses_a_56d", providerID: "opencode", model: { providerID: "opencode", id: "hy4-flash-free" }, headers: {} }),
          (err) => err && err.code === "PRIVACY_MODE_BLOCKED"
        );

        // Now add a non-deepseek, privacy-safe fallback candidate by cooling nemotron and triggering 503 simultaneously on BOTH instances
        fs.writeFileSync(
          path.join(cfg, "workflow", "allowlist.json"),
          JSON.stringify({
            schema_version: 1,
            forbidden_runtime_prefixes: [],
            excluded_broken_models: {},
            presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
            provider_policies: {
              "amd-tokenlab": { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
              tokenharbor: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
              nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
              opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
            },
            models: {
              "amd-tokenlab/DeepSeek-V4-Flash": { cost_class: "zero_billing", tier: 1, family: "deepseek", efficiency: "high", role_scores: { maestro: 95, executor: 92, auditor: 80 } },
              "tokenharbor/deepseek-v4.1-flash:free": { cost_class: "zero_billing", tier: 1, family: "deepseek", efficiency: "high", role_scores: { maestro: 88, executor: 85, auditor: 90 } },
              "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b": { cost_class: "zero_billing", tier: 1, family: "nemotron", efficiency: "high", role_scores: { maestro: 82, executor: 82, auditor: 93 } },
              "opencode/hy4-flash-free": { cost_class: "zero_billing", tier: 1, family: "hy", efficiency: "high", role_scores: { maestro: 70, executor: 70, auditor: 82 } },
            },
          }),
          "utf8"
        );
        audDispatches.length = 0;
        bus.broadcast({
          type: "session.execution.failed",
          data: {
            sessionID: "ses_a_56d",
            agent: "auditor",
            model: { providerID: "nvidia", id: "nvidia/nemotron-3.5-super-vl-120b-a12b" },
            error: { status: 503, message: "Service unavailable" },
          },
        });
        await new Promise((r) => setTimeout(r, 200));

        assert.equal(audDispatches.length, 1, `56d: sibling instances must dispatch ONLY ONCE per attempt, got ${JSON.stringify(audDispatches)}`);
        assert.equal(audDispatches[0].model, "opencode/hy4-flash-free", "56d: winning dispatch must skip Maestro's deepseek family");
      } finally {
        await disposePlugin(instA.dispose);
        await disposePlugin(instB.dispose);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
      if (prevPriv === undefined) delete process.env.OPENCODE_PRIVACY_MODE;
      else process.env.OPENCODE_PRIVACY_MODE = prevPriv;
    }
  }));

test("56e: /stop cancels running background auditor and executor, releases locks, and preserves .opencode/work artifacts", () =>
  withTempDir("ocf-56e-", async (tmp) => {
    const cfg = path.join(tmp, "56e-cfg");
    const proj = path.join(tmp, "56e-proj");
    const workDir = path.join(proj, ".opencode", "work", "demo-stop-slug");
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "plugins"), { recursive: true });
    fs.mkdirSync(workDir, { recursive: true });
    const stateFile = path.join(workDir, "STATE.md");
    fs.writeFileSync(stateFile, "# STATE\nPhase 0 IN_PROGRESS\n", "utf8");
    fs.copyFileSync(path.join(SRC, "plugins", "factory-auto-router.js"), path.join(cfg, "plugins", "factory-auto-router.js"));
    fs.cpSync(path.join(SRC, "lib"), path.join(cfg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify({
        schema_version: 1,
        forbidden_runtime_prefixes: [],
        excluded_broken_models: {},
        presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
        provider_policies: {
          opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
        },
        models: {
          "opencode/flint-v1.1-free": { cost_class: "zero_billing", tier: 1, family: "flint", efficiency: "high", role_scores: { maestro: 85, executor: 85, auditor: 85 } },
        },
      }),
      "utf8"
    );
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
        fallback_models: ["opencode/flint-v1.1-free"],
      }),
      "utf8"
    );

    const prevCfg = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const hooks = {};
    const interrupted = [];
    let subExec = null;
    try {
      const mod = await import(pathToFileURL(path.join(cfg, "plugins", "factory-auto-router.js")).href + "?t=56e");
      const disp = await mod.default.setup({
        location: { directory: proj },
        session: {
          hook: async (n, fn) => { hooks[n] = fn; return { dispose() {} }; },
          get: async () => ({ agent: "maestro", model: { providerID: "opencode", id: "flint-v1.1-free" } }),
          switchModel: async () => {},
          prompt: async () => {},
          interrupt: async ({ sessionID }) => { interrupted.push(sessionID); return { interrupted: true }; },
        },
        tool: {
          transform: async (fn) => {
            const toolRec = {
              id: "subagent",
              name: "subagent",
              execute: async (input) => {
                const cid = input.agent === "executor" ? "ses_stop_exec" : "ses_stop_aud";
                return { metadata: { sessionID: cid, status: "running" }, output: { sessionID: cid, status: "running" } };
              },
            };
            fn({ list: () => [toolRec], update: (_id, cb) => cb(toolRec) });
            subExec = toolRec.execute;
            return { dispose() {} };
          },
        },
      });
      try {
        await subExec({ agent: "executor", background: true, prompt: "code" }, { sessionID: "ses_stop_parent" });
        await subExec({ agent: "auditor", background: true, prompt: "audit" }, { sessionID: "ses_stop_parent" });
        const lockFile = path.join(cfg, "factory-executor-lock.state.json");
        assert.ok(fs.existsSync(lockFile), "56e: executor lock must exist while executor runs");

        await hooks.prompt({ sessionID: "ses_stop_parent", prompt: { text: "/stop" } });

        assert.ok(interrupted.includes("ses_stop_aud"), "56e: /stop must interrupt active auditor child");
        assert.ok(interrupted.includes("ses_stop_exec"), "56e: /stop must interrupt active executor child");
        assert.equal(fs.existsSync(lockFile), false, "56e: /stop must release executor lock immediately");
        assert.equal(fs.readFileSync(stateFile, "utf8"), "# STATE\nPhase 0 IN_PROGRESS\n", "56e: /stop must preserve STATE.md untouched");

        // Follow-up spawns must succeed immediately (zero residual lock / auditor slot leak)
        const rExec = await subExec({ agent: "executor", background: true, prompt: "resume code" }, { sessionID: "ses_stop_parent" });
        const rAud = await subExec({ agent: "auditor", background: true, prompt: "resume audit" }, { sessionID: "ses_stop_parent" });
        assert.equal(rExec.metadata.sessionID, "ses_stop_exec");
        assert.equal(rAud.metadata.sessionID, "ses_stop_aud");

        const logLines = fs.readFileSync(path.join(cfg, "factory-auto-router.log"), "utf8").trim().split(/\r?\n/).map((l) => JSON.parse(l));
        const stopLog = logLines.find((e) => e.event === "workflow_stopped_by_user");
        assert.ok(stopLog && stopLog.cancelledReadOnly >= 1 && stopLog.cancelledExecutors >= 1, "56e: must log workflow_stopped_by_user with counts");

        // Post-reload scenario: pre-existing same-session disk lockfile with no in-memory lease
        fs.writeFileSync(
          lockFile,
          JSON.stringify({ leaseId: "disk-only", sessionID: "ses_disk_parent", parentSessionID: "ses_disk_parent", childSessionID: "ses_disk_child", pid: process.pid }),
          "utf8"
        );
        await hooks.prompt({ sessionID: "ses_disk_parent", prompt: { text: "/stop" } });
        assert.equal(fs.existsSync(lockFile), false, "56e: /stop must clear same-session disk lock even without an in-memory lease");
        assert.ok(interrupted.includes("ses_disk_child"), "56e: /stop must interrupt disk-lock child session");
      } finally {
        await disposePlugin(disp);
      }
    } finally {
      if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    }
  }));

test("57a: scarce-quota protection, benchmark-calibrated chains, and fixed family tags", () => {
  const repoAllow = JSON.parse(fs.readFileSync(path.join(SRC, "workflow", "allowlist.json"), "utf8"));
  const repoFbRaw = fs.readFileSync(path.join(SRC, "opencode-fallback.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const repoFb = JSON.parse(repoFbRaw);

  // 1. selectOptimalRoute reserves scarce/trial providers when high-headroom providers are healthy
  const avail57 = new Map([
    ["openrouter/nvidia/nemotron-3-ultra-550b-a55b:free", new Set(["medium"])],
    ["inferall/nvidia/nemotron-3-ultra-550b-a55b", new Set(["medium"])],
    ["nvidia/qwen/qwen4-35b-a3b", new Set(["medium", "high"])],
  ]);
  const pickHigh = pluginMod.selectOptimalRoute({
    agent: "executor",
    promptText: "implement feature",
    allowlist: repoAllow,
    activePreset: "strict-free-no-copilot",
    env: {},
    availableModels: avail57,
  });
  assert.equal(pickHigh.providerID, "nvidia", "57a: executor NVIDIA capacity must beat scarce openrouter/inferall");
  assert.ok(pickHigh.explanation.excludedCounts.scarceQuota >= 2, "57a: scarceQuota exclusion count must reflect reserved providers");

  // 2. When all high-headroom providers are cooled, scarce reserve steps in cleanly (no deadlock)
  const coolHigh = new Map([["nvidia/qwen/qwen4-35b-a3b", Date.now() + 60000]]);
  const pickReserve = pluginMod.selectOptimalRoute({
    agent: "executor",
    promptText: "implement feature",
    allowlist: repoAllow,
    activePreset: "strict-free-no-copilot",
    env: {},
    availableModels: avail57,
    cooldownMap: coolHigh,
  });
  assert.ok(pickReserve.providerID === "openrouter" || pickReserve.providerID === "inferall", "57a: scarce reserve must step in when high-headroom pool is cooled");

  // 3. Shipped chains exclude toy 1.7B and auto-routers from top 10, promote coding heavyweights, and prioritize headroom in each round
  const isScarce = (id, role) => {
    const pol = repoAllow.provider_policies[id.split("/")[0]];
    const tier = pol.quota_tier_by_role?.[role] ?? pol.quota_tier;
    return tier === "scarce" || tier === "trial" || pol.non_commercial_trial === true;
  };
  for (const role of ["maestro", "executor", "auditor"]) {
    const chain = repoFb.agents[role].fallback_models;
    const top10 = chain.slice(0, 10);
    assert.ok(!top10.includes("openrouter/liquid/lfm-3-1.7b:free"), `57a: ${role} top 10 must not include 1.7B toy model`);
    assert.ok(!top10.includes("kilo/kilo-auto/free"), `57a: ${role} top 10 must not include opaque kilo-auto/free`);
    const rounds = new Map();
    const reserveRounds = new Set();
    for (const id of chain) {
      const provider = id.split("/")[0];
      const round = (rounds.get(provider) || 0) + 1;
      rounds.set(provider, round);
      if (isScarce(id, role)) reserveRounds.add(round);
      else assert.ok(!reserveRounds.has(round), `57a: ${role} round ${round} placed ${id} after reserves`);
    }
  }
  assert.ok(repoFb.agents.executor.fallback_models.includes("inferx/Qwen3-Coder-Next-FP8"), "57a: executor chain must include Qwen3-Coder-Next-FP8");
  assert.ok(repoFb.fallback_models.includes("inferx/Devstral-2-123B-Instruct-2512-int4-AutoRound"), "57a: global chain must include Devstral-2-123B");

  // 4. Fixed family labels for cross-family Auditor diversity
  assert.equal(repoAllow.models["tokenharbor/mimo-v2.6-flash:free"].family, "mimo");
  assert.equal(repoAllow.models["tokenharbor/mimo-v2.5:free"].family, "mimo");
  assert.equal(repoAllow.models["inferx/Devstral-2-123B-Instruct-2512-int4-AutoRound"].family, "devstral");
  assert.equal(repoAllow.models["nvidia/stepfun-ai/step-5-preview"].family, "step");
});
