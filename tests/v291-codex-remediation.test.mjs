import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_PRIVACY_TTL_MS,
  PERMANENTLY_EXCLUDED_PROVIDERS,
  loadPrivacyState,
  savePrivacyState,
} from "../lib/cooldown-fallback.js";
import {
  classifyCommand,
  compressToolResult,
  isProtectedLine,
  isConfirmedRtkLaunchFailure,
} from "../lib/output-compressor.js";
import {
  summarizeSessionTokenUsage,
  summarizeActiveQuotaRemaining,
  summarizeDailyQuotaUsage,
} from "../lib/telemetry.js";
import { evaluateShellWorkspaceAccess } from "../lib/workspace-guard.js";
import {
  getModelRoleScore,
  isProviderNearDailyQuota,
} from "../plugins/factory-auto-router.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function makeTempDir(prefix) {
  const base = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
}

test("v2.9.1 P0-1: Test-ZeroCostMetadata and Test-LiveProbeZeroCostResult reject nested nonzero, user finish, and empty object pricing", () => {
  const psScript = `
    . '${path.join(repoRoot, "workflow", "common.ps1").replace(/'/g, "''")}'
    $nestedJson = '{"type":"text","sessionID":"S","part":{"messageID":"M","text":"PONG","modelID":"requesty/demo"}}' + [Environment]::NewLine + '{"type":"step_finish","sessionID":"S","part":{"messageID":"M","cost":0,"usage":{"cost":"0.25"}}}'
    $rNested = Test-LiveProbeZeroCostResult -Probe ([pscustomobject]@{ StdOut = $nestedJson; ExitCode = 0; TimedOut = $false }) -CandidateBaseId 'requesty/demo'
    $userFinJson = '{"type":"text","sessionID":"S","part":{"messageID":"M","text":"PONG","modelID":"requesty/demo"}}' + [Environment]::NewLine + '{"type":"step_finish","role":"user","sessionID":"S","part":{"messageID":"M","cost":0,"modelID":"requesty/demo"}}'
    $rUserFin = Test-LiveProbeZeroCostResult -Probe ([pscustomobject]@{ StdOut = $userFinJson; ExitCode = 0; TimedOut = $false }) -CandidateBaseId 'requesty/demo'
    $emptyPrice = Test-ZeroCostMetadata -CostObj ([pscustomobject]@{ input = [pscustomobject]@{}; output = 0 })
    Write-Output "NESTED=$($rNested.Valid) USERFIN=$($rUserFin.Valid) EMPTYPRICE=$emptyPrice"
  `;
  const res = spawnSync("powershell.exe", ["-NoProfile", "-Command", psScript], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /NESTED=False/);
  assert.match(res.stdout, /USERFIN=False/);
  assert.match(res.stdout, /EMPTYPRICE=False/);
});

test("v2.9.1 P0-3 & P2-1: savePrivacyState merges concurrently, loadPrivacyState fails closed, and permanent exclusions match", () => {
  const tmp = makeTempDir("ocf-v291-priv-");
  try {
    const file = path.join(tmp, "factory-privacy.state.json");
    const now = Date.now();
    savePrivacyState(file, new Map([["A", now + DEFAULT_PRIVACY_TTL_MS]]), now);
    savePrivacyState(file, new Map([["B", now + DEFAULT_PRIVACY_TTL_MS]]), now);
    const merged = loadPrivacyState(file, now);
    assert.equal(merged.has("A"), true);
    assert.equal(merged.has("B"), true);

    savePrivacyState(file, new Map(), now, { removedSessionIds: new Set(["B"]) });
    const afterDel = loadPrivacyState(file, now);
    assert.equal(afterDel.has("A"), true);
    assert.equal(afterDel.has("B"), false);

    fs.writeFileSync(file, "{");
    assert.throws(() => loadPrivacyState(file, now), { name: "PrivacyStateError" });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  for (const id of ["modelscope", "bothub", "runcrate", "sambanova"]) {
    assert.equal(PERMANENTLY_EXCLUDED_PROVIDERS.has(id), true, `Missing ${id} in PERMANENTLY_EXCLUDED_PROVIDERS`);
  }
  assert.equal(getModelRoleScore({ role_scores: { executor: 80 }, tool_call_reliable: false }, "executor"), 55);
  assert.equal(getModelRoleScore({ role_scores: { maestro: 80 }, tool_call_reliable: false }, "maestro"), 65);
});

test("v2.9.1 P1-1: factory runtime helper blocks shell chaining and redirection", () => {
  const tmp = makeTempDir("ocf-v291-guard-");
  try {
    const cfg = path.join(tmp, "cfg");
    const proj = path.join(tmp, "proj");
    fs.mkdirSync(path.join(cfg, "lib"), { recursive: true });
    fs.mkdirSync(proj, { recursive: true });
    const helper = path.join(cfg, "lib", "status-footer.js");
    fs.writeFileSync(helper, "// stub\n");

    const okRes = evaluateShellWorkspaceAccess({
      command: `node "${helper}" --config-root "${cfg}"`,
      workdir: proj,
      launchDir: proj,
      activeRoot: proj,
      configRoot: cfg,
    });
    assert.equal(okRes.allowed, true);

    for (const suffix of [" ; echo X", " && echo X", " | echo X", " > out.txt", " $(echo X)"]) {
      assert.throws(
        () =>
          evaluateShellWorkspaceAccess({
            command: `node "${helper}" --config-root "${cfg}"${suffix}`,
            workdir: proj,
            launchDir: proj,
            activeRoot: proj,
            configRoot: cfg,
          }),
        /chaining|redirection|WORKSPACE_CONTAINMENT_BLOCKED|outside_active_root/i
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.9.1 P1-2: git log -p classified as git-diff, exit_code= protected, top/nested exitCode respected, spawnLater rejected", () => {
  assert.equal(classifyCommand("git log -p -n 5"), "git-diff");
  assert.equal(classifyCommand("git log --patch"), "git-diff");
  assert.equal(isProtectedLine("exit_code=17"), true);

  const noisy = Array.from({ length: 95 }, (_, i) => `    \u2713 pass ${i}`).join("\n") + "\nstatus line here";
  const topNonZero = compressToolResult({ output: noisy, exitCode: 1 }, { command: "npm test" });
  const nestedNonZero = compressToolResult({ output: { stdout: noisy, exitCode: 2 } }, { command: "npm test" });
  assert.equal(topNonZero.result.exitCode, 1);
  assert.equal(nestedNonZero.result.output.exitCode, 2);

  assert.equal(
    isConfirmedRtkLaunchFailure(
      null,
      { code: "ENOENT", syscall: "spawnLater", path: "C:\\bin\\rtk.exe" },
      { rtkPath: "C:\\bin\\rtk.exe", platform: "win32" }
    ),
    false
  );
  assert.equal(
    isConfirmedRtkLaunchFailure(
      null,
      { code: "ENOENT", syscall: "spawnSync", path: "C:\\bin\\rtk.exe" },
      { rtkPath: "C:\\bin\\rtk.exe", platform: "win32" }
    ),
    true
  );
});

test("v2.9.1 P1-3: static model steps count toward rpd/90% quota and mixed-schema USD sums per event", () => {
  const day = new Date().toISOString().slice(0, 10);
  const allowlist = {
    provider_policies: { kenari: { limits: { rpd: 50 } } },
  };
  const stepOnly = Array.from({ length: 45 }, () => ({
    v: 1,
    ts: `${day}T10:00:00Z`,
    event: "session_step_completed",
    correlation: { sessionID: "s1", parentSessionID: null },
    data: { provider: "kenari", model: "kenari/glm-4-7-flash:free", inputTokens: 10, outputTokens: 5, totalTokens: 15 },
  }));
  const dq = summarizeDailyQuotaUsage(stepOnly, { dayUtc: day });
  assert.equal(isProviderNearDailyQuota("kenari", allowlist, dq, 0.9).nearLimit, true);
  const aq = summarizeActiveQuotaRemaining({ dailyQuota: dq, activeModel: "kenari/glm-4-7-flash:free", allowlist });
  assert.equal(aq.remainingRequests, 5);

  const mixed = [
    {
      v: 1,
      ts: `${day}T10:00:00Z`,
      event: "session_step_completed",
      correlation: { sessionID: "smix", parentSessionID: null },
      data: { agent: "maestro", inputTokens: 1_000_000, outputTokens: 0, totalTokens: 1_000_000 }, // $3.00 -> 0.003 per 1k, so scale:
    },
  ];
  const mixedScaled = [
    {
      v: 1,
      ts: `${day}T10:00:00Z`,
      event: "session_step_completed",
      correlation: { sessionID: "smix", parentSessionID: null },
      data: { agent: "maestro", inputTokens: 1000, outputTokens: 0, totalTokens: 1000 }, // $0.003
    },
    {
      v: 1,
      ts: `${day}T10:01:00Z`,
      event: "session_step_completed",
      correlation: { sessionID: "smix", parentSessionID: null },
      data: { agent: "executor", totalTokens: 2000 }, // blended: (1500*3 + 500*15)/1e6 = $0.012
    },
  ];
  const sess = summarizeSessionTokenUsage(mixedScaled, { sessionID: "smix" });
  assert.equal(sess.paidEquivalent.estimatedUsd, 0.015);
  assert.equal(sess.paidEquivalent.basis, "mixed_event_components_and_blended");
  assert.ok(mixed.length === 1);
});

test("v2.9.1 P1-5 & P1-6: skill reuse preserves unforced dest dir & rejects mismatched name; browser-qa works via NTFS junction", () => {
  const tmp = makeTempDir("ocf-v291-cli-");
  try {
    // Skill reuse safety
    const targetRoot = path.join(tmp, "target");
    const existingRoot = path.join(tmp, "existing");
    const destAgent = path.join(targetRoot, "agent-reach");
    const srcAgent = path.join(existingRoot, "agent-reach");
    fs.mkdirSync(destAgent, { recursive: true });
    fs.mkdirSync(srcAgent, { recursive: true });
    fs.writeFileSync(path.join(destAgent, "user-notes.txt"), "keep me");
    fs.writeFileSync(
      path.join(srcAgent, "SKILL.md"),
      "---\nname: totally-different-skill\ndescription: mismatch\n---\n# body\n"
    );
    const instRes = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-File",
        path.join(repoRoot, "workflow", "install-community-skills.ps1"),
        "-TargetSkillsRoot",
        targetRoot,
        "-ExistingSkillRoots",
        existingRoot,
        "-Skills",
        "agent-reach",
        "-SkillMdOnly",
      ],
      { encoding: "utf8" }
    );
    assert.equal(fs.existsSync(path.join(destAgent, "user-notes.txt")), true, "Unforced reuse must never delete user files");
    assert.ok(instRes.status !== 0 || !instRes.stdout.includes("[LINKED] agent-reach"), "Mismatched frontmatter name must not be linked");

    // NTFS Junction CLI check
    if (process.platform === "win32") {
      const juncDir = path.join(tmp, "wf-junc");
      const mk = spawnSync("cmd.exe", ["/c", `mklink /J "${juncDir}" "${path.join(repoRoot, "workflow")}"`], { encoding: "utf8" });
      if (mk.status === 0) {
        const verRun = spawnSync(process.execPath, [path.join(juncDir, "browser-qa.mjs"), "--version"], { encoding: "utf8" });
        assert.equal(verRun.status, 0);
        assert.match(verRun.stdout, /arabic-rtl-qa 2\.8\.0/);
        spawnSync("cmd.exe", ["/c", `rmdir "${juncDir}"`], { encoding: "utf8" });
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
