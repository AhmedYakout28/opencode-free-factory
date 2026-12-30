import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseCliArgs,
  buildBrowserLaunchArgs,
  matchesUserDataDirCommandLine,
  killProcessTree,
  shouldReapOrphanUserDataDir,
} from "../workflow/browser-qa.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BROWSER_QA_PATH = path.join(REPO_ROOT, "workflow", "browser-qa.mjs");

function makeTempDir(prefix) {
  const base = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
}

test("buildBrowserLaunchArgs adds --do-not-de-elevate on win32 and crash-suppression flags on all platforms", () => {
  const winArgs = buildBrowserLaunchArgs("D:\\tmp\\opencode-browser-qa-abc123", "--headless=new", {
    noSandbox: true,
    platform: "win32",
  });
  assert.ok(winArgs.includes("--do-not-de-elevate"), "win32 must pass --do-not-de-elevate");
  assert.ok(winArgs.includes("--disable-crash-reporter"));
  assert.ok(winArgs.includes("--no-crash-upload"));
  assert.ok(winArgs.includes("--user-data-dir=D:\\tmp\\opencode-browser-qa-abc123"));
  assert.ok(winArgs.includes("--no-sandbox"));
  assert.equal(winArgs[winArgs.length - 1], "about:blank");

  const linuxArgs = buildBrowserLaunchArgs("/tmp/opencode-browser-qa-abc123", "--headless", {
    noSandbox: false,
    platform: "linux",
  });
  assert.equal(linuxArgs.includes("--do-not-de-elevate"), false, "linux must omit --do-not-de-elevate");
  assert.ok(linuxArgs.includes("--disable-crash-reporter"));
  assert.ok(linuxArgs.includes("--no-crash-upload"));
  assert.equal(linuxArgs.includes("--no-sandbox"), false);
});

test("matchesUserDataDirCommandLine matches full & 8.3 short paths while rejecting normal browsers & other runs", () => {
  const targetDir = "C:\\Users\\Administrator\\AppData\\Local\\Temp\\opencode-browser-qa-abc123";

  // Exact full path
  assert.equal(
    matchesUserDataDirCommandLine(
      `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --headless=new --user-data-dir="${targetDir}" about:blank`,
      targetDir
    ),
    true
  );

  // Windows 8.3 short path (ADMINI~1)
  assert.equal(
    matchesUserDataDirCommandLine(
      `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --type=gpu-process --user-data-dir="C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\opencode-browser-qa-abc123"`,
      targetDir
    ),
    true
  );

  // Reject normal user Chrome (no --user-data-dir or normal profile)
  assert.equal(
    matchesUserDataDirCommandLine(`"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" https://example.com`, targetDir),
    false
  );
  assert.equal(
    matchesUserDataDirCommandLine(
      `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="C:\\Users\\Administrator\\AppData\\Local\\Google\\Chrome\\User Data"`,
      targetDir
    ),
    false
  );

  // Reject different QA run folder
  assert.equal(
    matchesUserDataDirCommandLine(
      `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\opencode-browser-qa-other999"`,
      targetDir
    ),
    false
  );

  // Reject empty or missing inputs
  assert.equal(matchesUserDataDirCommandLine("", targetDir), false);
  assert.equal(matchesUserDataDirCommandLine("--user-data-dir=abc", ""), false);
});

test("killProcessTree still runs userDataDir sweep even when launcher exited code=0", async () => {
  const calls = [];
  const deps = {
    platform: "win32",
    killPidTree: (pid) => {
      calls.push({ kind: "pid", pid });
    },
    killByUserDataDir: (dir) => {
      calls.push({ kind: "dir", dir });
    },
  };

  // Case 1: launcher exited prematurely with exitCode=0 (Windows Chrome re-launch fork!)
  await killProcessTree({ pid: 4242, exitCode: 0, killed: false }, "D:\\tmp\\opencode-browser-qa-fork1", deps);
  assert.ok(
    calls.some((c) => c.kind === "dir" && c.dir === "D:\\tmp\\opencode-browser-qa-fork1"),
    "must sweep userDataDir even when launcher exited code=0"
  );

  // Case 2: launcher still running (exitCode=null) -> kills BOTH pid tree AND userDataDir sweep
  calls.length = 0;
  await killProcessTree({ pid: 5555, exitCode: null, killed: false }, "D:\\tmp\\opencode-browser-qa-live1", deps);
  assert.ok(calls.some((c) => c.kind === "pid" && c.pid === 5555), "must kill live launcher PID tree");
  assert.ok(calls.some((c) => c.kind === "dir" && c.dir === "D:\\tmp\\opencode-browser-qa-live1"), "must sweep userDataDir");
});

test("shouldReapOrphanUserDataDir protects live owners and reaps dead or stale legacy dirs", () => {
  const tmp = makeTempDir("ocf-bqa-reap-");
  try {
    const aliveDir = path.join(tmp, "opencode-browser-qa-alive1");
    fs.mkdirSync(aliveDir, { recursive: true });
    fs.writeFileSync(path.join(aliveDir, ".owner.pid"), "1001", "utf8");

    const deadDir = path.join(tmp, "opencode-browser-qa-dead01");
    fs.mkdirSync(deadDir, { recursive: true });
    fs.writeFileSync(path.join(deadDir, ".owner.pid"), "2002", "utf8");

    const freshLegacy = path.join(tmp, "opencode-browser-qa-fresh1");
    fs.mkdirSync(freshLegacy, { recursive: true });

    const staleLegacy = path.join(tmp, "opencode-browser-qa-stale1");
    fs.mkdirSync(staleLegacy, { recursive: true });
    const oldTime = new Date(Date.now() - 120_000);
    fs.utimesSync(staleLegacy, oldTime, oldTime);

    const aliveFn = (pid) => pid === 1001;
    const nowMs = Date.now();

    assert.equal(shouldReapOrphanUserDataDir(aliveDir, { isPidAliveFn: aliveFn, nowMs, legacyGraceMs: 60_000 }), false);
    assert.equal(shouldReapOrphanUserDataDir(deadDir, { isPidAliveFn: aliveFn, nowMs, legacyGraceMs: 60_000 }), true);
    assert.equal(shouldReapOrphanUserDataDir(freshLegacy, { isPidAliveFn: aliveFn, nowMs, legacyGraceMs: 60_000 }), false);
    assert.equal(shouldReapOrphanUserDataDir(staleLegacy, { isPidAliveFn: aliveFn, nowMs, legacyGraceMs: 60_000 }), true);
    assert.equal(
      shouldReapOrphanUserDataDir(path.join(tmp, "opencode-browser-qa-missing"), { isPidAliveFn: aliveFn, nowMs }),
      true
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI --cleanup-orphans removes dead-owner dirs, keeps live-owner dirs, and needs no --url/--dir", () => {
  const parsed = parseCliArgs(["--cleanup-orphans", "--json"]);
  assert.equal(parsed.cleanupOrphans, true);
  assert.equal(parsed.json, true);

  const tmp = makeTempDir("ocf-bqa-cli-reap-");
  try {
    const deadDir = path.join(tmp, "opencode-browser-qa-deadcli");
    fs.mkdirSync(deadDir, { recursive: true });
    // Use an impossible/dead PID
    fs.writeFileSync(path.join(deadDir, ".owner.pid"), "999999", "utf8");

    const aliveDir = path.join(tmp, "opencode-browser-qa-alivecli");
    fs.mkdirSync(aliveDir, { recursive: true });
    fs.writeFileSync(path.join(aliveDir, ".owner.pid"), String(process.pid), "utf8");

    const res = spawnSync(process.execPath, [BROWSER_QA_PATH, "--cleanup-orphans", "--json"], {
      env: { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp },
      encoding: "utf8",
      timeout: 30_000,
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);
    assert.equal(json.ok, true);
    assert.ok(Array.isArray(json.killedPids));
    assert.ok(Array.isArray(json.removedDirs));
    assert.equal(fs.existsSync(deadDir), false, "dead-owner opencode-browser-qa-* dir must be removed");
    assert.equal(fs.existsSync(aliveDir), true, "live-owner opencode-browser-qa-* dir must be preserved");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("real browser-qa E2E run leaves zero temp dirs and zero live headless processes", { skip: process.platform !== "win32" }, () => {
  const tmp = makeTempDir("ocf-bqa-e2e-zero-");
  const isoTmp = path.join(tmp, "tmp");
  const siteDir = path.join(tmp, "site");
  fs.mkdirSync(isoTmp, { recursive: true });
  fs.mkdirSync(siteDir, { recursive: true });
  fs.writeFileSync(
    path.join(siteDir, "index.html"),
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><link rel="icon" href="data:,"></head><body><h1>OK</h1></body></html>',
    "utf8"
  );
  try {
    const res = spawnSync(
      process.execPath,
      [BROWSER_QA_PATH, "--dir", siteDir, "--expect-rtl", "--viewports", "1280x720", "--json"],
      {
        env: { ...process.env, TEMP: isoTmp, TMP: isoTmp, TMPDIR: isoTmp },
        encoding: "utf8",
        timeout: 60_000,
      }
    );
    assert.equal(res.status, 0, `browser-qa failed: ${res.stderr || res.stdout}`);
    const out = JSON.parse(res.stdout);
    assert.equal(out.ok, true);

    const leftovers = fs.readdirSync(isoTmp).filter((n) => n.startsWith("opencode-browser-qa-"));
    assert.equal(leftovers.length, 0, `leftover temp dirs: ${leftovers.join(", ")}`);

    // Check zero live browser processes reference this isolated temp directory
    const psCheck = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$t = $env:OCF_ISO_TMP; $hits = @(Get-CimInstance Win32_Process | Where-Object { ($_.Name -in 'chrome.exe','msedge.exe','chrome-headless-shell.exe','chromium.exe') -and $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($t.ToLowerInvariant()) }); Write-Output $hits.Count",
      ],
      { env: { ...process.env, OCF_ISO_TMP: isoTmp }, encoding: "utf8", timeout: 15_000 }
    );
    assert.equal(psCheck.status, 0, psCheck.stderr || psCheck.stdout);
    assert.equal(Number(String(psCheck.stdout).trim()), 0, `expected 0 leftover browser processes for ${isoTmp}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
