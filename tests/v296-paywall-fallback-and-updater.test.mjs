import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isRetryableFallbackError, parseCooldownFromError } from "../lib/cooldown-fallback.js";
import {
  compareSemver,
  readUpdateNotice,
  buildFullFactoryStatus,
  formatFullFactoryStatus,
} from "../lib/status-footer.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTempDir(prefix) {
  const base = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
}

test("v2.9.6 billing/recharge/top-up errors trigger retryable provider-wide long cooldown while generic 403/400 stay non-retryable", () => {
  const aihubErr = "accounts that have not been recharged can only try 10 times https://console.aihubmix.com/topup";
  assert.equal(isRetryableFallbackError({ message: aihubErr }), true);
  assert.equal(isRetryableFallbackError({ status: 403, message: aihubErr }), true);
  assert.equal(
    isRetryableFallbackError({ statusCode: 403, message: "Insufficient balance; please top up your account" }),
    true
  );
  assert.equal(
    isRetryableFallbackError({ status: 400, message: "Out of credits — trial limit exhausted" }),
    true
  );

  // Generic non-billing 403 / 400 must remain non-retryable
  assert.equal(
    isRetryableFallbackError({ status: 403, message: "Forbidden: invalid model parameter" }),
    false
  );
  assert.equal(
    isRetryableFallbackError({ status: 400, message: "Invalid JSON schema" }),
    false
  );

  const cd = parseCooldownFromError({ message: aihubErr }, 180_000, Date.now());
  assert.ok(cd, "expected cooldown metadata for recharge paywall error");
  assert.equal(cd.providerWide, true);
  assert.ok(cd.durationMs >= 6 * 60 * 60 * 1000, `expected >=6h billing cooldown, got ${cd.durationMs}`);
});

test("v2.9.6 aihubmix is excluded across allowlist, fallback chains, and onboarding wizard", () => {
  const allowlist = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "workflow", "allowlist.json"), "utf8"));
  const pol = allowlist.provider_policies.aihubmix;
  assert.ok(pol, "aihubmix policy record should remain documented");
  assert.equal(pol.admission, "excluded");
  assert.equal(pol.billing_required, true);
  assert.equal(pol.hard_stop_verified, false);
  assert.equal(pol.tos_policy, "avoid");

  const activeAihubModels = Object.keys(allowlist.models || {}).filter((id) => id.startsWith("aihubmix/"));
  assert.deepEqual(activeAihubModels, [], "zero aihubmix/* models may remain in allowlist.models");
  for (const id of [
    "aihubmix/coding-glm-5.3-free",
    "aihubmix/coding-glm-5.3-flash-free",
    "aihubmix/coding-glm-5.2-free",
  ]) {
    assert.ok(allowlist.excluded_broken_models[id], `expected ${id} documented in excluded_broken_models`);
  }

  const fbRaw = fs.readFileSync(path.join(REPO_ROOT, "opencode-fallback.jsonc"), "utf8");
  assert.equal(fbRaw.includes("aihubmix/"), false, "zero aihubmix/* references may remain in opencode-fallback.jsonc");

  const wizardRaw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "connect-free-providers.ps1"), "utf8");
  assert.doesNotMatch(wizardRaw, /Id\s*=\s*'aihubmix'/, "aihubmix must be removed from connect-free-providers.ps1");
});

test("v2.9.6 agents/maestro.md forbids top-up suggestions and clarifies auto bypass never skips audits", () => {
  const raw = fs.readFileSync(path.join(REPO_ROOT, "agents", "maestro.md"), "utf8");
  assert.match(raw, /connect-free-providers\.ps1/);
  assert.match(raw, /never suggest.*top(?:ping)?[\s-]?up|never.*recharg/i);
  assert.match(raw, /NEVER skips `PLAN_AUDIT` or `PHASE_AUDIT`/i);
});

test("v2.9.6 compareSemver, readUpdateNotice, and formatFullFactoryStatus handle update cache safely", () => {
  assert.equal(compareSemver("2.9.6", "2.9.7"), -1);
  assert.equal(compareSemver("v2.9.6", "2.9.6"), 0);
  assert.equal(compareSemver("3.0.0", "2.9.9"), 1);

  const tmp = makeTempDir("ocf-v296-upd-notice-");
  try {
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "opencode-free-factory", version: "2.9.6" }));
    fs.writeFileSync(
      path.join(tmp, "factory-update.state.json"),
      JSON.stringify({ checkedAtMs: Date.now(), latestVersion: "2.9.7" })
    );

    const notice = readUpdateNotice(tmp);
    assert.equal(notice.currentVersion, "2.9.6");
    assert.equal(notice.latestVersion, "2.9.7");
    assert.equal(notice.updateAvailable, true);

    const status = buildFullFactoryStatus({ configRoot: tmp, projectDir: tmp, env: {} });
    const text = formatFullFactoryStatus(status);
    assert.match(text, /v2\.9\.6\s*->\s*v2\.9\.7/);
    assert.match(text, /workflow\\update\.ps1|workflow\/update\.ps1/);

    // Corrupt state file degrades safely without throwing
    fs.writeFileSync(path.join(tmp, "factory-update.state.json"), "{CORRUPT");
    const corruptNotice = readUpdateNotice(tmp);
    assert.equal(corruptNotice.updateAvailable, false);
    assert.equal(corruptNotice.currentVersion, "2.9.6");

    // Missing state file degrades safely
    fs.unlinkSync(path.join(tmp, "factory-update.state.json"));
    const missingNotice = readUpdateNotice(tmp);
    assert.equal(missingNotice.updateAvailable, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("update catalog validation uses the selected root and still rejects partial provider drift", {
  skip: process.platform !== "win32",
}, () => {
  const temp = makeTempDir("ocf-update-catalog-");
  try {
    const fallback = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "opencode-fallback.jsonc"), "utf8").replace(/^\/\/.*$/gm, ""));
    const config = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "opencode.json"), "utf8"));
    const primaries = ["maestro", "executor", "auditor"].map(agent =>
      fs.readFileSync(path.join(REPO_ROOT, "agents", agent + ".md"), "utf8").match(/^model:\s*(\S+)/m)[1]);
    const ids = [...new Set([config.model, config.small_model, ...primaries, ...fallback.fallback_models,
      ...Object.values(fallback.agents).flatMap(value => value.fallback_models || [])].filter(Boolean).map(ref => ref.split("#")[0]))];
    const coarena = ids.filter(id => id.startsWith("coarena/"));
    assert.ok(coarena.length > 1);
    const shim = '@echo off\r\nif "%~1"=="--version" (echo 2.7.0& exit /b 0)\r\n' +
      'if /i not "%OPENCODE_CONFIG_DIR%"=="%FACTORY_EXPECT_ROOT%" exit /b 41\r\n' +
      'type "%FACTORY_CATALOG%"\r\n';
    fs.writeFileSync(path.join(temp, "opencode.cmd"), shim);
    const catalog = path.join(temp, "models.txt");
    const cleanPath = process.env.PATH.split(path.delimiter)
      .filter(dir => !fs.existsSync(path.join(dir, "opencode-cli.exe")));
    const check = (models, allowDisconnected) => {
      fs.writeFileSync(catalog, models.join("\r\n") + "\r\n");
      const extra = allowDisconnected ? ["-AllowDisconnectedProviders"] : [];
      return spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
        path.join(REPO_ROOT, "workflow", "health-check.ps1"), "-ConfigRoot", REPO_ROOT, ...extra], {
        cwd: temp,
        env: {
          ...process.env,
          PATH: [temp, ...cleanPath].join(path.delimiter),
          APPDATA: temp,
          LOCALAPPDATA: temp,
          OPENCODE_CONFIG_DIR: path.join(temp, "stale"),
          FACTORY_EXPECT_ROOT: REPO_ROOT,
          FACTORY_CATALOG: catalog,
        },
        encoding: "utf8", timeout: 60_000,
      });
    };
    const disconnected = ids.filter(id => !id.startsWith("coarena/"));
    const ok = check(disconnected, true);
    assert.equal(ok.status, 0, ok.stderr || ok.stdout);
    assert.match(ok.stdout, /DisconnectedProviders.*coarena/);
    const strict = check(disconnected, false);
    assert.equal(strict.status, 1, strict.stderr || strict.stdout);
    assert.match(strict.stdout, /LiveCatalogCheck.*missing.*coarena/);
    const missingModel = check(ids.filter(id => id !== coarena[0]), true);
    assert.equal(missingModel.status, 1, missingModel.stderr || missingModel.stdout);
    assert.match(missingModel.stdout, /LiveCatalogCheck.*missing.*coarena/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("v2.9.6 workflow/update.ps1 is registered, pure ASCII, checks updates incrementally, and refuses dirty clones", () => {
  const updPath = path.join(REPO_ROOT, "workflow", "update.ps1");
  assert.equal(fs.existsSync(updPath), true, "workflow/update.ps1 must exist");
  const raw = fs.readFileSync(updPath);
  for (let i = 0; i < raw.length; i++) {
    assert.ok(raw[i] <= 0x7f, `workflow/update.ps1 must be pure ASCII (byte ${raw[i]} at ${i})`);
  }

  const deployRaw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "deploy.ps1"), "utf8");
  const healthRaw = fs.readFileSync(path.join(REPO_ROOT, "workflow", "health-check.ps1"), "utf8");
  assert.ok(deployRaw.includes("'workflow\\update.ps1'"), "deploy.ps1 must manage workflow\\update.ps1");
  assert.ok(healthRaw.includes("'workflow\\update.ps1'"), "health-check.ps1 must require workflow\\update.ps1");

  const tmp = makeTempDir("ocf-v296-upd-git-");
  const bareDir = path.join(tmp, "origin.git");
  const seedDir = path.join(tmp, "seed");
  const cloneDir = path.join(tmp, "clone");
  try {
    const git = (args, cwd) => {
      const r = spawnSync("git", args, { cwd, encoding: "utf8" });
      assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
      return r.stdout.trim();
    };
    git(["init", "--bare", bareDir], tmp);
    git(["clone", bareDir, seedDir], tmp);
    git(["config", "user.email", "test@example.com"], seedDir);
    git(["config", "user.name", "Test"], seedDir);
    git(["checkout", "-b", "main"], seedDir);
    fs.mkdirSync(path.join(seedDir, "workflow"), { recursive: true });
    fs.writeFileSync(path.join(seedDir, "workflow", "deploy.ps1"),
      "param([string]$SourceRoot, [switch]$AllowDisconnectedProviders, [switch]$ReloadService)\n" +
      "if ($SourceRoot -or -not $AllowDisconnectedProviders -or $ReloadService) { exit 42 }\nexit 0\n", "utf8");
    fs.writeFileSync(path.join(seedDir, "package.json"), JSON.stringify({ name: "opencode-free-factory", version: "2.9.6" }), "utf8");
    git(["add", "."], seedDir);
    git(["commit", "-m", "initial"], seedDir);
    git(["push", "-u", "origin", "main"], seedDir);

    git(["clone", "-b", "main", bareDir, cloneDir], tmp);

    // 1. Synced -> Already up to date
    const runPs = (args) =>
      spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", updPath, ...args], {
        encoding: "utf8",
        timeout: 20_000,
      });
    const upToDate = runPs(["-CheckOnly", "-RepoDir", cloneDir]);
    assert.equal(upToDate.status, 0, upToDate.stderr || upToDate.stdout);
    assert.match(upToDate.stdout, /Already up to date/i);

    const redeploy = runPs(["-Redeploy", "-RepoDir", cloneDir, "-NoReload"]);
    assert.equal(redeploy.status, 0, redeploy.stderr || redeploy.stdout);
    assert.match(redeploy.stdout, /Reapplying the installed configuration/);

    // 2. Remote advances by 1 commit -> CheckOnly reports 1 new commit without modifying clone
    fs.writeFileSync(path.join(seedDir, "package.json"), JSON.stringify({ name: "opencode-free-factory", version: "2.9.7" }), "utf8");
    git(["add", "package.json"], seedDir);
    git(["commit", "-m", "bump 2.9.7"], seedDir);
    git(["push", "origin", "main"], seedDir);

    const aheadCheck = runPs(["-CheckOnly", "-RepoDir", cloneDir]);
    assert.equal(aheadCheck.status, 0, aheadCheck.stderr || aheadCheck.stdout);
    assert.match(aheadCheck.stdout, /1 new commit\(s\) available/i);
    assert.equal(JSON.parse(fs.readFileSync(path.join(cloneDir, "package.json"), "utf8")).version, "2.9.6");

    // 3. Tracked uncommitted edit -> refuses update cleanly
    fs.writeFileSync(path.join(cloneDir, "package.json"), JSON.stringify({ name: "opencode-free-factory", version: "2.9.6-dirty" }), "utf8");
    const dirtyRun = runPs(["-RepoDir", cloneDir, "-NoReload"]);
    assert.notEqual(dirtyRun.status, 0, "update.ps1 must refuse when tracked local edits exist");
    assert.match(dirtyRun.stdout + dirtyRun.stderr, /Uncommitted local changes/i);

    // 4. Saved factory-source-repo.state.json lets deployed update.ps1 work from any unrelated cwd without -RepoDir
    git(["checkout", "--", "package.json"], cloneDir);
    const fakeTarget = path.join(tmp, "fake-deployed-config");
    fs.mkdirSync(path.join(fakeTarget, "workflow"), { recursive: true });
    fs.copyFileSync(updPath, path.join(fakeTarget, "workflow", "update.ps1"));
    fs.writeFileSync(
      path.join(fakeTarget, "factory-source-repo.state.json"),
      JSON.stringify({ sourceRoot: cloneDir, updatedAt: new Date().toISOString() }),
      "utf8"
    );
    const fromElsewhere = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(fakeTarget, "workflow", "update.ps1"), "-CheckOnly"],
      { cwd: tmp, encoding: "utf8", timeout: 20_000 }
    );
    assert.equal(fromElsewhere.status, 0, fromElsewhere.stderr || fromElsewhere.stdout);
    assert.match(fromElsewhere.stdout, /1 new commit\(s\) available/i);
    assert.ok(fromElsewhere.stdout.includes(cloneDir), "expected auto-resolved repo path printed");

    const profile = path.join(tmp, "isolated profile");
    const savedConfig = path.join(profile, ".config", "opencode");
    fs.mkdirSync(savedConfig, { recursive: true });
    fs.writeFileSync(path.join(savedConfig, "factory-source-repo.state.json"), JSON.stringify({ sourceRoot: cloneDir }));
    const bootstrap = spawnSync("powershell.exe", [
      "-NoProfile", "-Command",
      "& ([scriptblock]::Create([IO.File]::ReadAllText($env:FACTORY_TEST_UPDATER))) -Redeploy -NoReload",
    ], { cwd: tmp, env: { ...process.env, USERPROFILE: profile, FACTORY_TEST_UPDATER: updPath }, encoding: "utf8", timeout: 20_000 });
    assert.equal(bootstrap.status, 0, bootstrap.stderr || bootstrap.stdout);
    assert.match(bootstrap.stdout, /Updated OpenCode Free Factory/);
    assert.equal(git(["rev-parse", "HEAD"], cloneDir), git(["rev-parse", "HEAD"], seedDir));

    // 5. deploy.ps1 records factory-source-repo.state.json when SourceRoot has .git
    assert.ok(
      deployRaw.includes("factory-source-repo.state.json"),
      "deploy.ps1 must persist factory-source-repo.state.json into TargetRoot"
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
