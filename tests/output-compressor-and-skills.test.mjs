import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const {
  compressOutput,
  isProtectedLine,
  classifyCommand,
  detectRtkBinary,
  rewriteCommandForRtk,
  compressToolResult,
  MIN_COMPRESS_CHARS,
} = await import(pathToFileURL(path.join(SRC, "lib", "output-compressor.js")).href);
const { emitTelemetryEvent, readRecentTelemetryEvents, summarizeTelemetry } = await import(
  pathToFileURL(path.join(SRC, "lib", "telemetry.js")).href
);
const { ROLE_SKILL_AFFINITY, scanSkillsDirectory, selectSkillsForTask } = await import(
  pathToFileURL(path.join(SRC, "lib", "skill-router.js")).href
);
const { evaluateWorkspaceAccess, withDeclaredProjectRootsReadOnly, loadCrossRepoAllowlist } = await import(
  pathToFileURL(path.join(SRC, "lib", "workspace-guard.js")).href
);
const {
  hashKeyId,
  parseKeyPoolFromEnv,
  recordCooldown,
  loadCooldownState,
  getEffectiveCooldownExpiry,
  isModelInActiveCooldown,
  selectHealthyKeyForProvider,
  planUnifiedFallback,
} = await import(pathToFileURL(path.join(SRC, "lib", "cooldown-fallback.js")).href);

function withTempDir(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
}

test("39: output-compressor property safety, diff, rtk discovery, telemetry & caveman-mode", () =>
  withTempDir("ocf-39-", (tmp) => {
    let seed = 20261216;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const noiseLines = ["    \u2713 renders ok (3 ms)", "PASS src/a.test.js", "Downloading chunk", "  45%", "ok 12 - fine", "src/x.js", "build step done"];
    const errLines = [
      "FAIL  src/b.test.js > suite > case",
      "AssertionError: expected 1 to be 2",
      "    at Object.<anonymous> (src/b.test.js:12:5)",
      "src/app.ts:44:7 - error TS2322: Type 'string' is not assignable",
      "Traceback (most recent call last):",
      '  File "main.py", line 9, in <module>',
      "npm ERR! code ELIFECYCLE",
      "Process exited with exit code 2",
      "fatal: not a git repository",
    ];

    let compressedCount = 0;
    for (let n = 0; n < 200; n++) {
      const body = [];
      const injected = [];
      const total = 120 + Math.floor(rnd() * 300);
      for (let i = 0; i < total; i++) {
        if (rnd() < 0.02) {
          const e = pick(errLines) + ` #${n}-${i}`;
          injected.push(e);
          body.push(e);
        } else body.push(pick(noiseLines));
      }
      const res = compressOutput(body.join("\n"), { command: pick(["npm test", "git status", "tsc", "find . -type f", "git diff"]), exitCode: rnd() < 0.5 ? 0 : null });
      if (res.compressed) compressedCount++;
      for (const e of injected) assert.ok(res.text.includes(e), `lost protected line: ${e}`);
    }
    assert.ok(compressedCount > 100, "property test must exercise real compression");

    assert.equal(compressOutput("x".repeat(MIN_COMPRESS_CHARS - 1), { command: "git status" }).reason, "below_min_size");
    assert.equal(compressOutput("noise\n".repeat(900), { command: "echo hi" }).reason, "unsupported_command");
    assert.equal(classifyCommand("git diff --stat"), "git-diff");
    assert.equal(classifyCommand("pnpm test"), "test");
    assert.equal(classifyCommand("rm -rf x"), "other");
    const passLog = Array.from({ length: 500 }, (_, i) => `    \u2713 case ${i} (${i} ms)`).join("\n") + "\nTests: 500 passed";
    const ok = compressOutput(passLog, { command: "npm test", exitCode: 0 });
    assert.ok(ok.compressed && ok.compression_ratio >= 0.9 && ok.text.includes("Tests: 500 passed"));
    const dup = compressOutput(("same line repeated\n".repeat(300)) + "error: boom at src/q.js:3:1\n", { command: "npm run build" });
    assert.ok(dup.text.includes("error: boom at src/q.js:3:1") && dup.text.includes("repeated 296 more times"));
    assert.equal(isProtectedLine("    at foo (bar.js:1:2)"), true);
    assert.equal(isProtectedLine("just prose"), false);

    const diff = "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,400 +1,400 @@\n" + Array.from({ length: 400 }, (_, i) => (i === 200 ? "-old value\n+new value" : ` context ${i}`)).join("\n");
    const d = compressOutput(diff, { command: "git diff" });
    assert.ok(d.compressed && d.text.includes("-old value") && d.text.includes("+new value") && d.text.includes("@@ -1,400"));

    const fakeBin = path.join("/opt/tools", process.platform === "win32" ? "rtk.exe" : "rtk");
    const customBin = process.platform === "win32" ? "C:\\custom\\rtk.exe" : "/custom/rtk";
    const fakeStat = (p) => {
      const norm = path.normalize(p);
      if (norm === path.normalize(fakeBin) || norm === path.normalize(customBin)) return { isFile: () => true };
      if (norm === ".") return { isFile: () => false };
      const e = new Error("ENOENT");
      e.code = "ENOENT";
      throw e;
    };
    const fakeAccess = () => {};
    assert.equal(detectRtkBinary({ env: {}, platform: process.platform, statSync: fakeStat, accessSync: fakeAccess }), null);
    assert.equal(detectRtkBinary({ env: { OPENCODE_RTK_BIN: "." }, platform: process.platform, statSync: fakeStat, accessSync: fakeAccess }), null);
    const viaPath = detectRtkBinary({ env: { PATH: ["/usr/bin", "/opt/tools"].join(path.delimiter) }, platform: process.platform, statSync: fakeStat, accessSync: fakeAccess });
    assert.equal(viaPath && viaPath.source, "path");
    assert.equal(detectRtkBinary({ env: { OPENCODE_RTK_BIN: customBin }, platform: process.platform, statSync: fakeStat, accessSync: fakeAccess }).source, "env");
    assert.equal(rewriteCommandForRtk("git status", viaPath), `${viaPath.path} git status`);
    for (const bad of ["git status && rm -rf x", "git push origin main", "ls | sort", 'git log "--format=%H"', "npm test", "git diff; whoami", "git diff"]) {
      assert.equal(rewriteCommandForRtk(bad, viaPath), null, `must not rewrite: ${bad}`);
    }
    const quotedWin = rewriteCommandForRtk("git status", { path: "D:/with space/rtk.exe", source: "env" }, { platform: "win32" });
    assert.equal(quotedWin, "& 'D:/with space/rtk.exe' git status");
    const quotedPosix = rewriteCommandForRtk("git status", { path: "/opt/with space/rtk", source: "env" }, { platform: "linux" });
    assert.equal(quotedPosix, "'/opt/with space/rtk' git status");
    const src = fs.readFileSync(path.join(SRC, "lib", "output-compressor.js"), "utf8");
    assert.ok(!/["'`](?:[A-Za-z]:[\\/]|\/home\/|\/Users\/)/.test(src), "compressor must not hardcode absolute paths");

    const out = "   \u2713 t (1 ms)\n".repeat(400) + "Tests 400 passed\n";
    assert.equal(typeof compressToolResult(out, { command: "npm test", env: {} }).result, "string");
    const obj = compressToolResult({ output: out, metadata: { exit: 0, keep: 1 } }, { command: "npm test", env: {} });
    assert.ok(obj.stats && obj.result.metadata.keep === 1 && obj.result.output.length < out.length);
    assert.equal(compressToolResult(out, { command: "npm test", env: { OPENCODE_OUTPUT_COMPRESSION: "off" } }).stats, null);
    assert.equal(compressToolResult({ foo: 1 }, { command: "npm test", env: {} }).stats, null);

    const cfg = path.join(tmp, "runtime");
    fs.mkdirSync(cfg, { recursive: true });
    emitTelemetryEvent(cfg, { event: "tool_output_compressed", sessionID: "s1", family: "test", engine: "js", charsBefore: 4000, charsAfter: 400, tokens_saved_estimate: 900, compression_ratio: 0.9 });
    const evs = readRecentTelemetryEvents(cfg, { limit: 10 });
    const sum = summarizeTelemetry(evs);
    assert.equal(sum.byCategory.compression, 1);
    assert.equal(sum.compression.events, 1);
    assert.equal(sum.compression.tokens_saved_estimate, 900);
    assert.equal(sum.compression.compression_ratio, 0.9);
    assert.ok(!JSON.stringify(evs).includes("Tests 400 passed"));

    const skillText = fs.readFileSync(path.join(SRC, "skills", "caveman-mode", "SKILL.md"), "utf8");
    assert.ok(skillText.split(/\r?\n/).length < 35 + 1, "caveman-mode SKILL.md must stay < 35 content lines");
    assert.match(skillText, /^---\r?\nname: caveman-mode\r?\ndescription: .+/);
    assert.ok(ROLE_SKILL_AFFINITY.executor.onDemand.includes("caveman-mode"));
    assert.ok(ROLE_SKILL_AFFINITY.auditor.onDemand.includes("caveman-mode"));
  }));

test("41: declared project roots are read-only visible; writes & undeclared roots stay blocked", () =>
  withTempDir("ocf-41-", (launch) => {
    const a = path.join(launch, "proj-a");
    const b = path.join(launch, "proj-b");
    const c = path.join(launch, "proj-undeclared");
    for (const d of [a, b, c, path.join(launch, ".opencode", "work", "a"), path.join(launch, ".opencode", "work", "b")]) {
      fs.mkdirSync(d, { recursive: true });
    }
    fs.writeFileSync(path.join(launch, ".opencode", "work", "a", "STATE.md"), `- Deliverable Root: ${a}`, "utf8");
    fs.writeFileSync(path.join(launch, ".opencode", "work", "b", "STATE.md"), `- Deliverable Root: ${b}`, "utf8");
    fs.writeFileSync(path.join(b, "README.md"), "hello", "utf8");

    const al = withDeclaredProjectRootsReadOnly(loadCrossRepoAllowlist(launch, {}), launch);
    assert.equal(al.length, 2);
    assert.ok(al.every((e) => e.readOnly === true));
    const ev = (tool, target, active, list) =>
      evaluateWorkspaceAccess({
        toolName: tool,
        input: tool === "grep" ? { path: target, pattern: "x" } : tool === "glob" ? { path: target, pattern: "*" } : { filePath: path.join(target, "README.md"), content: "z", oldString: "a", newString: "b" },
        launchDir: launch,
        activeRoot: active,
        crossRepoAllowlist: list,
      });
    for (const tool of ["read", "glob", "grep"]) {
      assert.throws(() => ev(tool, b, a, []), (e) => e.reason === "outside_active_root");
      assert.doesNotThrow(() => ev(tool, b, a, al));
    }
    for (const tool of ["write", "edit"]) {
      assert.throws(() => ev(tool, b, a, al), (e) => e.reason === "cross_repo_readonly");
    }
    assert.throws(() => ev("read", c, a, al), (e) => e.reason === "outside_active_root");
    assert.doesNotThrow(() => ev("write", a, a, al));
    assert.equal(withDeclaredProjectRootsReadOnly(al, launch).length, 2);
    assert.deepEqual(withDeclaredProjectRootsReadOnly([], ""), []);
  }));

test("42e: multi-key pool cooldown isolation & backward compatibility", () =>
  withTempDir("ocf-42e-", (tmp) => {
    const raw1 = "pool-dummy-key-ONE-0001";
    const raw2 = "pool-dummy-key-TWO-0002";
    const envMock = {
      OPENCODE_KEY_POOL_NVIDIA: `${raw1}, ${raw2}`,
      NVIDIA_API_KEY_1: raw2,
      NVIDIA_API_KEY: "pool-dummy-key-THREE-0003",
    };

    const safePool = parseKeyPoolFromEnv("nvidia", envMock);
    assert.equal(safePool.length, 3);
    assert.ok(!JSON.stringify(safePool).includes(raw1));
    assert.ok(safePool[0].keyId.startsWith("k_") && safePool[0].keyId === hashKeyId(raw1));

    const secretPool = parseKeyPoolFromEnv("nvidia", envMock, { includeSecrets: true });
    assert.equal(secretPool[0].key, raw1);

    const map = new Map();
    const nowMs = 1700000000000;
    const statePath = path.join(tmp, "cooldown.state.json");

    const rec1 = recordCooldown({
      statePath,
      cooldownMap: map,
      target: "nvidia/moonshotai/kimi-k3.1-pro",
      errorObj: { status: 429, message: "rate limit" },
      forceDurationMs: 60000,
      nowMs,
      keyId: safePool[0].keyId,
    });
    assert.equal(rec1.recorded, true);
    assert.equal(rec1.keyId, safePool[0].keyId);
    assert.equal(isModelInActiveCooldown("nvidia/moonshotai/kimi-k3.1-pro", map, nowMs, { keyId: safePool[0].keyId }), true);
    assert.equal(isModelInActiveCooldown("nvidia/moonshotai/kimi-k3.1-pro", map, nowMs, { keyId: safePool[1].keyId }), false);
    assert.equal(isModelInActiveCooldown("nvidia/moonshotai/kimi-k3.1-pro", map, nowMs), false);

    const pick1 = selectHealthyKeyForProvider({ providerID: "nvidia", baseId: "nvidia/moonshotai/kimi-k3.1-pro", keyPool: safePool.slice(0, 2), cooldownMap: map, nowMs });
    assert.equal(pick1.selected, true);
    assert.equal(pick1.keyId, safePool[1].keyId);

    const persistedRaw = fs.readFileSync(statePath, "utf8");
    assert.ok(!persistedRaw.includes(raw1) && !persistedRaw.includes(raw2));
    const reloaded = loadCooldownState(statePath, nowMs);
    assert.equal(isModelInActiveCooldown("nvidia/moonshotai/kimi-k3.1-pro", reloaded, nowMs, { keyId: safePool[0].keyId }), true);

    const fbCfg = {
      enabled: true,
      max_fallback_attempts: 5,
      fallback_models: ["nvidia/moonshotai/kimi-k3.1-pro", "opencode/flint-v1.1-free"],
    };
    const planOk = planUnifiedFallback({
      currentModel: "opencode/deepseek-v4.1-flash-free",
      fallbackConfig: fbCfg,
      cooldownMap: reloaded,
      nowMs,
      keyPoolByProvider: { nvidia: safePool.slice(0, 2) },
    });
    assert.equal(planOk.success, true);
    assert.equal(planOk.providerID, "nvidia");
    assert.equal(planOk.selectedKeyId, safePool[1].keyId);

    recordCooldown({
      statePath,
      cooldownMap: reloaded,
      target: "nvidia/moonshotai/kimi-k3.1-pro",
      forceDurationMs: 120000,
      nowMs,
      keyId: safePool[1].keyId,
    });
    const bothPick = selectHealthyKeyForProvider({ providerID: "nvidia", baseId: "nvidia/moonshotai/kimi-k3.1-pro", keyPool: safePool.slice(0, 2), cooldownMap: reloaded, nowMs });
    assert.equal(bothPick.selected, false);
    assert.equal(bothPick.reason, "all_keys_cooled");
    assert.equal(bothPick.cooledCount, 2);

    const planNext = planUnifiedFallback({
      currentModel: "opencode/deepseek-v4.1-flash-free",
      fallbackConfig: fbCfg,
      cooldownMap: reloaded,
      nowMs,
      keyPoolByProvider: { nvidia: safePool.slice(0, 2) },
    });
    assert.equal(planNext.success, true);
    assert.equal(planNext.baseId, "opencode/flint-v1.1-free");
    assert.equal(planNext.selectedKeyId, undefined);

    const singleMap = new Map();
    recordCooldown({ statePath: null, cooldownMap: singleMap, target: "opencode/iceman-free", forceDurationMs: 30000, nowMs });
    assert.ok(getEffectiveCooldownExpiry("opencode/iceman-free", singleMap, nowMs) > nowMs);
  }));

test("44-skills: skill-router routes design-hillclimb and anthropic-hillclimb cleanly", () => {
  const skills = scanSkillsDirectory([{ path: path.join(SRC, "skills"), source: "local" }]);
  const uiPick = selectSkillsForTask({ role: "executor", taskText: "polish visual screenshot UI design hillclimb", installedSkills: skills, maxSkills: 3 });
  assert.ok(uiPick.recommended.some((s) => s.name === "design-hillclimb"), "skill-router must select design-hillclimb");
  const evalPick = selectSkillsForTask({ role: "auditor", taskText: "anthropic eval hillclimb cost grader optimization", installedSkills: skills, maxSkills: 3 });
  assert.ok(evalPick.recommended.some((s) => s.name === "anthropic-hillclimb"), "skill-router must select anthropic-hillclimb");
});

test("56c: compressToolResult supports multi-shape shell outputs and classifies rg/pwsh test commands", () => {
  assert.equal(classifyCommand("rg foo src/"), "list");
  assert.equal(classifyCommand("select-string -path a.ps1 -pattern bar"), "list");
  assert.equal(classifyCommand("pwsh -NoProfile -File workflow/test-deploy.ps1"), "test");
  assert.equal(classifyCommand("echo hi"), "other");
  assert.equal(classifyCommand("rm -rf x"), "other");

  const noisyPass =
    Array.from({ length: 220 }, (_, i) => `    \u2713 case ${i} (1 ms)`).join("\n") +
    "\nerror: keep-this-exact-line at src/a.js:12:3\nTests: 220 passed";

  // 1. { output: { stdout, stderr }, metadata }
  const rObjOut = compressToolResult(
    { output: { stdout: noisyPass, stderr: "" }, metadata: { exitCode: 0, keep: 7 } },
    { command: "npm test" }
  );
  assert.ok(rObjOut.stats && rObjOut.stats.compressed);
  assert.ok(rObjOut.result.output.stdout.includes("error: keep-this-exact-line at src/a.js:12:3"));
  assert.equal(rObjOut.result.metadata.keep, 7);

  // 2. { stdout, metadata }
  const rStdout = compressToolResult({ stdout: noisyPass, metadata: { exit: 0 } }, { command: "npm test" });
  assert.ok(rStdout.stats && rStdout.stats.compressed);
  assert.ok(rStdout.result.stdout.includes("error: keep-this-exact-line at src/a.js:12:3"));

  // 3. { content: string, metadata }
  const rContentStr = compressToolResult({ content: noisyPass, metadata: { exit: 0 } }, { command: "npm test" });
  assert.ok(rContentStr.stats && rContentStr.stats.compressed);
  assert.ok(rContentStr.result.content.includes("error: keep-this-exact-line at src/a.js:12:3"));

  // 4. { content: Array<{ type: "text", text }> }
  const rContentArr = compressToolResult(
    {
      content: [
        { type: "image", data: "keep" },
        { type: "text", text: noisyPass },
      ],
      metadata: { exit: 0 },
    },
    { command: "npm test" }
  );
  assert.ok(rContentArr.stats && rContentArr.stats.compressed);
  assert.deepEqual(rContentArr.result.content[0], { type: "image", data: "keep" });
  assert.ok(rContentArr.result.content[1].text.includes("error: keep-this-exact-line at src/a.js:12:3"));
});
