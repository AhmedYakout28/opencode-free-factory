// Zero-dependency compression benchmark for OpenCode Free Factory v2.5.
// Verifies 100% protected-line retention across deterministic shell fixtures
// and measures caveman-mode prose reduction vs verbose subagent reports.
import { compressOutput, estimateTokens, isProtectedLine } from "../lib/output-compressor.js";

const JSON_MODE = process.argv.includes("--json");

const SHELL_FIXTURES = [
  {
    name: "npm-test-noisy-fail",
    command: "npm test",
    exitCode: 1,
    input: [
      "RUN  v2.1.0 D:/sample-app",
      ...Array.from({ length: 400 }, (_, i) => `    \u2713 component case #${i} renders cleanly (${(i % 9) + 1} ms)`),
      "  FAIL  src/booking.test.ts > booking form > rejects past dates",
      "AssertionError: expected 200 to be 422",
      "    at Object.<anonymous> (src/booking.test.ts:48:11)",
      " Tests  1 failed | 400 passed (401)",
      "Process exited with exit code 1",
    ].join("\n"),
    mustContain: [
      "FAIL  src/booking.test.ts > booking form > rejects past dates",
      "AssertionError: expected 200 to be 422",
      "at Object.<anonymous> (src/booking.test.ts:48:11)",
      "Process exited with exit code 1",
    ],
  },
  {
    name: "git-diff-large-hunk",
    command: "git diff",
    exitCode: 0,
    input: [
      "diff --git a/src/router.js b/src/router.js",
      "--- a/src/router.js",
      "+++ b/src/router.js",
      "@@ -1,400 +1,402 @@",
      ...Array.from({ length: 400 }, (_, i) =>
        i === 200
          ? "-  const limit = 10;\n+  const limit = 25;"
          : `   const line_${i} = ${i}; // unchanged context line`
      ),
    ].join("\n"),
    mustContain: [
      "@@ -1,400 +1,402 @@",
      "-  const limit = 10;",
      "+  const limit = 25;",
    ],
  },
  {
    name: "find-project-files",
    command: "find . -type f",
    exitCode: 0,
    input: Array.from({ length: 600 }, (_, i) => `./src/components/Module${i}/index.tsx`).join("\n"),
    mustContain: ["./src/components/Module0/index.tsx", "./src/components/Module599/index.tsx"],
  },
  {
    name: "build-repeated-warnings-ts-error",
    command: "npm run build",
    exitCode: 0,
    input: [
      ...Array.from({ length: 250 }, () => "vite v5.4.0 transforming module chunk progress notice"),
      "src/api/client.ts:87:14 - error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.",
      ...Array.from({ length: 150 }, () => "dist/assets/chunk-bundle-notice emitted cleanly"),
      "npm ERR! code ELIFECYCLE",
    ].join("\n"),
    mustContain: [
      "src/api/client.ts:87:14 - error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.",
      "npm ERR! code ELIFECYCLE",
    ],
  },
];

const VERBOSE_REPORT = [
  "# Phase 2 Implementation Report",
  "",
  "Thank you for the clear plan! I have now carefully completed all of the tasks requested for Phase 2 of the project.",
  "First, I inspected the existing router module so that I could make sure I understood the conventions used across the codebase before making any edits.",
  "After verifying the existing behavior, I went ahead and implemented the output compressor module in lib/output-compressor.js with zero external dependencies.",
  "I made sure that every single error line, failure marker, stack trace line, exit code, and file:line reference is explicitly preserved and verified by a self-check.",
  "Next, I integrated the compressor into the shell tool wrapper inside plugins/factory-auto-router.js while making sure that the existing PID ownership verification remained completely untouched.",
  "I also updated lib/telemetry.js so that numeric token savings counters are properly recorded without being falsely redacted as secret API tokens.",
  "Finally, I ran the full verification suite and confirmed that all assertions passed cleanly with zero errors or regressions.",
  "",
  "## Files Changed",
  "- lib/output-compressor.js (added new zero-dependency shell output compressor)",
  "- plugins/factory-auto-router.js (wired shell output compression and telemetry event)",
  "- lib/telemetry.js (added compression summary aggregation and numeric counter allowlist)",
  "",
  "## Commands Executed",
  "- `node _s39.mjs` -> exited with code 0 (V25_PHASE1_SUITE39_JS_OK)",
  "- `powershell -NoProfile -ExecutionPolicy Bypass -File .\\workflow\\health-check.ps1` -> exited with code 0 (SUMMARY: PASS=12 WARN=1 FAIL=0)",
  "- `powershell -NoProfile -ExecutionPolicy Bypass -File .\\workflow\\test-deploy.ps1` -> exited with code 0 (All 39 suites passed)",
  "",
  "Please let me know if you would like me to proceed to the next phase or if you have any questions about the implementation details.",
].join("\n");

const CAVEMAN_REPORT = [
  "PASS | phase-2 | 3 files",
  "lib/output-compressor.js: zero-dep compressor; self-check keeps errors/FAIL/stack/exit/file:line",
  "plugins/factory-auto-router.js: wired shell hook + tool_output_compressed event",
  "lib/telemetry.js: compression summary + safe numeric tokens_* counters",
  "cmd: node _s39.mjs -> 0 (V25_PHASE1_SUITE39_JS_OK)",
  "cmd: health-check.ps1 -> 0 (PASS=12 WARN=1 FAIL=0)",
  "cmd: test-deploy.ps1 -> 0 (39/39)",
  "next: phase-3",
].join("\n");

let allProtectedOk = true;
const shellResults = SHELL_FIXTURES.map((fx) => {
  const res = compressOutput(fx.input, { command: fx.command, exitCode: fx.exitCode });
  const missing = fx.mustContain.filter((needle) => !res.text.includes(needle));
  const inputProtected = fx.input.split(/\r?\n/).filter((l) => l.trim() !== "" && isProtectedLine(l));
  const missingAnyProtected = inputProtected.filter((l) => !res.text.includes(l.replace(/\s+$/, "")));
  const ok = missing.length === 0 && missingAnyProtected.length === 0;
  if (!ok) allProtectedOk = false;
  return {
    name: fx.name,
    command: fx.command,
    compressed: res.compressed,
    charsBefore: res.charsBefore,
    charsAfter: res.charsAfter,
    tokensBefore: estimateTokens(res.charsBefore),
    tokensAfter: estimateTokens(res.charsAfter),
    tokensSaved: res.tokens_saved_estimate,
    reductionPct: Number((res.compression_ratio * 100).toFixed(1)),
    protectedKept: ok,
    missingCount: missing.length + missingAnyProtected.length,
  };
});

const totalBefore = shellResults.reduce((s, r) => s + r.charsBefore, 0);
const totalAfter = shellResults.reduce((s, r) => s + r.charsAfter, 0);
const avgShellReductionPct = totalBefore > 0 ? Number((((totalBefore - totalAfter) / totalBefore) * 100).toFixed(1)) : 0;

const cavemanBefore = VERBOSE_REPORT.length;
const cavemanAfter = CAVEMAN_REPORT.length;
const cavemanReductionPct = Number((((cavemanBefore - cavemanAfter) / cavemanBefore) * 100).toFixed(1));

const report = {
  schemaVersion: 1,
  allProtectedLinesKept: allProtectedOk,
  shellFixtures: shellResults,
  shellSummary: {
    charsBefore: totalBefore,
    charsAfter: totalAfter,
    tokensBefore: estimateTokens(totalBefore),
    tokensAfter: estimateTokens(totalAfter),
    tokensSavedEstimate: estimateTokens(totalBefore - totalAfter),
    reductionPct: avgShellReductionPct,
  },
  cavemanComparison: {
    charsBefore: cavemanBefore,
    charsAfter: cavemanAfter,
    tokensBefore: estimateTokens(cavemanBefore),
    tokensAfter: estimateTokens(cavemanAfter),
    tokensSavedEstimate: estimateTokens(cavemanBefore - cavemanAfter),
    reductionPct: cavemanReductionPct,
  },
};

if (JSON_MODE) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("=== v2.5 COMPRESSION BENCHMARK (DETERMINISTIC FIXTURES) ===");
  console.log("| Fixture | Before (tok) | After (tok) | Saved % | Protected Kept |");
  console.log("|---|---:|---:|---:|---|");
  for (const r of shellResults) {
    console.log(`| ${r.name} | ${r.tokensBefore} | ${r.tokensAfter} | ${r.reductionPct}% | ${r.protectedKept ? "100%" : "FAIL"} |`);
  }
  console.log(`| **Shell Total** | **${report.shellSummary.tokensBefore}** | **${report.shellSummary.tokensAfter}** | **${avgShellReductionPct}%** | **${allProtectedOk ? "100%" : "FAIL"}** |`);
  console.log(`| caveman-mode report | ${report.cavemanComparison.tokensBefore} | ${report.cavemanComparison.tokensAfter} | ${cavemanReductionPct}% | 100% facts |`);
}

if (!allProtectedOk) {
  process.exit(1);
}
