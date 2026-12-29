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

test("v2.7.1 connect-free-providers.ps1 includes vaaya, ovhcloud, cloudflare-ai, pendra, llm7, and agnes", () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1"), "utf8");
  for (const id of ["pendra", "llm7", "agnes", "vaaya", "ovhcloud", "cloudflare-ai"]) {
    assert.match(raw, new RegExp(`Id\\s*=\\s*'${id}'`), `Expected provider '${id}' in connect-free-providers.ps1`);
  }
});

test("v2.7.1 allowlist.json keeps agnes marked trains_on_data=true and admits 5 verified coding-glm/agnes models", () => {
  const al = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  assert.equal(al.provider_policies.agnes.admission, "admitted");
  assert.equal(al.provider_policies.agnes.hard_stop_verified, true);
  assert.equal(al.provider_policies.agnes.trains_on_data, true);
  for (const id of [
    "aihubmix/coding-glm-5.3-free",
    "aihubmix/coding-glm-5.3-flash-free",
    "aihubmix/coding-glm-5.2-free",
    "agnes/agnes-3.0-flash",
    "agnes/agnes-2.5-flash",
  ]) {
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
    assert.match(okRun.stdout, /\[1\/\d+\] Provider: nvidia /);
    assert.match(okRun.stdout, /\[3\/\d+\] Provider: kilo /);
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

test("v2.7.6 wizard excludes modelscope/bothub, admits requesty/kenari, and keeps tokenrouter/zenmux candidate", () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1"), "utf8");
  assert.doesNotMatch(raw, /Id\s*=\s*'modelscope'/);
  assert.doesNotMatch(raw, /Id\s*=\s*'bothub'/);
  for (const id of ["tokenrouter", "kenari", "zenmux", "requesty"]) {
    assert.match(raw, new RegExp(`Id\\s*=\\s*'${id}'`), `Expected '${id}' in connect-free-providers.ps1`);
  }
  const al = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  assert.equal(al.provider_policies.modelscope.admission, "excluded");
  assert.equal(al.provider_policies.bothub.admission, "excluded");
  assert.equal(al.provider_policies.requesty.admission, "admitted");
  assert.equal(al.provider_policies.kenari.admission, "admitted");
  assert.equal(al.provider_policies.kenari.quota_tier, "scarce");
  assert.equal(al.provider_policies.tokenrouter.admission, "candidate");
  assert.equal(al.provider_policies.zenmux.admission, "candidate");
  for (const id of [
    "requesty/gemma-4-31b-it",
    "requesty/nemotron-3-nano-omni-30b-a3b-reasoning",
    "kenari/glm-4-7-flash:free",
    "kenari/solar-mini-4-5:free",
    "kenari/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  ]) {
    assert.ok(al.models[id], `Expected verified model '${id}' in allowlist.json`);
    assert.equal(al.models[id].cost_class, "zero_billing");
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
