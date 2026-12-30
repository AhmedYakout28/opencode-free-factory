import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  WorkspaceContainmentError,
  evaluateShellWorkspaceAccess,
} from "../lib/workspace-guard.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("v2.7.1 factory runtime helpers are read-only allowed via $HOME/.config/opencode while other paths stay blocked", () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "ocf-v271-assets-"));
  const activeRoot = path.join(tmpBase, "project");
  const cfgRoot = path.join(os.homedir(), ".config", "opencode");
  fs.mkdirSync(activeRoot, { recursive: true });
  try {
    const allowedCmds = [
      'node "$HOME/.config/opencode/lib/workspace-snapshot.js" create --repo-dir . --work-dir .opencode/work/demo --phase phase-1',
      'node "$HOME/.config/opencode/lib/verification-receipt.js" --work-dir .opencode/work/demo --repo-dir . --input-json receipt.json',
      'node "$HOME/.config/opencode/lib/status-footer.js" --work-dir .opencode/work/demo --config-root "$HOME/.config/opencode" --model opencode/auto --skills 2',
      'node "$HOME/.config/opencode/workflow/browser-qa.mjs" --dir dist --expect-rtl',
    ];
    for (const command of allowedCmds) {
      assert.doesNotThrow(
        () =>
          evaluateShellWorkspaceAccess({
            command,
            launchDir: activeRoot,
            activeRoot,
            configRoot: cfgRoot,
          }),
        `Expected allowed helper command: ${command}`
      );
    }

    assert.throws(
      () =>
        evaluateShellWorkspaceAccess({
          command: 'echo x > "$HOME/.config/opencode/lib/workspace-snapshot.js"',
          launchDir: activeRoot,
          activeRoot,
          configRoot: cfgRoot,
        }),
      (err) => err instanceof WorkspaceContainmentError && err.reason === "factory_asset_readonly"
    );

    assert.throws(
      () =>
        evaluateShellWorkspaceAccess({
          command: 'ls "$HOME/.config/opencode"',
          launchDir: activeRoot,
          activeRoot,
          configRoot: cfgRoot,
        }),
      (err) => err instanceof WorkspaceContainmentError && err.reason === "shell_home_traversal"
    );

    assert.throws(
      () =>
        evaluateShellWorkspaceAccess({
          command: 'cat "$HOME/.config/opencode/opencode.json"',
          launchDir: activeRoot,
          activeRoot,
          configRoot: cfgRoot,
        }),
      (err) => err instanceof WorkspaceContainmentError && err.reason === "shell_home_traversal"
    );
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test("v2.7.1 agents/maestro.md stays strictly read-only with edit/shell denied outside work artifacts and read-only helpers", () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, "agents", "maestro.md"), "utf8");
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(fmMatch, "maestro.md must contain YAML frontmatter");
  const fm = fmMatch[1];

  assert.match(fm, /action:\s*edit\s+resource:\s*"\*"\s+effect:\s*deny/);
  assert.match(fm, /action:\s*edit\s+resource:\s*"\.opencode\/work\/\*\*"\s+effect:\s*allow/);
  assert.match(fm, /action:\s*shell\s+resource:\s*"\*"\s+effect:\s*deny/);
  for (const pat of [
    "workspace-snapshot.js",
    "verification-receipt.js",
    "status-footer.js",
    "git status*",
    "git diff*",
    "git log*",
  ]) {
    assert.ok(fm.includes(pat), `maestro.md permissions must allow read-only/helper '${pat}'`);
  }
  assert.match(raw, /STRICTLY READ-ONLY/);
  assert.match(raw, /delegate EVERY code\/file modification or implementation task to `executor`/);
});

test("v2.7.1 connect-free-providers.ps1 includes vaaya, ovhcloud, cloudflare-ai, pendra, and agnes (llm7 removed in v2.9.7)", () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1"), "utf8");
  for (const id of ["pendra", "agnes", "vaaya", "ovhcloud", "cloudflare-ai"]) {
    assert.match(raw, new RegExp(`Id\\s*=\\s*'${id}'`), `Expected provider '${id}' in connect-free-providers.ps1`);
  }
  assert.doesNotMatch(raw, /Id\s*=\s*'llm7'/, "llm7 removed in v2.9.7");
});

test("v2.7.1 allowlist.json keeps agnes marked trains_on_data=true/admitted and excludes aihubmix paywall models", () => {
  const al = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  assert.equal(al.provider_policies.agnes.admission, "admitted");
  assert.equal(al.provider_policies.agnes.hard_stop_verified, true);
  assert.equal(al.provider_policies.agnes.trains_on_data, true);
  assert.equal(al.provider_policies.aihubmix.admission, "excluded");
  assert.equal(al.provider_policies.aihubmix.billing_required, true);
  for (const id of [
    "aihubmix/coding-glm-5.3-free",
    "aihubmix/coding-glm-5.3-flash-free",
    "aihubmix/coding-glm-5.2-free",
  ]) {
    assert.equal(Boolean(al.models[id]), false, `Expected '${id}' removed from allowlist.models`);
    assert.ok(al.excluded_broken_models[id], `Expected '${id}' documented in excluded_broken_models`);
  }
  for (const id of ["agnes/agnes-3.0-flash", "agnes/agnes-2.5-flash"]) {
    assert.ok(al.models[id], `Expected admitted model '${id}' in allowlist.json`);
    assert.equal(al.models[id].cost_class, "zero_billing");
    assert.equal(Boolean(al.excluded_broken_models[id]), false, `Expected '${id}' removed from excluded_broken_models`);
  }
});

test("v2.7.2 isolated probes pass --standalone immediately after run", () => {
  for (const rel of ["workflow/sync-providers.ps1", "workflow/connect-free-providers.ps1"]) {
    const raw = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    assert.match(raw, /@\('run',\s*'--standalone',\s*'--auto',\s*'--archived'/, `Expected 'run', '--standalone' in ${rel}`);
  }
});

test("v2.7.3 connect-free-providers.ps1 -Providers normalizes comma list, implies reconnect, and rejects unknown IDs", () => {
  const script = path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1");
  const tmpBin = fs.mkdtempSync(path.join(os.tmpdir(), "ocf-v273-cli-"));
  try {
    const mockCmd = path.join(tmpBin, "opencode-mock.cmd");
    fs.writeFileSync(
      mockCmd,
      [
        "@echo off",
        "if \"%1\"==\"auth\" if \"%2\"==\"export\" (",
        "  echo [{\"id\":\"k1\",\"integrationID\":\"nvidia\",\"value\":{\"type\":\"api\"}},{\"id\":\"k2\",\"integrationID\":\"kilo\",\"value\":{\"type\":\"api\"}}]",
        "  exit /b 0",
        ")",
        "exit /b 0",
      ].join("\r\n"),
      "utf8"
    );
    const okRun = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Providers", "nvidia,kilo", "-CliPath", mockCmd, "-WhatIf"],
      { encoding: "utf8", timeout: 25000 }
    );
    assert.equal(okRun.status, 0, `Expected exit 0 for valid -Providers list, got ${okRun.status}: ${okRun.stdout}\n${okRun.stderr}`);
    assert.match(okRun.stdout, /Target Group: All \(2 providers\)/);
    assert.match(okRun.stdout, /\[1\/2\] Provider: nvidia /);
    assert.match(okRun.stdout, /\[2\/2\] Provider: kilo /);
    assert.match(okRun.stdout, /Reconnecting 'nvidia'/);
    assert.match(okRun.stdout, /Reconnecting 'kilo'/);
    assert.doesNotMatch(okRun.stdout, /\[SKIP\].*nvidia/);
    assert.doesNotMatch(okRun.stdout, /\[SKIP\].*kilo/);

    const badRun = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Providers", "nonexistent_xyz", "-CliPath", mockCmd, "-WhatIf"],
      { encoding: "utf8", timeout: 25000 }
    );
    assert.notEqual(badRun.status, 0, "Expected non-zero exit for unknown provider ID");
    assert.match(badRun.stdout, /Unknown provider\(s\): nonexistent_xyz/);
    assert.match(badRun.stdout, /Valid IDs:.*unorouter.*tokenrouter/);
  } finally {
    fs.rmSync(tmpBin, { recursive: true, force: true });
  }
});

test("v2.7.6 wizard excludes modelscope/bothub/requesty, admits kenari, and keeps tokenrouter/zenmux candidate", () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1"), "utf8");
  assert.doesNotMatch(raw, /Id\s*=\s*'modelscope'/);
  assert.doesNotMatch(raw, /Id\s*=\s*'bothub'/);
  assert.doesNotMatch(raw, /Id\s*=\s*'requesty'/);
  for (const id of ["tokenrouter", "kenari", "zenmux"]) {
    assert.match(raw, new RegExp(`Id\\s*=\\s*'${id}'`), `Expected '${id}' in connect-free-providers.ps1`);
  }
  const al = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  assert.equal(al.provider_policies.modelscope.admission, "excluded");
  assert.equal(al.provider_policies.bothub.admission, "excluded");
  assert.equal(al.provider_policies.requesty.admission, "excluded");
  assert.equal(al.provider_policies.requesty.billing_required, true);
  assert.equal(al.provider_policies.kenari.admission, "admitted");
  assert.equal(al.provider_policies.kenari.quota_tier, "scarce");
  assert.equal(al.provider_policies.tokenrouter.admission, "candidate");
  assert.equal(al.provider_policies.zenmux.admission, "candidate");
  for (const id of [
    "kenari/glm-4-7-flash:free",
    "kenari/solar-mini-4-5:free",
    "kenari/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  ]) {
    assert.ok(al.models[id], `Expected verified model '${id}' in allowlist.json`);
    assert.equal(al.models[id].cost_class, "zero_billing");
  }
  for (const id of [
    "requesty/gemma-4-31b-it",
    "requesty/nemotron-3-nano-omni-30b-a3b-reasoning",
  ]) {
    assert.equal(Boolean(al.models[id]), false, `Expected '${id}' removed from allowlist.models`);
    assert.ok(al.excluded_broken_models[id], `Expected '${id}' in excluded_broken_models`);
  }
});

test("v2.7.7 meganova is admitted with verified zero-billing model and excluded under /private", () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1"), "utf8");
  assert.match(raw, /Id\s*=\s*'meganova'/);
  const al = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  assert.equal(al.provider_policies.meganova.admission, "admitted");
  assert.equal(al.provider_policies.meganova.hard_stop_verified, true);
  assert.equal(al.provider_policies.meganova.card_required, false);
  assert.equal(al.provider_policies.meganova.trains_on_data, "unknown");
  const mod = al.models["meganova/mistralai/Mistral-Small-3.2-24B-Instruct-2506"];
  assert.ok(mod, "Expected verified meganova model in allowlist.json");
  assert.equal(mod.cost_class, "zero_billing");
});

test("status-footer --full is allowlisted by workspace-guard while chaining and direct config reads stay blocked", () => {
  const baseTmp = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  const tmpBase = fs.mkdtempSync(path.join(baseTmp, "ocf-sf-guard-"));
  const activeRoot = path.join(tmpBase, "project");
  const cfgRoot = path.join(os.homedir(), ".config", "opencode");
  fs.mkdirSync(activeRoot, { recursive: true });
  try {
    for (const command of [
      'node "$HOME/.config/opencode/lib/status-footer.js" --full --config-root "$HOME/.config/opencode" --project-dir .',
      'node "$HOME/.config/opencode/lib/status-footer.js" --full --config-root "$HOME/.config/opencode" --project-dir . --session ses_123',
    ]) {
      assert.doesNotThrow(() =>
        evaluateShellWorkspaceAccess({
          command,
          launchDir: activeRoot,
          activeRoot,
          configRoot: cfgRoot,
        })
      );
    }

    for (const suffix of [" ; echo x", " && echo x", " | cat", " > out.txt"]) {
      assert.throws(
        () =>
          evaluateShellWorkspaceAccess({
            command:
              'node "$HOME/.config/opencode/lib/status-footer.js" --full --config-root "$HOME/.config/opencode" --project-dir .' +
              suffix,
            launchDir: activeRoot,
            activeRoot,
            configRoot: cfgRoot,
          }),
        (err) => err instanceof WorkspaceContainmentError
      );
    }

    for (const badCmd of [
      'cat "$HOME/.config/opencode/opencode-fallback.jsonc"',
      'cat "$HOME/.config/opencode/service.json"',
    ]) {
      assert.throws(
        () =>
          evaluateShellWorkspaceAccess({
            command: badCmd,
            launchDir: activeRoot,
            activeRoot,
            configRoot: cfgRoot,
          }),
        (err) => err instanceof WorkspaceContainmentError
      );
    }
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test("status-footer --full reports accurate preset, cooldown, lease, daily quota, session tokens, USD estimate, active quota, and degrades cleanly to n/a", () => {
  const baseTmp = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  const tmpBase = fs.mkdtempSync(path.join(baseTmp, "ocf-sf-full-"));
  const cfgRoot = path.join(tmpBase, "cfg");
  const projDir = path.join(tmpBase, "proj");
  const helper = path.join(REPO_ROOT, "lib", "status-footer.js");
  const today = new Date().toISOString().slice(0, 10);
  const nowMs = Date.now();
  try {
    fs.mkdirSync(path.join(cfgRoot, "workflow"), { recursive: true });
    fs.mkdirSync(path.join(cfgRoot, "telemetry"), { recursive: true });
    fs.mkdirSync(projDir, { recursive: true });

    fs.writeFileSync(
      path.join(cfgRoot, "opencode-fallback.jsonc"),
      JSON.stringify({
        active_preset: "strict-free-no-copilot",
        fallback_models: ["nvidia/demo-a", "openrouter/demo-b"],
        agents: {
          maestro: { fallback_models: ["nvidia/demo-a"] },
          executor: { fallback_models: ["openrouter/demo-b"] },
        },
      })
    );
    fs.writeFileSync(
      path.join(cfgRoot, "workflow", "allowlist.json"),
      JSON.stringify({
        provider_policies: {
          openrouter: { limits: { rpd: 50, tpd: 100000 } },
        },
      })
    );
    fs.writeFileSync(
      path.join(cfgRoot, "factory-auto-cooldown.state.json"),
      JSON.stringify({
        "opencode/flint-v1.1-free": nowMs + 600_000,
      })
    );
    fs.writeFileSync(
      path.join(cfgRoot, "factory-executor-lock.state.json"),
      JSON.stringify({
        leaseId: "lease-1",
        pid: process.pid,
        agent: "executor",
        sessionID: "ses-child-exec",
      })
    );
    const events = [
      {
        v: 1,
        ts: `${today}T10:00:00.000Z`,
        event: "auto_route",
        category: "routing",
        correlation: { sessionID: "ses-root", parentSessionID: null },
        data: { role: "maestro", target: "openrouter/demo-b", provider: "openrouter", score: 88 },
      },
      {
        v: 1,
        ts: `${today}T10:01:00.000Z`,
        event: "session_step_completed",
        category: "session",
        correlation: { sessionID: "ses-root", parentSessionID: null },
        data: {
          agent: "maestro",
          provider: "openrouter",
          model: "openrouter/demo-b",
          inputTokens: 100_000,
          outputTokens: 10_000,
          totalTokens: 110_000,
        },
      },
      {
        v: 1,
        ts: `${today}T10:02:00.000Z`,
        event: "session_step_completed",
        category: "session",
        correlation: { sessionID: "ses-child-exec", parentSessionID: "ses-root" },
        data: {
          agent: "executor",
          provider: "openrouter",
          model: "openrouter/demo-b",
          inputTokens: 200_000,
          outputTokens: 20_000,
          totalTokens: 220_000,
        },
      },
      {
        v: 1,
        ts: `${today}T10:03:00.000Z`,
        event: "session_step_completed",
        category: "session",
        correlation: { sessionID: "ses-child-aud", parentSessionID: "ses-root" },
        data: {
          agent: "auditor",
          provider: "openrouter",
          model: "openrouter/demo-b",
          inputTokens: 50_000,
          outputTokens: 5_000,
          totalTokens: 55_000,
        },
      },
    ];
    fs.writeFileSync(
      path.join(cfgRoot, "telemetry", "events.jsonl"),
      events.map((e) => JSON.stringify(e)).join("\n") + "\n"
    );

    const jsonRun = spawnSync(
      process.execPath,
      [helper, "--full", "--config-root", cfgRoot, "--project-dir", projDir, "--day", today, "--json"],
      { encoding: "utf8" }
    );
    assert.equal(jsonRun.status, 0, jsonRun.stderr);
    const report = JSON.parse(jsonRun.stdout);
    assert.equal(report.routing.activePreset, "strict-free-no-copilot");
    assert.equal(report.routing.globalChainLength, 2);
    assert.equal(report.cooldowns.active.length, 1);
    assert.equal(report.cooldowns.active[0].target, "opencode/flint-v1.1-free");
    assert.equal(report.lease.active, true);
    assert.equal(report.lease.agent, "executor");
    assert.equal(report.dailyQuota.totals.requests, 1);
    assert.equal(report.sessionTokens.sessionID, "ses-root");
    assert.equal(report.sessionTokens.totals.totalTokens, 385_000);
    assert.equal(report.sessionTokens.byRole.maestro.totalTokens, 110_000);
    assert.equal(report.sessionTokens.byRole.executor.totalTokens, 220_000);
    assert.equal(report.sessionTokens.byRole.auditor.totalTokens, 55_000);
    assert.equal(report.sessionTokens.childSessionCount, 2);
    assert.equal(report.sessionTokens.paidEquivalent.actualDbCostUsd, 0);
    assert.ok(report.sessionTokens.paidEquivalent.estimatedUsd > 0);
    assert.equal(report.activeQuota.activeProvider, "openrouter");
    assert.equal(report.activeQuota.remainingRequests, 47);

    const textRun = spawnSync(
      process.execPath,
      [helper, "--full", "--config-root", cfgRoot, "--project-dir", projDir, "--day", today],
      { encoding: "utf8" }
    );
    assert.equal(textRun.status, 0, textRun.stderr);
    assert.match(textRun.stdout, /Preset\s*:\s*strict-free-no-copilot/);
    assert.match(textRun.stdout, /SessionTok\s*:\s*ses-root \| total=385000 tok/);
    assert.match(textRun.stdout, /PaidEquiv\s*:.*\$0\.0000 actual DB cost/);
    assert.match(textRun.stdout, /ActiveQuota:\s*openrouter\/demo-b \(openrouter\)/);

    // Missing / corrupt telemetry degrades cleanly to n/a
    fs.writeFileSync(path.join(cfgRoot, "telemetry", "events.jsonl"), "NOT_JSON\n");
    const corruptRun = spawnSync(
      process.execPath,
      [helper, "--full", "--config-root", cfgRoot, "--project-dir", projDir, "--day", today],
      { encoding: "utf8" }
    );
    assert.equal(corruptRun.status, 0, corruptRun.stderr);
    assert.match(corruptRun.stdout, /Compression:\s*n\/a/);
    assert.match(corruptRun.stdout, /SessionTok\s*:\s*n\/a/);
    assert.match(corruptRun.stdout, /PaidEquiv\s*:\s*n\/a/);

    fs.rmSync(path.join(cfgRoot, "telemetry"), { recursive: true, force: true });
    const missingRun = spawnSync(
      process.execPath,
      [helper, "--full", "--config-root", cfgRoot, "--project-dir", projDir, "--day", today],
      { encoding: "utf8" }
    );
    assert.equal(missingRun.status, 0, missingRun.stderr);
    assert.match(missingRun.stdout, /Telemetry\s*:\s*n\/a/);
    assert.match(missingRun.stdout, /SessionTok\s*:\s*n\/a/);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test("commands/factory-status.md uses installed status-footer.js --full helper without direct ~/.config/opencode reads", () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, "commands", "factory-status.md"), "utf8");
  assert.ok(
    raw.includes('node "$HOME/.config/opencode/lib/status-footer.js" --full --config-root "$HOME/.config/opencode" --project-dir .'),
    "factory-status.md must invoke installed status-footer.js --full"
  );
  assert.doesNotMatch(raw, /node\s+~\/\.config\/opencode/);
  assert.doesNotMatch(raw, /Check OpenCode factory runtime files under `~\/\.config\/opencode\/`/);
});
