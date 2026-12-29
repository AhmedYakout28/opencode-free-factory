import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_PAID_REFERENCE_RATES,
  estimatePaidEquivalentUsd,
  extractProviderLimitsFromAllowlist,
  summarizeSessionTokenUsage,
  summarizeActiveQuotaRemaining,
  summarizeDailyQuotaUsage,
} from "../lib/telemetry.js";
import { TOOL_VERSION, parseCliArgs } from "../workflow/browser-qa.mjs";
import { selectSkillsForTask } from "../lib/skill-router.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function makeTempDir(prefix) {
  const base = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
}

test("v2.8 estimatePaidEquivalentUsd computes exact reference rates and returns null on empty", () => {
  assert.equal(estimatePaidEquivalentUsd(null), null);
  assert.equal(estimatePaidEquivalentUsd({ totalTokens: 0, inputTokens: 0, outputTokens: 0 }), null);

  const exact = estimatePaidEquivalentUsd({
    inputTokens: 1_000_000,
    outputTokens: 100_000,
    reasoningTokens: 100_000,
    cacheReadTokens: 500_000,
    cacheWriteTokens: 200_000,
    totalTokens: 1_900_000,
  });
  // 3.00 + 1.50 + 1.50 + 0.15 + 0.75 = 6.9000
  assert.equal(exact.estimatedUsd, 6.9);
  assert.equal(exact.actualDbCostUsd, 0);
  assert.equal(exact.isEstimate, true);
  assert.equal(exact.basis, "exact_token_components");
  assert.equal(exact.referenceTier, DEFAULT_PAID_REFERENCE_RATES.tier);

  const fallback = estimatePaidEquivalentUsd({ totalTokens: 100_000 });
  // (75000 * 3 + 25000 * 15) / 1e6 = 0.225 + 0.375 = 0.6000
  assert.equal(fallback.estimatedUsd, 0.6);
  assert.equal(fallback.basis, "blended_total_fallback");
});

test("v2.8 summarizeSessionTokenUsage rolls up parent + transitive children by role and excludes siblings", () => {
  const day = new Date().toISOString().slice(0, 10);
  const events = [
    {
      v: 1,
      ts: `${day}T10:00:00.000Z`,
      event: "session_step_completed",
      correlation: { sessionID: "ses-root", parentSessionID: null },
      data: {
        agent: "maestro",
        provider: "nvidia",
        model: "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
        inputTokens: 100_000,
        outputTokens: 10_000,
        reasoningTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: 110_000,
      },
    },
    {
      v: 1,
      ts: `${day}T10:01:00.000Z`,
      event: "session_step_completed",
      correlation: { sessionID: "ses-exec", parentSessionID: "ses-root" },
      data: {
        agent: "build",
        provider: "openrouter",
        model: "openrouter/demo:free",
        inputTokens: 200_000,
        outputTokens: 20_000,
        reasoningTokens: 5_000,
        cacheReadTokens: 50_000,
        cacheWriteTokens: 0,
        totalTokens: 275_000,
      },
    },
    {
      v: 1,
      ts: `${day}T10:02:00.000Z`,
      event: "session_step_completed",
      correlation: { sessionID: "ses-aud", parentSessionID: "ses-exec" },
      data: {
        agent: "auditor",
        provider: "kenari",
        model: "kenari/glm-4-7-flash:free",
        inputTokens: 50_000,
        outputTokens: 5_000,
        reasoningTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: 55_000,
      },
    },
    {
      v: 1,
      ts: `${day}T10:03:00.000Z`,
      event: "session_step_completed",
      correlation: { sessionID: "ses-other-sibling", parentSessionID: null },
      data: {
        agent: "maestro",
        provider: "nvidia",
        model: "nvidia/demo",
        inputTokens: 999_999,
        outputTokens: 1,
        totalTokens: 1_000_000,
      },
    },
  ];

  const summary = summarizeSessionTokenUsage(events, { sessionID: "ses-root" });
  assert.equal(summary.sessionID, "ses-root");
  assert.equal(summary.childSessionCount, 2);
  assert.equal(summary.hasTokenData, true);
  assert.equal(summary.totals.steps, 3);
  assert.equal(summary.totals.totalTokens, 440_000);
  assert.equal(summary.byRole.maestro.totalTokens, 110_000);
  assert.equal(summary.byRole.executor.totalTokens, 275_000);
  assert.equal(summary.byRole.auditor.totalTokens, 55_000);
  assert.equal(summary.activeModel, "kenari/glm-4-7-flash:free");
  assert.equal(summary.activeProvider, "kenari");
  assert.equal(summary.actualDbCostUsd, 0);
  // in: 350k*3=1.05, out+reas: 40k*15=0.60, cr: 50k*0.3=0.015 => 1.665
  assert.equal(summary.paidEquivalent.estimatedUsd, 1.665);

  const empty = summarizeSessionTokenUsage([{ v: 1, ts: `${day}T10:00:00Z`, event: "auto_route", correlation: { sessionID: "s-empty" }, data: { model: "kenari/glm-4-7-flash:free" } }]);
  assert.equal(empty.hasTokenData, false);
  assert.equal(empty.paidEquivalent, null);
});

test("v2.8 summarizeActiveQuotaRemaining handles rpd, tpd, monthly_request_cap, unlimited, and cooldown", () => {
  const day = new Date().toISOString().slice(0, 10);
  const nowMs = Date.now();
  const allowlist = {
    provider_policies: {
      kenari: { limits: { rpd: 50 } },
      vaaya: { limits: { tokens_per_day: 200_000, rpm: 30 } },
      cohere: { limits: { monthly_request_cap: 1000 } },
      nvidia: {},
    },
  };
  const limits = extractProviderLimitsFromAllowlist(allowlist);
  const events = [
    { v: 1, ts: `${day}T09:00:00Z`, event: "auto_route", data: { provider: "kenari", target: "kenari/glm-4-7-flash:free" } },
    { v: 1, ts: `${day}T09:01:00Z`, event: "auto_route", data: { provider: "kenari", target: "kenari/glm-4-7-flash:free" } },
    { v: 1, ts: `${day}T09:02:00Z`, event: "session_step_completed", data: { provider: "vaaya", model: "vaaya/demo:free", totalTokens: 50_000 } },
  ];
  const dq = summarizeDailyQuotaUsage(events, { dayUtc: day, providerLimits: limits });

  const qKenari = summarizeActiveQuotaRemaining({
    dailyQuota: dq,
    activeModel: "kenari/glm-4-7-flash:free#high",
    cooldownMap: new Map([["kenari/glm-4-7-flash:free", nowMs + 60_000]]),
    providerLimits: limits,
    nowMs,
  });
  assert.equal(qKenari.activeProvider, "kenari");
  assert.equal(qKenari.activeModel, "kenari/glm-4-7-flash:free");
  assert.equal(qKenari.usedRequestsToday, 2);
  assert.equal(qKenari.remainingRequests, 48);
  assert.equal(qKenari.pctRequestsRemaining, 96);
  assert.equal(qKenari.inCooldown, true);
  assert.ok(qKenari.cooldownRemainingMs > 0);

  const qVaaya = summarizeActiveQuotaRemaining({
    dailyQuota: dq,
    activeModel: "vaaya/demo:free",
    providerLimits: limits,
    nowMs,
  });
  assert.equal(qVaaya.remainingTokens, 150_000);
  assert.equal(qVaaya.pctTokensRemaining, 75);
  assert.equal(qVaaya.inCooldown, false);

  const qCohere = summarizeActiveQuotaRemaining({
    dailyQuota: dq,
    activeModel: "cohere/north-mini-code-1.0",
    providerLimits: limits,
    nowMs,
  });
  assert.equal(qCohere.remainingRequests, null);
  assert.match(qCohere.statusNote, /1000 req\/mo/);

  const qNvidia = summarizeActiveQuotaRemaining({
    dailyQuota: dq,
    activeModel: "nvidia/demo",
    providerLimits: limits,
    nowMs,
  });
  assert.equal(qNvidia.remainingRequests, null);
  assert.match(qNvidia.statusNote, /No documented daily cap/i);
});

test("v2.8 factory-status.ps1 -Json matches JS lib/telemetry.js parity and prints human summary lines", () => {
  const tmp = makeTempDir("ocf-v28-status-");
  try {
    const telDir = path.join(tmp, "telemetry");
    const wfDir = path.join(tmp, "workflow");
    const agDir = path.join(tmp, "agents");
    const libDir = path.join(tmp, "lib");
    const plugDir = path.join(tmp, "plugins");
    fs.mkdirSync(telDir, { recursive: true });
    fs.mkdirSync(wfDir, { recursive: true });
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(libDir, { recursive: true });
    fs.mkdirSync(plugDir, { recursive: true });
    for (const af of ["maestro.md", "executor.md", "auditor.md"]) {
      fs.copyFileSync(path.join(repoRoot, "agents", af), path.join(agDir, af));
    }
    for (const lf of [
      "cooldown-fallback.js",
      "workspace-guard.js",
      "executor-guard.js",
      "telemetry.js",
      "output-compressor.js",
      "checkpoint.js",
      "watchdog.js",
      "skill-router.js",
    ]) {
      fs.copyFileSync(path.join(repoRoot, "lib", lf), path.join(libDir, lf));
    }
    fs.copyFileSync(path.join(repoRoot, "plugins", "factory-auto-router.js"), path.join(plugDir, "factory-auto-router.js"));
    fs.copyFileSync(path.join(repoRoot, "opencode-fallback.jsonc"), path.join(tmp, "opencode-fallback.jsonc"));

    const day = new Date().toISOString().slice(0, 10);
    const allowlist = {
      provider_policies: {
        kenari: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, trains_on_data: "unknown", limits: { rpd: 50 } },
      },
      models: {},
    };
    fs.writeFileSync(path.join(wfDir, "allowlist.json"), JSON.stringify(allowlist, null, 2));
    fs.writeFileSync(path.join(tmp, "opencode.json"), JSON.stringify({ model: "kenari/glm-4-7-flash:free", plugins: [] }));

    const events = [
      {
        v: 1,
        ts: `${day}T11:00:00.000Z`,
        event: "auto_route",
        correlation: { sessionID: "s-main", parentSessionID: null },
        data: { agent: "maestro", provider: "kenari", target: "kenari/glm-4-7-flash:free" },
      },
      {
        v: 1,
        ts: `${day}T11:00:05.000Z`,
        event: "session_step_completed",
        correlation: { sessionID: "s-main", parentSessionID: null },
        data: { agent: "maestro", provider: "kenari", model: "kenari/glm-4-7-flash:free", inputTokens: 100_000, outputTokens: 10_000, totalTokens: 110_000 },
      },
      {
        v: 1,
        ts: `${day}T11:00:10.000Z`,
        event: "session_step_completed",
        correlation: { sessionID: "s-child", parentSessionID: "s-main" },
        data: { agent: "executor", provider: "kenari", model: "kenari/glm-4-7-flash:free", inputTokens: 200_000, outputTokens: 20_000, totalTokens: 220_000 },
      },
    ];
    fs.writeFileSync(path.join(telDir, "events.jsonl"), events.map((e) => JSON.stringify(e)).join("\n") + "\n");

    const jsLimits = extractProviderLimitsFromAllowlist(allowlist);
    const jsSession = summarizeSessionTokenUsage(events, { sessionID: "s-main" });
    const jsDaily = summarizeDailyQuotaUsage(events, { dayUtc: day, providerLimits: jsLimits });
    const jsQuota = summarizeActiveQuotaRemaining({
      dailyQuota: jsDaily,
      activeModel: jsSession.activeModel,
      providerLimits: jsLimits,
    });

    const psScript = path.join(repoRoot, "workflow", "factory-status.ps1");
    const jsonRes = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-File", psScript, "-ConfigRoot", tmp, "-ProjectDir", tmp, "-SessionId", "s-main", "-Json", "-OfflineCatalogOnly"],
      { encoding: "utf8" }
    );
    assert.equal(jsonRes.status, 0, jsonRes.stderr || jsonRes.stdout);
    const parsed = JSON.parse(jsonRes.stdout);
    assert.equal(parsed.telemetry.sessionUsage.totals.totalTokens, jsSession.totals.totalTokens);
    assert.equal(parsed.telemetry.sessionUsage.byRole.maestro.totalTokens, jsSession.byRole.maestro.totalTokens);
    assert.equal(parsed.telemetry.sessionUsage.byRole.executor.totalTokens, jsSession.byRole.executor.totalTokens);
    assert.equal(parsed.telemetry.sessionUsage.paidEquivalent.estimatedUsd, jsSession.paidEquivalent.estimatedUsd);
    assert.equal(parsed.telemetry.activeQuota.remainingRequests, jsQuota.remainingRequests);

    const textRes = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-File", psScript, "-ConfigRoot", tmp, "-ProjectDir", tmp, "-SessionId", "s-main", "-OfflineCatalogOnly"],
      { encoding: "utf8" }
    );
    assert.equal(textRes.status, 0, textRes.stderr || textRes.stdout);
    assert.match(textRes.stdout, /SessionTok\s*:/);
    assert.match(textRes.stdout, /PaidEquiv\s*:/);
    assert.match(textRes.stdout, /ActiveQuota:/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.8 standalone browser-qa.mjs CLI exposes --help, --version, --arabic-rtl and package.json bin", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  assert.equal(pkg.bin["arabic-rtl-qa"], "./workflow/browser-qa.mjs");
  assert.equal(pkg.bin["factory-browser-qa"], "./workflow/browser-qa.mjs");

  const bqaPath = path.join(repoRoot, "workflow", "browser-qa.mjs");
  const firstLine = fs.readFileSync(bqaPath, "utf8").split(/\r?\n/)[0];
  assert.equal(firstLine, "#!/usr/bin/env node");

  assert.equal(parseCliArgs(["--help"]).help, true);
  assert.equal(parseCliArgs(["--version"]).version, true);
  const rtlOpts = parseCliArgs(["--dir", ".", "--arabic-rtl"]);
  assert.equal(rtlOpts.expectRtl, true);
  assert.equal(rtlOpts.arabicRtl, true);

  const helpRun = spawnSync(process.execPath, [bqaPath, "--help"], { encoding: "utf8" });
  assert.equal(helpRun.status, 0);
  assert.match(helpRun.stdout, /--arabic-rtl/);

  const verRun = spawnSync(process.execPath, [bqaPath, "--version", "--json"], { encoding: "utf8" });
  assert.equal(verRun.status, 0);
  const verJson = JSON.parse(verRun.stdout);
  assert.equal(verJson.name, "arabic-rtl-qa");
  assert.equal(verJson.version, TOOL_VERSION);
});

test("v2.8 On-Demand Capability Pack routes via keywords only and install script lists all 5 skills", () => {
  const capabilityCatalog = [
    { name: "concise-output", description: "concise" },
    { name: "systematic-debugging", description: "debug" },
    { name: "strict-verification", description: "verify" },
    { name: "agent-reach", description: "search web, reddit, youtube, x" },
    { name: "playwright-skill", description: "playwright browser e2e" },
    { name: "defuddle", description: "html to markdown" },
    { name: "context7-mcp", description: "library docs lookup" },
    { name: "context-mode", description: "sandbox bulky logs" },
  ];

  const plain = selectSkillsForTask({
    role: "executor",
    taskText: "fix null check in auth.js",
    installedSkills: capabilityCatalog,
  });
  const plainNames = plain.recommended.map((s) => s.name);
  for (const cap of ["agent-reach", "playwright-skill", "defuddle", "context7-mcp", "context-mode"]) {
    assert.ok(!plainNames.includes(cap), `Plain prompt should not load on-demand skill ${cap}`);
  }

  const cases = [
    { prompt: "search youtube and reddit discussions via agent-reach", expect: "agent-reach" },
    { prompt: "use defuddle to scrape html to markdown article", expect: "defuddle" },
    { prompt: "check context7 library docs for api reference", expect: "context7-mcp" },
    { prompt: "use context-mode to index logs from bulky log output", expect: "context-mode" },
    { prompt: "run browser-use playwright e2e viewport check", expect: "playwright-skill" },
  ];
  for (const c of cases) {
    const res = selectSkillsForTask({
      role: "executor",
      taskText: c.prompt,
      installedSkills: capabilityCatalog,
    });
    const names = res.recommended.map((s) => s.name);
    assert.ok(names.length <= 4, `Skill count exceeded cap 4 for: ${c.prompt}`);
    assert.ok(names.includes(c.expect), `Expected ${c.expect} in [${names.join(", ")}] for: ${c.prompt}`);
  }

  const listScript = path.join(repoRoot, "workflow", "install-community-skills.ps1");
  const listRes = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-File", listScript, "-Pack", "Capability", "-List"],
    { encoding: "utf8" }
  );
  assert.equal(listRes.status, 0, listRes.stderr || listRes.stdout);
  for (const expectedId of ["agent-reach", "playwright-skill", "defuddle", "context7-mcp", "context-mode"]) {
    assert.match(listRes.stdout, new RegExp(expectedId), `Missing ${expectedId} in -Pack Capability -List`);
  }
});
