import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  WorkspaceContainmentError,
  evaluateShellWorkspaceAccess,
} from "../lib/workspace-guard.js";
import * as browserQa from "../workflow/browser-qa.mjs";
import { createWatchdog } from "../lib/watchdog.js";
import { classifyCommand, compressToolResult } from "../lib/output-compressor.js";
import { selectSkillsForTask } from "../lib/skill-router.js";
import { buildFullFactoryStatus, formatFullFactoryStatus } from "../lib/status-footer.js";
import { readRecentTelemetryEvents } from "../lib/telemetry.js";
import { CooldownPersistenceError, saveCooldownState } from "../lib/cooldown-fallback.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTempDir(prefix) {
  const base = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
}

test("v2.9.2 Step 1: Windows shell false positives allowed while real escapes and chaining stay blocked", () => {
  const tmp = makeTempDir("ocf-v292-guard-");
  const activeRoot = path.join(tmp, "ai-marketing-egypt");
  const cfgRoot = path.join(os.homedir(), ".config", "opencode");
  fs.mkdirSync(activeRoot, { recursive: true });
  try {
    const allowedCommands = [
      'node -e "// check\nconsole.log(1)"',
      `node -e "fs.writeFileSync('docs/03.md', '<mermaid>1/3</mermaid>')"`,
      `Set-Content -Path 'site/index.html' -Value '<div>step 1/3</div>'`,
      'node "$HOME\\.config\\opencode\\lib\\verification-receipt.js" --work-dir .opencode/work/demo --repo-dir . --input-json receipt.json',
      'node "$HOME/.config/opencode/lib/verification-receipt.js" --work-dir .opencode/work/demo --repo-dir . --input-json receipt.json',
    ];
    for (const command of allowedCommands) {
      assert.doesNotThrow(
        () =>
          evaluateShellWorkspaceAccess({
            command,
            launchDir: activeRoot,
            activeRoot,
            configRoot: cfgRoot,
          }),
        `Expected allowed command: ${command}`
      );
    }

    const blockedCommands = [
      "dir C:\\",
      "echo pwn > /evil.txt",
      "Set-Content /evil.txt pwn",
      "rm -rf /Windows/System32",
      "cat < /Windows/win.ini",
      'cat "$HOME/.config/opencode/service.json"',
    ];
    for (const command of blockedCommands) {
      assert.throws(
        () =>
          evaluateShellWorkspaceAccess({
            command,
            launchDir: activeRoot,
            activeRoot,
            configRoot: cfgRoot,
          }),
        (err) => err instanceof WorkspaceContainmentError,
        `Expected blocked command: ${command}`
      );
    }

    assert.throws(
      () =>
        evaluateShellWorkspaceAccess({
          command: 'node "$HOME/.config/opencode/workflow/browser-qa.mjs" --dir site ; echo x',
          launchDir: activeRoot,
          activeRoot,
          configRoot: cfgRoot,
        }),
      (err) => err instanceof WorkspaceContainmentError && err.reason === "factory_asset_chaining_blocked"
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.9.2 Step 2: browser-qa falls back across candidates and respects explicit --browser", async () => {
  assert.equal(typeof browserQa.discoverBrowserCandidates, "function");
  assert.equal(typeof browserQa.launchFirstWorkingBrowser, "function");

  const calls = [];
  const removed = [];
  let dirSeq = 0;
  const fakeOk = { child: { pid: 1234 }, wsEndpoint: { port: 9222, wsUrl: "ws://127.0.0.1:9222" } };

  const res = await browserQa.launchFirstWorkingBrowser(
    ["C:\\Chrome\\chrome.exe", "C:\\ms-playwright\\chromium-1259\\chrome-win64\\chrome.exe"],
    {
      timeoutMs: 5000,
      noSandbox: false,
      createTempDir: () => `tmp-dir-${++dirSeq}`,
      removeTempDir: async (d) => {
        removed.push(d);
      },
      launcher: async (bin, userDataDir, flag) => {
        calls.push({ bin, flag, userDataDir });
        if (bin.includes("C:\\Chrome")) {
          throw new Error(`Browser exited prematurely (${flag}, code=0, signal=null): `);
        }
        return fakeOk;
      },
    }
  );

  assert.equal(res.browserBin, "C:\\ms-playwright\\chromium-1259\\chrome-win64\\chrome.exe");
  assert.equal(res.launched, fakeOk);
  assert.deepEqual(
    calls.map((c) => `${path.win32.basename(path.win32.dirname(c.bin))}:${c.flag}`),
    ["Chrome:--headless=new", "Chrome:--headless", "chrome-win64:--headless=new"]
  );
  assert.deepEqual(removed, ["tmp-dir-1", "tmp-dir-2"]);

  await assert.rejects(
    () =>
      browserQa.launchFirstWorkingBrowser(["C:\\A\\chrome.exe", "C:\\B\\chrome.exe"], {
        timeoutMs: 5000,
        createTempDir: () => `tmp-fail-${++dirSeq}`,
        removeTempDir: async () => {},
        launcher: async (bin, _dir, flag) => {
          throw new Error(`failed ${bin} ${flag}`);
        },
      }),
    /C:\\A\\chrome\.exe[\s\S]*C:\\B\\chrome\.exe/
  );

  const tmp = makeTempDir("ocf-v292-bqa-");
  try {
    const fakeBin = path.join(tmp, process.platform === "win32" ? "custom-browser.exe" : "custom-browser");
    fs.writeFileSync(fakeBin, "stub");
    if (process.platform !== "win32") fs.chmodSync(fakeBin, 0o755);
    const explicit = browserQa.discoverBrowserCandidates(fakeBin);
    assert.deepEqual(explicit, [path.resolve(fakeBin)]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.9.2 Step 3: watchdog deduplicates same stall across shared instances and still emits new episode", () => {
  const tmp = makeTempDir("ocf-v292-wd-");
  try {
    const sharedStallState = new Map();
    const w1 = createWatchdog({ configRoot: tmp, stallThresholdMs: 1000, sharedStallState });
    const w2 = createWatchdog({ configRoot: tmp, stallThresholdMs: 1000, sharedStallState });
    const w3 = createWatchdog({ configRoot: tmp, stallThresholdMs: 1000, sharedStallState });

    const t0 = 1_700_000_000_000;
    for (const w of [w1, w2, w3]) {
      w.recordHeartbeat("ses_dup_1", { agent: "executor", model: "nvidia/demo", kind: "step_started", timeoutSeconds: 1, nowMs: t0 });
    }

    const v1 = w1.evaluateSession("ses_dup_1", { nowMs: t0 + 160_000 });
    const v2 = w2.evaluateSession("ses_dup_1", { nowMs: t0 + 161_000 });
    const v3 = w3.evaluateSession("ses_dup_1", { nowMs: t0 + 162_000 });

    assert.equal(v1.stalled, true);
    assert.equal(v1.suppressedDuplicate, false);
    assert.equal(v2.suppressedDuplicate, true);
    assert.equal(v3.suppressedDuplicate, true);

    let events = readRecentTelemetryEvents(tmp, { limit: 50 }).filter((e) => e.event === "watchdog_stall_detected");
    assert.equal(events.length, 1, "expected exactly 1 watchdog_stall_detected across 3 sibling instances");

    // Genuine newer heartbeat ends episode; next stall fires once more
    const t1 = t0 + 200_000;
    w1.recordHeartbeat("ses_dup_1", { agent: "executor", model: "nvidia/demo", kind: "delta", timeoutSeconds: 1, nowMs: t1 });
    w2.recordHeartbeat("ses_dup_1", { agent: "executor", model: "nvidia/demo", kind: "delta", timeoutSeconds: 1, nowMs: t1 });
    const v4 = w1.evaluateSession("ses_dup_1", { nowMs: t1 + 160_000 });
    const v5 = w2.evaluateSession("ses_dup_1", { nowMs: t1 + 161_000 });
    assert.equal(v4.stalled, true);
    assert.equal(v4.suppressedDuplicate, false);
    assert.equal(v4.recoveryCount, 2);
    assert.equal(v5.suppressedDuplicate, true);

    events = readRecentTelemetryEvents(tmp, { limit: 50 }).filter((e) => e.event === "watchdog_stall_detected");
    assert.equal(events.length, 2, "expected a second stall episode after fresh heartbeat");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.9.2 Step 3b: factory-auto-router deduplicates watchdog_stall_detected and watchdog_stall_action across 3 sibling instances", async () => {
  const tmp = makeTempDir("ocf-v292-wd-router-");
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
        provA: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
      },
      models: {
        "provA/fast-wd": { cost_class: "zero_billing", family: "famA", benchmark_evidence: { sample_count: 8, latency_ms: { p95: 10 } } },
      },
    })
  );
  fs.writeFileSync(
    path.join(cfgRoot, "opencode-fallback.jsonc"),
    JSON.stringify({
      enabled: false,
      active_preset: "strict-free-no-copilot",
      timeout_seconds: 0.02,
      fallback_models: ["provA/fast-wd"],
      agents: {},
    })
  );

  const disposeOne = async (inst) => {
    if (typeof inst === "function") await inst();
    else if (inst && typeof inst.dispose === "function") await inst.dispose();
  };

  const prevCfg = process.env.OPENCODE_CONFIG_DIR;
  process.env.OPENCODE_CONFIG_DIR = cfgRoot;
  const mod = await import(pathToFileURL(copiedPlugin).href + `?t=${Date.now()}`);
  const pluginDef = mod.default;
  const instances = [];
  const pushEvent = [];
  try {
    for (let i = 0; i < 3; i++) {
      const queue = [];
      let waiter = null;
      pushEvent.push((ev) => {
        if (waiter) {
          const w = waiter;
          waiter = null;
          w(ev);
        } else {
          queue.push(ev);
        }
      });
      const ctx = {
        location: { directory: projDir },
        watchdogStallThresholdMs: 35,
        watchdogToolGraceMs: 60,
        watchdogPollIntervalMs: 20,
        event: {
          async *subscribe({ signal }) {
            while (!signal.aborted) {
              const ev =
                queue.length > 0
                  ? queue.shift()
                  : await new Promise((resolve) => {
                      waiter = resolve;
                      signal.addEventListener("abort", () => resolve(null), { once: true });
                    });
              if (!ev || signal.aborted) break;
              yield ev;
            }
          },
        },
        session: {
          hook: async () => ({ dispose: async () => {} }),
          async switchModel() {},
        },
      };
      instances.push(await pluginDef.setup(ctx));
    }

    for (const push of pushEvent) {
      push({
        type: "session.step.started",
        data: {
          sessionID: "ses_wd_router_1",
          agent: "executor",
          model: { providerID: "provA", id: "fast-wd" },
        },
      });
    }

    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      const det = readRecentTelemetryEvents(cfgRoot, { limit: 100 }).filter((e) => e.event === "watchdog_stall_detected");
      if (det.length >= 1) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    await new Promise((r) => setTimeout(r, 150));

    // Dispose one sibling instance and verify shared map is not wiped
    await disposeOne(instances[0]);
    await new Promise((r) => setTimeout(r, 120));

    const allEvents = readRecentTelemetryEvents(cfgRoot, { limit: 100 });
    const detected = allEvents.filter((e) => e.event === "watchdog_stall_detected");
    const actions = allEvents.filter((e) => e.event === "watchdog_stall_action");
    assert.equal(detected.length, 1, `expected 1 watchdog_stall_detected, got ${detected.length}`);
    assert.equal(actions.length, 1, `expected 1 watchdog_stall_action, got ${actions.length}`);
  } finally {
    for (const inst of instances) {
      try {
        await disposeOne(inst);
      } catch {}
    }
    if (prevCfg === undefined) delete process.env.OPENCODE_CONFIG_DIR;
    else process.env.OPENCODE_CONFIG_DIR = prevCfg;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.9.2 Step 4: output-compressor classifies common commands and handles text/result/output.text/parts shapes", () => {
  assert.equal(classifyCommand("node qa-fallback.mjs"), "test");
  assert.equal(classifyCommand("node --check site/js/main.js"), "test");
  assert.equal(classifyCommand('pwsh -Command "Test-Path a; Measure-Object"'), "test");
  assert.equal(classifyCommand("Get-Process | Where-Object { $_.CPU -gt 0 }"), "list");
  assert.equal(classifyCommand("git ls-files"), "git");
  assert.equal(classifyCommand("npm run typecheck"), "test");
  assert.equal(classifyCommand("npx biome check ."), "build");

  // Must remain uncompressed
  assert.equal(classifyCommand("echo hi"), "other");
  assert.equal(classifyCommand("rm -rf x"), "other");
  assert.equal(classifyCommand("cat src/app.js"), "other");
  assert.equal(classifyCommand("Get-Content src/app.js"), "other");

  const noisy =
    Array.from({ length: 120 }, (_, i) => `    \u2713 check ${i} ok (${i} ms)`).join("\n") +
    "\nerror: critical failure at src/demo.js:42:7\nexit code: 1\n";

  for (const [label, makePayload, getText] of [
    ["text", () => ({ text: noisy, metadata: { keep: 1 } }), (r) => r.text],
    ["result", () => ({ result: noisy, metadata: { keep: 2 } }), (r) => r.result],
    ["output.text", () => ({ output: { text: noisy, keep: 3 } }), (r) => r.output.text],
    ["parts", () => ({ parts: [{ type: "text", text: noisy }, { type: "meta", id: 9 }] }), (r) => r.parts[0].text],
  ]) {
    const packed = compressToolResult(makePayload(), { command: "npm run typecheck", env: {} });
    assert.ok(packed.stats && packed.stats.compressed, `Expected compression for shape '${label}'`);
    const out = getText(packed.result);
    assert.ok(out.length < noisy.length, `Expected shorter output for '${label}'`);
    assert.ok(out.includes("error: critical failure at src/demo.js:42:7"), `Lost error line for '${label}'`);
    assert.ok(out.includes("exit code: 1"), `Lost exit code line for '${label}'`);
  }
});

test("v2.9.2b Step 1: workspace-guard blocks </path> redirects and \\\\evil.txt while allowing HTML tags & short escapes", () => {
  const tmp = makeTempDir("ocf-v292b-guard-");
  const activeRoot = path.join(tmp, "ai-marketing-egypt");
  const cfgRoot = path.join(os.homedir(), ".config", "opencode");
  fs.mkdirSync(activeRoot, { recursive: true });
  try {
    for (const command of [
      "cat </Windows/win.ini>",
      "cat </Windows/win.ini>out.txt",
      "cat </etc/passwd>out.txt",
      `node -e "require('fs').writeFileSync('\\\\\\\\evil.txt', 'pwn')"`,
    ]) {
      assert.throws(
        () =>
          evaluateShellWorkspaceAccess({
            command,
            launchDir: activeRoot,
            activeRoot,
            configRoot: cfgRoot,
          }),
        (err) => err instanceof WorkspaceContainmentError,
        `Expected blocked bypass command: ${command}`
      );
    }

    for (const command of [
      `node -e "fs.writeFileSync('docs/03.md', '<mermaid>1/3</mermaid>')"`,
      `Set-Content -Path 'site/index.html' -Value '<div><h1>ok</h1></div>'`,
      `node -e "console.log('a\\\\nb\\\\tc')"`,
    ]) {
      assert.doesNotThrow(
        () =>
          evaluateShellWorkspaceAccess({
            command,
            launchDir: activeRoot,
            activeRoot,
            configRoot: cfgRoot,
          }),
        `Expected allowed safe command: ${command}`
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.9.2b Step 2: watchdog keeps recoveryCount monotonic across late-mount sibling instances", () => {
  const sharedStallState = new Map();
  const wA = createWatchdog({ stallThresholdMs: 100, sharedStallState });
  const wLate = createWatchdog({ stallThresholdMs: 100, sharedStallState });

  const t0 = 1_700_000_000_000;
  wA.recordHeartbeat("ses_mono", { timeoutSeconds: 0.05, nowMs: t0 });
  const va1 = wA.evaluateSession("ses_mono", { nowMs: t0 + 200 });
  assert.equal(va1.stalled, true);
  assert.equal(va1.suppressedDuplicate, false);
  assert.equal(va1.recoveryCount, 1);

  const t1 = t0 + 500;
  wA.recordHeartbeat("ses_mono", { timeoutSeconds: 0.05, nowMs: t1 });
  wLate.recordHeartbeat("ses_mono", { timeoutSeconds: 0.05, nowMs: t1 });
  const vLate = wLate.evaluateSession("ses_mono", { nowMs: t1 + 200 });
  assert.equal(vLate.stalled, true);
  assert.equal(vLate.suppressedDuplicate, false);
  assert.equal(vLate.recoveryCount, 2, "late sibling must preserve monotonic recoveryCount");

  const va2 = wA.evaluateSession("ses_mono", { nowMs: t1 + 250 });
  assert.equal(va2.suppressedDuplicate, true);
  assert.equal(va2.recoveryCount, 2);

  wA.clearSession("ses_mono");
  assert.equal(sharedStallState.has("ses_mono"), false);
});

test("v2.9.2b Step 3: output-compressor does not compress pwsh Get-Content dumps mixed with Test-Path", () => {
  assert.equal(classifyCommand('pwsh -Command "Get-Content foo.txt; Test-Path bar"'), "other");
  assert.equal(classifyCommand('pwsh -Command "cat foo.txt; Test-Path bar"'), "other");
  assert.equal(classifyCommand('pwsh -Command "Test-Path a; Measure-Object"'), "test");
  assert.equal(classifyCommand("pwsh -File workflow/test-deploy.ps1"), "test");
});

test("v2.9.2b Step 4: browser-qa uses --headless directly for chrome-headless-shell candidates", async () => {
  const seen = [];
  const fakeOk = { child: { pid: 555 }, wsEndpoint: { port: 9333, wsUrl: "ws://127.0.0.1:9333" } };
  const shellBin = "C:\\ms-playwright\\chromium_headless_shell-1259\\chrome-headless-shell-win64\\chrome-headless-shell.exe";
  const res = await browserQa.launchFirstWorkingBrowser([shellBin], {
    timeoutMs: 5000,
    createTempDir: () => "tmp-hs-1",
    removeTempDir: async () => {},
    launcher: async (bin, _dir, flag) => {
      seen.push({ bin, flag });
      return fakeOk;
    },
  });
  assert.equal(res.browserBin, shellBin);
  assert.deepEqual(seen, [{ bin: shellBin, flag: "--headless" }]);
});

test("v2.9.3 Maestro skill priority: excludes playwright-skill, boosts planning/research, allows flexible overflow past 4", () => {
  const pool = [
    { name: "concise-output", description: "Always concise", source: "bundled" },
    { name: "playwright-skill", description: "Playwright browser QA testing DOM", source: "opencode" },
    { name: "brainstorming", description: "Plan strategy idea requirements architecture", source: "opencode" },
    { name: "grilling", description: "Ask focused design plan questions", source: "bundled" },
    { name: "archify", description: "Architecture codebase plan diagram", source: "opencode" },
    { name: "arabic-web-design-media", description: "Arabic RTL landing website design", source: "bundled" },
    { name: "ui-ux-pro-max", description: "UI UX layout design website", source: "opencode" },
    { name: "marketing-skills", description: "Marketing research pricing SEO growth launch", source: "opencode" },
    { name: "last30days", description: "Research recent trends market competitors", source: "opencode" },
    { name: "sharp-edges", description: "Security guard edge cases audit", source: "opencode" },
    { name: "karpathy-skills", description: "Coding guardrails multi-file feature", source: "opencode" },
    { name: "systematic-debugging", description: "Root cause debugging bug fix", source: "bundled" },
    { name: "ponytail", description: "Minimal diffs YAGNI", source: "opencode" },
    { name: "test-driven-development", description: "TDD tests feature", source: "opencode" },
    { name: "clean-code-guard", description: "Code quality review audit", source: "opencode" },
  ];

  const mSel = selectSkillsForTask({
    role: "maestro",
    taskText: "اعمل خطة موقع عربي RTL لشركة تسويق مع بحث سوق ومنافسين وتشغيل browser-qa و playwright و security guard",
    installedSkills: pool,
    env: {},
  });
  const mNames = mSel.recommended.map((s) => s.name);
  assert.ok(!mNames.includes("playwright-skill"), `maestro should not spend a slot on playwright-skill: ${mNames.join(", ")}`);
  assert.ok(mNames.includes("brainstorming"), `expected brainstorming for maestro: ${mNames.join(", ")}`);
  assert.ok(mNames.includes("grilling"), `expected grilling for maestro: ${mNames.join(", ")}`);
  assert.ok(mNames.includes("arabic-web-design-media"), `expected arabic-web-design-media for maestro: ${mNames.join(", ")}`);
  assert.ok(mNames.length >= 5 && mNames.length <= 6, `expected maestro overflow 5-6 for strongly matching skills, got ${mNames.length}: ${mNames.join(", ")}`);

  const eSel = selectSkillsForTask({
    role: "executor",
    taskText: "fix multi-file bug error crash test feature playwright UI RTL",
    installedSkills: pool,
    env: {},
  });
  assert.ok(eSel.recommended.length <= 4, `executor must stay capped at 4, got ${eSel.recommended.length}`);
  assert.ok(eSel.recommended.some((s) => s.name === "playwright-skill"), "executor keeps playwright-skill affinity");

  const maestroMd = fs.readFileSync(path.join(REPO_ROOT, "agents", "maestro.md"), "utf8");
  assert.match(maestroMd, /4.*planning\/research|up to \*\*4\*\*/i);
  assert.match(maestroMd, /Skills Loaded:/);
  assert.match(maestroMd, /more than 4/i);

  const agentsMd = fs.readFileSync(path.join(REPO_ROOT, "AGENTS.md"), "utf8");
  assert.match(agentsMd, /Max 1-4 per task/);
  assert.match(agentsMd, /Maestro may load more/i);
});

test("v2.9.4 privacy visibility: status-footer, factory-status.ps1, private.md, and unbackticked expanded /private", async () => {
  const tmp = makeTempDir("ocf-v294-priv-");
  const cfg = path.join(tmp, "cfg");
  const proj = path.join(tmp, "proj");
  const nowMs = Date.now();
  try {
    fs.mkdirSync(path.join(cfg, "telemetry"), { recursive: true });
    fs.mkdirSync(path.join(cfg, "agents"), { recursive: true });
    for (const af of ["maestro.md", "executor.md", "auditor.md"]) {
      fs.copyFileSync(path.join(REPO_ROOT, "agents", af), path.join(cfg, "agents", af));
    }
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(
      path.join(cfg, "opencode.json"),
      JSON.stringify({ model: "nvidia/demo", plugins: [] })
    );
    fs.writeFileSync(
      path.join(cfg, "opencode-fallback.jsonc"),
      JSON.stringify({ active_preset: "strict-free-no-copilot", fallback_models: ["nvidia/demo"], agents: {} })
    );

    // 1. Normal state (no file, no env)
    const rNorm = buildFullFactoryStatus({ configRoot: cfg, projectDir: proj, sessionID: "ses-a", nowMs, env: {} });
    assert.ok(rNorm.privacy, "status-footer --full must expose privacy object");
    assert.equal(rNorm.privacy.mode, "NORMAL");
    assert.equal(rNorm.privacy.corrupt, false);
    assert.equal(rNorm.privacy.activePrivateSessions, 0);
    assert.match(formatFullFactoryStatus(rNorm), /Privacy\s*:\s*NORMAL/);

    // 2. Active per-session private matching queried session
    fs.writeFileSync(
      path.join(cfg, "factory-privacy.state.json"),
      JSON.stringify({ schemaVersion: 1, updatedAt: nowMs, sessions: { "ses-a": nowMs + 600_000 } })
    );
    const rPriv = buildFullFactoryStatus({ configRoot: cfg, projectDir: proj, sessionID: "ses-a", nowMs, env: {} });
    assert.equal(rPriv.privacy.mode, "PRIVATE");
    assert.equal(rPriv.privacy.sessionPrivate, true);
    assert.equal(rPriv.privacy.activePrivateSessions, 1);
    assert.match(formatFullFactoryStatus(rPriv), /Privacy\s*:\s*PRIVATE/);

    // 3. Different session stays NORMAL with count of other private sessions
    const rOther = buildFullFactoryStatus({ configRoot: cfg, projectDir: proj, sessionID: "ses-b", nowMs, env: {} });
    assert.equal(rOther.privacy.mode, "NORMAL");
    assert.equal(rOther.privacy.sessionPrivate, false);
    assert.equal(rOther.privacy.activePrivateSessions, 1);
    assert.match(formatFullFactoryStatus(rOther), /Privacy\s*:\s*NORMAL/);

    // 4. Global env forces PRIVATE
    const rEnv = buildFullFactoryStatus({
      configRoot: cfg,
      projectDir: proj,
      sessionID: "ses-b",
      nowMs,
      env: { OPENCODE_PRIVACY_MODE: "true" },
    });
    assert.equal(rEnv.privacy.globalEnv, true);
    assert.equal(rEnv.privacy.mode, "PRIVATE");

    // 5. Corrupt privacy state fails closed (never claims NORMAL)
    fs.writeFileSync(path.join(cfg, "factory-privacy.state.json"), "{BROKEN");
    const rBad = buildFullFactoryStatus({ configRoot: cfg, projectDir: proj, sessionID: "ses-a", nowMs, env: {} });
    assert.equal(rBad.privacy.available, false);
    assert.equal(rBad.privacy.corrupt, true);
    assert.equal(rBad.privacy.mode, "FAIL_CLOSED");
    assert.match(formatFullFactoryStatus(rBad), /Privacy\s*:\s*FAIL_CLOSED/);

    // 6. factory-status.ps1 parity (corrupt -> FAIL_CLOSED)
    const psExe = process.platform === "win32" ? "powershell.exe" : "pwsh";
    const psBad = spawnSync(
      psExe,
      ["-NoProfile", "-File", path.join(REPO_ROOT, "workflow", "factory-status.ps1"), "-ConfigRoot", cfg, "-ProjectDir", proj, "-SessionId", "ses-a", "-OfflineCatalogOnly", "-Json"],
      { encoding: "utf8" }
    );
    assert.equal(psBad.status, 0, psBad.stderr);
    const psBadObj = JSON.parse(psBad.stdout);
    assert.equal(psBadObj.privacy.mode, "FAIL_CLOSED");
    assert.equal(psBadObj.privacy.corrupt, true);

    // 7. commands/private.md contract (bare $ARGUMENTS, header preserved, helper required)
    const privMd = fs.readFileSync(path.join(REPO_ROOT, "commands", "private.md"), "utf8");
    assert.match(privMd, /^#\s+`\/private`\s+\u2014\s+Per-Session Privacy Mode/m);
    assert.match(privMd, /^Mode request:\s+\$ARGUMENTS$/m);
    assert.doesNotMatch(privMd, /Mode request:\s+`\$ARGUMENTS`/);
    assert.ok(privMd.includes('node "$HOME/.config/opencode/lib/status-footer.js" --full --config-root "$HOME/.config/opencode" --project-dir .'));

    // 8. Expanded /private unbackticked parsing (status no-op, off disables, off-topic enables, empty enables)
    const plugDir = path.join(cfg, "plugins");
    const libDir = path.join(cfg, "lib");
    fs.mkdirSync(plugDir, { recursive: true });
    fs.mkdirSync(libDir, { recursive: true });
    fs.mkdirSync(path.join(cfg, "workflow"), { recursive: true });
    for (const f of fs.readdirSync(path.join(REPO_ROOT, "lib"))) {
      if (f.endsWith(".js")) fs.copyFileSync(path.join(REPO_ROOT, "lib", f), path.join(libDir, f));
    }
    const copiedPlug = path.join(plugDir, "factory-auto-router.js");
    fs.copyFileSync(path.join(REPO_ROOT, "plugins", "factory-auto-router.js"), copiedPlug);
    fs.writeFileSync(
      path.join(cfg, "workflow", "allowlist.json"),
      JSON.stringify({
        presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"] } },
        provider_policies: {
          nvidia: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: false },
          opencode: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, trains_on_data: "unknown" },
        },
        models: {
          "nvidia/safe": { cost_class: "zero_billing", family: "nemotron" },
          "opencode/unk": { cost_class: "zero_billing", family: "deepseek" },
        },
      })
    );
    fs.rmSync(path.join(cfg, "factory-privacy.state.json"), { force: true });
    const mod = await import(pathToFileURL(copiedPlug).href + `?priv=${Date.now()}`);
    const sessions = { s1: { model: { providerID: "opencode", id: "unk" } } };
    const hooks = {};
    const dispose = await mod.default.setup({
      location: { directory: proj },
      session: {
        hook: async (name, fn) => {
          hooks[name] = fn;
          return { dispose: async () => {} };
        },
        get: async ({ sessionID }) => sessions[sessionID],
        switchModel: async ({ sessionID, model }) => {
          sessions[sessionID].model = model;
        },
      },
    });
    try {
      const mkTpl = (arg) => `# \`/private\` \u2014 Per-Session Privacy Mode\n\nMode request: ${arg}\n`;
      // status on normal session must NOT turn privacy ON
      await hooks.prompt({ sessionID: "s1", prompt: { text: mkTpl("status") } });
      assert.equal(fs.existsSync(path.join(cfg, "factory-privacy.state.json")), false);
      // off-topic MUST turn privacy ON (exact match invariant)
      await hooks.prompt({ sessionID: "s1", prompt: { text: mkTpl("off-topic secret") } });
      assert.equal(sessions.s1.model.providerID, "nvidia");
      // exact off turns privacy OFF
      await hooks.prompt({ sessionID: "s1", prompt: { text: mkTpl("off") } });
      const postOff = buildFullFactoryStatus({ configRoot: cfg, projectDir: proj, sessionID: "s1", env: {} });
      assert.equal(postOff.privacy.sessionPrivate, false);
      // empty enables privacy ON
      await hooks.prompt({ sessionID: "s1", prompt: { text: mkTpl("") } });
      const postEmpty = buildFullFactoryStatus({ configRoot: cfg, projectDir: proj, sessionID: "s1", env: {} });
      assert.equal(postEmpty.privacy.sessionPrivate, true);
    } finally {
      if (typeof dispose === "function") await dispose();
      else if (dispose && typeof dispose.dispose === "function") await dispose.dispose();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.9.5 acquireSidecarLock retries transient NTFS EPERM/EBUSY open errors and still fails closed on persistent EPERM", () => {
  const tmp = makeTempDir("ocf-v295-lock-retry-");
  const statePath = path.join(tmp, "cd-state.json");
  try {
    // 1. Two transient EPERM errors on .lock (Windows delete-pending window) -> succeeds
    let transientHits = 0;
    const transientFs = {
      ...fs,
      openSync(targetPath, flags, mode) {
        if (String(targetPath).endsWith(".lock") && flags === "wx" && transientHits < 2) {
          transientHits += 1;
          const err = new Error("transient delete-pending lock");
          err.code = "EPERM";
          throw err;
        }
        return fs.openSync(targetPath, flags, mode);
      },
    };
    const nowMs = Date.now();
    const map = new Map([["provA/demo", nowMs + 60_000]]);
    saveCooldownState(statePath, map, nowMs, { fsOps: transientFs, lockTimeoutMs: 2000 });
    assert.equal(transientHits, 2);
    const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
    assert.equal(saved["provA/demo"], nowMs + 60_000);

    // 2. Persistent EPERM (real permission denied) -> fails closed with COOLDOWN_WRITE_ERROR
    const permDeniedFs = {
      ...fs,
      openSync(targetPath, flags, mode) {
        if (String(targetPath).endsWith(".lock") && flags === "wx") {
          const err = new Error("permission denied");
          err.code = "EPERM";
          throw err;
        }
        return fs.openSync(targetPath, flags, mode);
      },
    };
    assert.throws(
      () => saveCooldownState(path.join(tmp, "denied.json"), map, nowMs, { fsOps: permDeniedFs, lockTimeoutMs: 2000 }),
      (err) => err instanceof CooldownPersistenceError && err.code === "COOLDOWN_WRITE_ERROR"
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
