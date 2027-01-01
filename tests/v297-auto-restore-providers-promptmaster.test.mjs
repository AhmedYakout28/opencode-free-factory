import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  BILLING_GATE_COOLDOWN_MS,
  DEFAULT_COOLDOWN_MS,
  isRetryableFallbackError,
  parseCooldownFromError,
  validateRuntimeModelAdmission,
} from "../lib/cooldown-fallback.js";
import { selectSkillsForTask } from "../lib/skill-router.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTempDir(prefix) {
  const base = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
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

async function disposePlugin(disp) {
  if (typeof disp === "function") await disp();
  else if (disp && typeof disp.dispose === "function") await disp.dispose();
}

test("v2.9.7 billing balance-too-low errors trigger retryable 6h provider-wide cooldown", () => {
  const msg = "Your organization's balance is too low to complete this request.";
  for (const err of [
    { status: 400, message: msg },
    { status: 403, message: msg },
    { status: 422, message: msg },
    { message: msg },
    { message: "Low account balance" },
    { message: "Zero balance on account" },
    { status: 403, message: "Billing suspended" },
  ]) {
    assert.equal(isRetryableFallbackError(err), true, `Expected retryable for ${JSON.stringify(err)}`);
    const cd = parseCooldownFromError(err, DEFAULT_COOLDOWN_MS, Date.now());
    assert.ok(cd, `Expected cooldown for ${JSON.stringify(err)}`);
    assert.equal(cd.providerWide, true, `Expected providerWide=true for ${JSON.stringify(err)}`);
    assert.ok(
      cd.durationMs >= BILLING_GATE_COOLDOWN_MS,
      `Expected >= ${BILLING_GATE_COOLDOWN_MS}ms for ${JSON.stringify(err)}, got ${cd.durationMs}`
    );
  }
});

test("v2.9.7 upstream unavailable errors on 400/404/422/status-less trigger model-only failover while generic 400/403/404 stay non-retryable", () => {
  for (const err of [
    { status: 400, message: "Upstream request failed: Model is unavailable." },
    { status: 404, message: "Upstream request failed: Endpoint is unavailable." },
    { status: 422, message: "Deployment is unavailable" },
    { message: "Upstream request failed: Model is unavailable." },
    { message: "Endpoint is temporarily unavailable" },
    { message: "No healthy upstream" },
  ]) {
    assert.equal(isRetryableFallbackError(err), true, `Expected retryable for ${JSON.stringify(err)}`);
    const cd = parseCooldownFromError(err, DEFAULT_COOLDOWN_MS, Date.now());
    assert.ok(cd, `Expected cooldown for ${JSON.stringify(err)}`);
    assert.equal(cd.providerWide, false, `Expected model-only cooldown for ${JSON.stringify(err)}`);
  }

  for (const err of [
    { status: 400, message: "Invalid JSON schema" },
    { status: 403, message: "CSRF token mismatch" },
    { status: 404, message: "Page not found" },
  ]) {
    assert.equal(isRetryableFallbackError(err), false, `Expected non-retryable for ${JSON.stringify(err)}`);
  }
});

test("v2.9.7 excludes requesty, removes llm7 & stale kilo nemotron-ultra, and prioritizes headroom within each complete provider round", () => {
  const al = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  assert.equal(al.provider_policies.requesty.admission, "excluded");
  assert.equal(al.provider_policies.requesty.billing_required, true);
  assert.equal(al.provider_policies.llm7.admission, "excluded");

  assert.equal(Object.keys(al.models).some((k) => k.startsWith("requesty/")), false);
  assert.ok(al.excluded_broken_models["requesty/gemma-4-31b-it"]);
  assert.ok(al.excluded_broken_models["requesty/nemotron-3-nano-omni-30b-a3b-reasoning"]);
  assert.equal(Boolean(al.models["kilo/nvidia/nemotron-3-ultra-550b-a55b:free"]), false);
  assert.ok(al.excluded_broken_models["kilo/nvidia/nemotron-3-ultra-550b-a55b:free"]);

  const fbRaw = fs.readFileSync(path.join(REPO_ROOT, "opencode-fallback.jsonc"), "utf8");
  assert.equal(fbRaw.includes("requesty/"), false);
  assert.equal(fbRaw.includes("aihubmix/"), false);
  assert.equal(fbRaw.includes("llm7/"), false);
  const fbJson = JSON.parse(fbRaw.replace(/^\s*\/\/.*$/gm, ""));

  for (const prov of ["openrouter", "inferall", "kenari", "cohere"]) {
    const qt = al.provider_policies[prov].quota_tier;
    assert.ok(qt === "scarce" || qt === "trial", `Expected scarce/trial quota_tier for ${prov}, got ${qt}`);
  }

  const checkWaveOrder = (label, chain) => {
    const role = ({ plan: "maestro", build: "executor" })[label] || label;
    const expected = new Set(Object.keys(al.models)
      .filter(id => al.models[id].cost_class === "zero_billing" && al.models[id].tool_call_reliable !== false)
      .map(id => id.split("/")[0]));
    const providers = chain.map(id => id.split("/")[0]);
    assert.deepEqual(new Set(providers.slice(0, expected.size)), expected, label);
    const remaining = new Set(providers);
    const order = [...remaining];
    for (let i = 0; i < providers.length;) {
      let seenReserve = false;
      for (const prov of order) {
        if (!remaining.has(prov)) continue;
        assert.equal(providers[i++], prov, label);
        const policy = al.provider_policies[prov];
        const tier = policy.quota_tier_by_role?.[role] || policy.quota_tier;
        if (["scarce", "trial"].includes(tier)) seenReserve = true;
        else assert.equal(seenReserve, false, label);
        if (!providers.includes(prov, i)) remaining.delete(prov);
      }
    }
  };
  checkWaveOrder("global", fbJson.fallback_models);
  for (const [role, entry] of Object.entries(fbJson.agents || {})) {
    checkWaveOrder(role, entry.fallback_models || []);
  }

  const wizRaw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1"), "utf8");
  assert.doesNotMatch(wizRaw, /Id\s*=\s*'llm7'/);
  assert.doesNotMatch(wizRaw, /Id\s*=\s*'requesty'/);
  assert.doesNotMatch(wizRaw, /"\[SKIP\] \{0\}\/\{1\}[^"]+"\s*-f\s*\$prov\.Order/);
  assert.doesNotMatch(wizRaw, /"\[\{0\}\/\{1\}\] Provider:[^"]+"\s*-f\s*\$prov\.Order/);
});

test("v2.9.7 connect-free-providers.ps1 displays sequential 1/N..N/N numbering with zero 30/26 mismatch", () => {
  const script = path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1");
  const tmpBin = makeTempDir("ocf-v297-wiz-");
  try {
    const mockCmd = path.join(tmpBin, "opencode-mock.cmd");
    fs.writeFileSync(
      mockCmd,
      [
        "@echo off",
        'if "%1"=="auth" if "%2"=="export" (',
        "  echo []",
        "  exit /b 0",
        ")",
        "exit /b 0",
      ].join("\r\n"),
      "utf8"
    );
    const run = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Status", "-CliPath", mockCmd],
      { encoding: "utf8", timeout: 25000 }
    );
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /apisfreellm\s+\| AUTO \/ NO KEY/);
    for (const id of ["aethercomputee", "munito", "inferdex", "flop-broker"]) {
      assert.ok(run.stdout.includes(id), "missing connection guide for " + id);
    }
    assert.match(run.stdout, /Claim Daily 5M Quota/);
    assert.match(run.stdout, /grant Inference only/);
    const nums = [...run.stdout.matchAll(/^\s+(\d+)\.\s+[a-z0-9-]+\s+\|/gm)].map((m) => Number(m[1]));
    const nonZero = nums.filter((n) => n > 0);
    assert.ok(nonZero.length >= 15, `Expected >= 15 providers listed, got ${nonZero.length}`);
    for (let i = 0; i < nonZero.length; i++) {
      assert.equal(nonZero[i], i + 1, `Expected sequential index ${i + 1}, got ${nonZero[i]} in: ${nonZero.join(",")}`);
    }
  } finally {
    fs.rmSync(tmpBin, { recursive: true, force: true });
  }
});

test("v2.9.7 deploy.ps1 Copy-FileEnsuringDir skips self-overwrite when Src and Dst match (case-insensitive)", () => {
  const deploySrc = fs.readFileSync(path.join(REPO_ROOT, "workflow", "deploy.ps1"), "utf8");
  const fnMatch = deploySrc.match(/function Copy-FileEnsuringDir\s*\{[\s\S]*?\r?\n\}/);
  assert.ok(fnMatch, "Expected Copy-FileEnsuringDir function in deploy.ps1");
  const tmpDir = makeTempDir("ocf-v297-selfcopy-");
  try {
    const filePath = path.join(tmpDir, "AGENTS.md");
    fs.writeFileSync(filePath, "hello self copy", "utf8");
    const upperPath = filePath.toUpperCase();
    const ps = [
      "$ErrorActionPreference = 'Stop'",
      fnMatch[0],
      `Copy-FileEnsuringDir -Src '${filePath.replace(/'/g, "''")}' -Dst '${upperPath.replace(/'/g, "''")}'`,
      "Write-Output 'SELF_COPY_OK'",
    ].join("\n");
    const run = spawnSync("powershell.exe", ["-NoProfile", "-Command", ps], { encoding: "utf8", timeout: 15000 });
    assert.equal(run.status, 0, `Self-copy failed: ${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /SELF_COPY_OK/);
    assert.equal(fs.readFileSync(filePath, "utf8"), "hello self copy");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.9.7 factory-auto-router restores Auto on terminal execution.failed and when last background child finishes", async () => {
  const tmp = makeTempDir("ocf-v297-autorestore-");
  const cfgDir = path.join(tmp, "cfg");
  const projDir = path.join(tmp, "proj");
  fs.mkdirSync(path.join(cfgDir, "workflow"), { recursive: true });
  fs.mkdirSync(path.join(cfgDir, "plugins"), { recursive: true });
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(
    path.join(cfgDir, "workflow", "allowlist.json"),
    JSON.stringify({
      schema_version: 1,
      forbidden_runtime_prefixes: [],
      excluded_broken_models: {},
      presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"], requires_envs: [] } },
      provider_policies: {
        opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
      },
      models: {
        "opencode/flint-v1.1-free": { cost_class: "zero_billing", tier: 1, family: "flint", efficiency: "high", role_scores: { maestro: 90, executor: 92, auditor: 88 } },
      },
    }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(cfgDir, "opencode-fallback.jsonc"),
    JSON.stringify({
      enabled: true,
      active_preset: "strict-free-no-copilot",
      cooldown_seconds: 120,
      timeout_seconds: 30,
      max_fallback_attempts: 2,
      max_total_fallback_seconds: 30,
      retry_on_errors: [429, 503],
      fallback_models: ["opencode/flint-v1.1-free"],
    }),
    "utf8"
  );
  fs.copyFileSync(path.join(REPO_ROOT, "plugins", "factory-auto-router.js"), path.join(cfgDir, "plugins", "factory-auto-router.js"));
  fs.cpSync(path.join(REPO_ROOT, "lib"), path.join(cfgDir, "lib"), { recursive: true });

  const prevCfgEnv = process.env.OPENCODE_CONFIG_DIR;
  process.env.OPENCODE_CONFIG_DIR = cfgDir;
  const hooks = {};
  let subagentTool = {
    id: "subagent",
    name: "subagent",
    execute: async (input) => ({
      output: { status: "running", sessionID: input.sessionID || "s-child" },
    }),
  };
  const switched = [];
  const sess = {
    "s-fail": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
    "s-parent": { agent: "maestro", model: { providerID: "opencode", id: "auto" } },
    "s-child": { agent: "auditor", model: { providerID: "opencode", id: "flint-v1.1-free" } },
  };
  const bus = makeEventBus();
  const isoMod = await import(pathToFileURL(path.join(cfgDir, "plugins", "factory-auto-router.js")).href + `?t=${Date.now()}`);
  const disp = await isoMod.default.setup({
    location: { directory: projDir },
    session: {
      hook: async (n, fn) => {
        hooks[n] = fn;
        return { dispose() {} };
      },
      get: async ({ sessionID }) => sess[sessionID] || null,
      switchModel: async ({ sessionID, model }) => {
        switched.push({ sessionID, model });
        if (sess[sessionID]) sess[sessionID].model = model;
      },
      prompt: async () => {},
    },
    tool: {
      transform: async (fn) => {
        fn({
          list: () => [subagentTool],
          update: (id, updater) => {
            if (id === "subagent") updater(subagentTool);
          },
        });
        return { dispose() {} };
      },
    },
    provider: {
      transform: async (fn) => {
        const mMap = new Map([
          ["flint-v1.1-free", { id: "flint-v1.1-free", variants: [{ id: "low" }, { id: "medium" }, { id: "high" }] }],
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
    // Case A: terminal execution.failed with non-retryable error (no fallback dispatched) must restore Auto
    await hooks.prompt({ sessionID: "s-fail", prompt: { text: "plan step" } });
    assert.equal(sess["s-fail"].model.id, "flint-v1.1-free");
    bus.broadcast({
      type: "session.execution.failed",
      data: {
        sessionID: "s-fail",
        agent: "maestro",
        model: { providerID: "opencode", id: "flint-v1.1-free" },
        error: { status: 400, message: "Invalid JSON schema" },
      },
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(sess["s-fail"].model.id, "auto", "Case A: terminal execution.failed must restore opencode/auto");

    // Case B: parent goes idle while child subagent is running, then child finishes -> parent restores Auto
    await hooks.prompt({ sessionID: "s-parent", prompt: { text: "audit project" } });
    assert.equal(sess["s-parent"].model.id, "flint-v1.1-free");
    await subagentTool.execute(
      { agent: "auditor", prompt: "audit", background: true, sessionID: "s-child" },
      { sessionID: "s-parent" }
    );
    // Parent goes idle while child is still active -> must NOT restore Auto yet
    bus.broadcast({ type: "session.idle", data: { sessionID: "s-parent" } });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(
      sess["s-parent"].model.id,
      "flint-v1.1-free",
      "Case B precondition: parent must stay on concrete model while background child is active"
    );
    // Now finish child session -> parent must automatically restore Auto
    bus.broadcast({ type: "session.execution.succeeded", data: { sessionID: "s-child" } });
    await new Promise((r) => setTimeout(r, 650));
    assert.equal(sess["s-parent"].model.id, "auto", "Case B: parent must restore opencode/auto after last child finishes");
  } finally {
    await disposePlugin(disp);
    if (prevCfgEnv === undefined) delete process.env.OPENCODE_CONFIG_DIR;
    else process.env.OPENCODE_CONFIG_DIR = prevCfgEnv;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Factory run confirms the recovered reply and keeps unrelated or incomplete failures", () => {
  const script = String.raw`
    $ErrorActionPreference = 'Stop'
    . .\workflow\common.ps1
    $failed = @{ type='idle'; outcome='failed'; error=@{ type='provider.auth' } }
    $resume = @{ type='user'; metadata=@{ 'factory-auto-router'=$true } }
    $reply = @{ type='assistant'; id='msg_done'; finish='stop'; time=@{ completed=42 } }
    $done = @{ type='idle'; outcome='succeeded' }
    $session = @{ info=@{ id='ses_current' }; messages=@($failed, $resume, $reply, $done, @{type='model-switched'}) }
    function Confirm-RunResult { Test-FactoryRunRecovery $session 'ses_current' 'msg_done' 'provider.auth' }
    if (-not (Confirm-RunResult)) { throw 'verified recovery rejected' }
    if (Test-FactoryRunRecovery $session 'ses_other' 'msg_done' 'provider.auth') { throw 'wrong session' }
    if (Test-FactoryRunRecovery $session 'ses_current' 'msg_done' 'provider.timeout') { throw 'wrong error' }
    if (Test-FactoryRunRecovery $session 'ses_current' 'msg_old' 'provider.auth') { throw 'stale response' }
    $session.messages = @($failed, $resume, $reply, $done, $failed)
    if (Confirm-RunResult) { throw 'terminal failure hidden' }
    $session.messages = @($failed, $resume, $reply)
    if (Confirm-RunResult) { throw 'missing success' }
    $session.messages += $done
    $reply.finish = 'tool-calls'
    if (Confirm-RunResult) { throw 'unfinished tools' }
    $reply.finish = 'stop'
    $resume.metadata = @{}
    if (Confirm-RunResult) { throw 'manual reply' }
  `;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], {
    cwd: REPO_ROOT, encoding: "utf8", timeout: 20000,
  });
  assert.equal(result.status, 0, result.stderr);
});

test("retired providers stay out of released and stale fallback routes even with saved keys", () => {
  const allowlist = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow/allowlist.json"), "utf8"));
  const fallback = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "opencode-fallback.jsonc"), "utf8").replace(/^\/\/.*$/gm, ""));
  const wizard = fs.readFileSync(path.join(REPO_ROOT, "workflow/connect-free-providers.ps1"), "utf8");
  const refs = [fallback, ...Object.values(fallback.agents)].flatMap(entry => entry.fallback_models || []);
  for (const provider of ["llm7", "requesty", "orcarouter", "tokenrouter", "zenmux", "grexlabs", "malibu", "kitani"]) {
    assert.equal(allowlist.provider_policies[provider].admission, "excluded", provider);
    assert.ok(!refs.some(ref => ref.startsWith(provider + "/")), provider);
    assert.doesNotMatch(wizard, new RegExp(`Id\\s*=\\s*'${provider}'`));
    const stale = provider + "/stale:free";
    allowlist.models[stale] = { cost_class: "zero_billing", role_scores: { maestro: 99 } };
    assert.equal(validateRuntimeModelAdmission(stale, {
      allowlist, env: { [provider.toUpperCase() + "_API_KEY"]: "fixture-key" },
    }).valid, false, provider);
  }
  assert.ok(refs.includes("apisfreellm/free-ai"));
});

test("verified free gateways preserve exact IDs, free-only restrictions and privacy", () => {
  const allowlist = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  const cfg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "opencode.json"), "utf8"));
  const fb = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "opencode-fallback.jsonc"), "utf8").replace(/^\/\/.*$/gm, ""));
  assert.equal(cfg.providers["flop-broker"].compatibility.maxTokensField, "max_tokens");
  assert.equal(cfg.providers["flop-broker"].settings.baseURL, "https://broker.testnet.flop.network/v1");
  for (const provider of ["inferdex", "flop-broker"]) {
    const entry = cfg.providers[provider];
    assert.equal(entry.settings.baseURL, allowlist.provider_policies[provider].base_url);
    for (const [model, spec] of Object.entries(entry.models)) {
      if (provider === "inferdex") assert.match(model, /^inferdex\/.+:free$/);
      const id = provider + "/" + model;
      assert.deepEqual(spec.cost, { input: 0, output: 0 });
      assert.equal(validateRuntimeModelAdmission(id, { allowlist, env: {} }).valid, true);
      assert.equal(validateRuntimeModelAdmission(id, { allowlist, env: { OPENCODE_PRIVACY_MODE: "true" } }).valid, false);
      for (const chain of [fb, ...Object.values(fb.agents)]) assert.ok(chain.fallback_models.includes(id), id);
    }
  }
  const paid = "inferdex/inferdex/paid";
  allowlist.models[paid] = { cost_class: "zero_billing" };
  assert.equal(validateRuntimeModelAdmission(paid, { allowlist, env: {} }).code, "INFERDEX_NON_FREE");
});

test("anonymous free endpoint works by default and remains blocked in private mode", () => {
  const allowlist = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  const admit = env => validateRuntimeModelAdmission("apisfreellm/free-ai", { allowlist, env });
  assert.equal(admit({}).valid, true);
  assert.equal(admit({ OPENCODE_PRIVACY_MODE: "true" }).valid, false);
});

test("verified free gateways block Coarena billing and LiteRouter paid IDs", async () => {
  const { verifyCoarenaFreeRoute } = await import("../plugins/factory-auto-router.js");
  const limits = { free: true, plan: "free", credits: null, today: { left_usd: 1 } };
  const pricing = { prompt: "0", completion: "0" };
  const route = model => verifyCoarenaFreeRoute("fixture", model, async url => ({
    ok: true,
    json: async () => ({ data: url.endsWith("/limits") ? limits : [{ id: "gpt-6-2-sol", pricing }] }),
  }));
  assert.equal(await route("gpt-6-2-sol"), true);
  assert.equal(await route("gpt-6-2-astra"), false);
  pricing.overrides = [{ prompt: "0", completion: "0.0001" }];
  assert.equal(await route("gpt-6-2-sol"), false);
  delete pricing.overrides;
  limits.credits = 1;
  assert.equal(await route("gpt-6-2-sol"), false);
  limits.credits = null;
  limits.today.left_usd = 0;
  assert.equal(await route("gpt-6-2-sol"), false);
  const allowlist = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow/allowlist.json"), "utf8"));
  assert.equal(validateRuntimeModelAdmission("literouter/glm-5.4:free", { allowlist, env: {} }).valid, true);
  assert.equal(validateRuntimeModelAdmission("literouter/glm-5.4:payg", { allowlist, env: {} }).code, "LITEROUTER_NON_FREE");
  assert.equal(validateRuntimeModelAdmission("coarena/gpt-6-2-sol", { allowlist, env: { OPENCODE_PRIVACY_MODE: "true" } }).valid, false);
});

test("verified free gateways preempt server counters at exactly 90 percent", async () => {
  const { getGatewayQuotaThreshold } = await import("../plugins/factory-auto-router.js");
  const coarena = left_usd => ({ usd_per_day: 1, today: { left_usd } });
  assert.equal(getGatewayQuotaThreshold("coarena", coarena(0.11), "gpt-6-2-sol"), null);
  assert.equal(getGatewayQuotaThreshold("coarena", coarena(0.10), "gpt-6-2-sol")?.metric, "daily_allowance");
  const model = "glm-5.4:free";
  const free = {
    hourly: { limit: 200, remaining: 21 },
    four_hour: { limit: 600, remaining: 61 },
    per_model: [{ model, daily_limit: 100, remaining: 11 }],
  };
  assert.equal(getGatewayQuotaThreshold("literouter", { free }, model), null);
  free.per_model[0].remaining = 10;
  assert.equal(getGatewayQuotaThreshold("literouter", { free }, model)?.metric, "free_model_day");
  assert.equal(getGatewayQuotaThreshold("literouter", { free }, "qwen3.8-flash:free"), null);
  free.four_hour.remaining = 60;
  assert.equal(getGatewayQuotaThreshold("literouter", { free }, model)?.metric, "free_four_hours");
  free.hourly.remaining = 20;
  assert.equal(getGatewayQuotaThreshold("literouter", { free }, model)?.metric, "free_hour");
  assert.equal(getGatewayQuotaThreshold("literouter", null, model), null);
  assert.equal(isRetryableFallbackError({ message: "literouter rate limit preemption: free_hour at 90%." }), true);
});

test("vision routing excludes text-only providers on initial and backup selection", async () => {
  const { hasImageAttachment, selectOptimalRoute } = await import("../plugins/factory-auto-router.js");
  assert.ok(hasImageAttachment({ files: [{ uri: "data:image/png;base64,AA" }] }));
  assert.ok(hasImageAttachment({ parts: [{ type: "file", mime: "image/jpeg" }] }));
  assert.ok(hasImageAttachment({ content: [{ type: "image_url" }] }));
  assert.equal(hasImageAttachment({ text: "read photo.jpg", files: [{ name: "doc.txt" }] }), false);
  const allowlist = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow/allowlist.json"), "utf8"));
  const text = "flop-broker/qwen/qwen3-14b";
  const vision = "inferdex/inferdex/deepseek-v4.1-flash-1214-batch:free";
  const env = { OPENCODE_REQUIRES_VISION: "true" };
  const opts = { agent: "maestro", allowlist, env, availableModels: new Map([[text, []], [vision, []]]) };
  assert.equal(validateRuntimeModelAdmission(text, opts).code, "IMAGE_INPUT_REQUIRED");
  assert.equal(selectOptimalRoute(opts).baseId, vision);
  opts.availableModels.delete(vision);
  assert.throws(() => selectOptimalRoute(opts), /image reader/);
  assert.equal(selectOptimalRoute({ ...opts, env: {} }).baseId, text);
});

test("Auto recovers a failed summary, rotates through all eligible providers and returns after success", async () => {
  const cfg = makeTempDir("ocf-recovery-");
  const prev = process.env.OPENCODE_CONFIG_DIR;
  const sessionID = "s-recovery";
  const session = { agent: "maestro", model: { providerID: "opencode", id: "auto" } };
  const bus = makeEventBus();
  const hooks = {};
  let imageTool;
  const resumes = [];
  const emit = (type, data = {}) => bus.broadcast({
    type: "session." + type, data: { sessionID, ...session, ...data },
  });
  const waitFor = async (check, message) => {
    for (let i = 0; i < 100 && !check(); i++) await new Promise(r => setTimeout(r, 15));
    assert.ok(check(), message);
  };
  let disp;
  try {
    for (const file of ["workflow/allowlist.json", "plugins/factory-auto-router.js", "opencode-fallback.jsonc", "lib"]) {
      fs.cpSync(path.join(REPO_ROOT, file), path.join(cfg, file), { recursive: true });
    }
    process.env.OPENCODE_CONFIG_DIR = cfg;
    const config = JSON.parse(fs.readFileSync(path.join(cfg, "opencode-fallback.jsonc"), "utf8").replace(/^\/\/.*$/gm, ""));
    const inventory = new Map();
    for (const ref of config.agents.maestro.fallback_models) {
      const provider = ref.slice(0, ref.indexOf("/"));
      const id = ref.slice(provider.length + 1);
      if (!inventory.has(provider)) inventory.set(provider, { provider: { id: provider }, models: new Map() });
      inventory.get(provider).models.set(id, { id, variants: [] });
    }
    const plugin = await import(pathToFileURL(path.join(cfg, "plugins/factory-auto-router.js")).href);
    disp = await plugin.default.setup({
      location: { directory: cfg },
      session: {
        hook: async (name, fn) => { hooks[name] = fn; return { dispose() {} }; },
        get: async () => session,
        switchModel: async ({ model }) => { session.model = model; },
        wait: async () => {},
        prompt: async input => { await hooks.prompt(input); resumes.push(input); },
      },
      provider: { transform: async fn => {
        fn({ list: () => [...inventory.values()], get: id => inventory.get(id), models: { set() {} } });
        return { dispose() {} };
      } },
      tool: { transform: async fn => {
        fn({ list: () => [], add: tool => { if (tool.name === "factory_image") imageTool = tool; } });
        return { dispose() {} };
      } },
      event: { subscribe: bus.subscribe() },
    });
    await hooks.prompt({ sessionID: "private-preview", prompt: { text: "/private on" } });
    const denied = await imageTool.execute({ prompt: "A square" }, { sessionID: "private-preview" });
    assert.match(denied.content, /disabled/);
    session.model = { providerID: "opencode", id: "auto" };
    await hooks.prompt({ sessionID, prompt: { text: "plan step" } });
    assert.notEqual(session.model.id, "auto");
    const compact = async () => {
      const event = { sessionID, model: session.model, messages: [
        { role: "user", parts: [{ type: "text", text: "Keep original goal" }] },
        { role: "assistant", parts: [{ type: "reasoning", text: "private" }, { type: "text", text: "Phase done" }] },
        { role: "tool", content: "private" },
      ] };
      await hooks.compaction(event);
      assert.match(event.result?.summary, /Keep original goal.*Phase done/);
      assert.doesNotMatch(event.result.summary, /private/);
    };
    const first = session.model;
    emit("step.started");
    emit("execution.failed", { kind: "compaction", error: { status: 413, message: "Session compaction failed" } });
    await waitFor(() => resumes.length === 1, "context rejection should resume once");
    assert.equal(session.model.id, first.id);
    await compact();
    const visited = new Set([session.model.providerID]);
    const failures = [
      { status: 403, message: "Free models are turned off for your account. Turn them on in your dashboard to use this route." },
      { status: 404, message: "service failure: endpoint not found" },
      { status: 503, message: "Upstream request failed: Model is unavailable." },
    ];
    for (let i = 0; i < inventory.size - 1; i++) {
      emit("step.started");
      await new Promise(resolve => setImmediate(resolve));
      const error = failures[i] || { status: 429, message: "Provider rate limit" };
      const kind = i === 2 ? "compaction" : "primary";
      const input = { sessionID, ...session, error, kind };
      await hooks.retry(input);
      assert.equal(input.decision?.retry, false);
      emit("execution.failed", { error, kind });
      await waitFor(() => resumes.length === i + 2, "no resume after " + session.model.providerID);
      assert.ok(!visited.has(session.model.providerID), "repeated " + session.model.providerID);
      visited.add(session.model.providerID);
      if (kind === "compaction") await compact();
    }
    assert.deepEqual(visited, new Set(inventory.keys()));
    emit("step.started");
    emit("step.ended");
    emit("execution.succeeded");
    await waitFor(() => session.model.id === "auto", "Auto not restored");
    assert.equal(resumes.length, inventory.size);
    assert.ok(resumes.every(input => input.resume));
  } finally {
    await disposePlugin(disp);
    if (prev === undefined) delete process.env.OPENCODE_CONFIG_DIR;
    else process.env.OPENCODE_CONFIG_DIR = prev;
    fs.rmSync(cfg, { recursive: true, force: true });
  }
});

test("v2.9.7 bundles portable prompt-master skill and registers it across config, router, maestro, and AGENTS.md", () => {
  const skillPath = path.join(REPO_ROOT, "skills", "prompt-master", "SKILL.md");
  assert.ok(fs.existsSync(skillPath), "Expected bundled skills/prompt-master/SKILL.md");
  const skillRaw = fs.readFileSync(skillPath, "utf8");
  assert.match(skillRaw, /^---[\s\S]*?name:\s*prompt-master[\s\S]*?---/);
  assert.doesNotMatch(skillRaw, /D:\\Projects|C:\\Users|\.\.?\/references\//);

  const deployRaw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "deploy.ps1"), "utf8");
  assert.match(deployRaw, /skills\\prompt-master\\SKILL\.md/);

  const hcRaw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "health-check.ps1"), "utf8");
  assert.match(hcRaw, /skills\\prompt-master\\SKILL\.md/);

  const maestroRaw = fs.readFileSync(path.join(REPO_ROOT, "agents", "maestro.md"), "utf8");
  assert.match(maestroRaw, /prompt-master/);

  const agentsRaw = fs.readFileSync(path.join(REPO_ROOT, "AGENTS.md"), "utf8");
  assert.match(agentsRaw, /prompt-master/);
  assert.match(agentsRaw, /18 core skills/);

  const res = selectSkillsForTask({
    role: "maestro",
    taskText: "write a crisp delegation prompt brief for the executor",
    installedSkills: [{ id: "concise-output", name: "concise-output", description: "concise" }, { id: "prompt-master", name: "prompt-master", description: "prompt optimization" }, { id: "grilling", name: "grilling", description: "grilling" }],
  });
  const skillsPicked = [...res.alwaysOn, ...res.recommended.map((s) => (typeof s === "string" ? s : s.name))];
  assert.ok(skillsPicked.includes("prompt-master"), `Expected prompt-master selected, got ${skillsPicked.join(",")}`);
});
