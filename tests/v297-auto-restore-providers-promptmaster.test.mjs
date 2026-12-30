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

test("v2.9.7 excludes requesty, removes llm7 & stale kilo nemotron-ultra, and orders Wave 0 before Wave 1 in all fallback chains", () => {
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
    let seenWave1 = false;
    for (const ref of chain) {
      const prov = ref.split("/")[0];
      const pol = al.provider_policies[prov] || {};
      const isWave1 = pol.quota_tier === "scarce" || pol.quota_tier === "trial" || pol.non_commercial_trial === true;
      if (isWave1) seenWave1 = true;
      else assert.equal(seenWave1, false, `Wave 0 model '${ref}' appeared after Wave 1 in ${label}`);
    }
  };
  checkWaveOrder("global", fbJson.fallback_models);
  for (const [role, entry] of Object.entries(fbJson.agents || {})) {
    checkWaveOrder(`agent:${role}`, entry.fallback_models || []);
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
