// Zero-dependency Verification Receipt generator (v2.6).
// Produces copy-paste-ready PR Markdown strictly from real git diff --stat,
// real command exit codes, optional Browser QA output, Auditor verdict, and DB cost proof.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Run `git diff --stat` safely inside repoDir. Returns empty string on non-git/clean tree. */
export function collectGitDiffStat(repoDir) {
  if (!repoDir || typeof repoDir !== "string" || !fs.existsSync(repoDir)) return "";
  try {
    const out = execFileSync("git", ["diff", "--stat"], {
      cwd: repoDir,
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return String(out || "").trim();
  } catch {
    return "";
  }
}

function formatDuration(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return "-";
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(1)}s`;
}

function escapeCell(val) {
  return String(val == null ? "" : val).replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

/**
 * Render a deterministic Verification Receipt Markdown document.
 * Never marks a non-zero exit code as PASS and never fabricates $0.00 cost proof.
 */
export function renderVerificationReceipt({
  slug = "workflow",
  repoDir = null,
  diffStat = null,
  commandsRun = [],
  browserQaResult = null,
  auditorVerdict = "UNAUDITED",
  auditorNotes = "",
  dbCostUsd = null,
  generatedAt = new Date().toISOString(),
} = {}) {
  const resolvedDiffStat = diffStat !== null && diffStat !== undefined
    ? String(diffStat).trim()
    : collectGitDiffStat(repoDir);

  const cmds = Array.isArray(commandsRun) ? commandsRun : [];
  let allCommandsPassed = cmds.length > 0;
  const cmdRows = cmds.map((c) => {
    const code = Number(c && c.exitCode);
    const hasValidCode = Number.isInteger(code);
    const passed = hasValidCode && code === 0;
    if (!passed) allCommandsPassed = false;
    const status = passed ? "PASS" : hasValidCode ? "FAIL" : "UNKNOWN";
    return `| \`${escapeCell(c && c.command)}\` | \`${hasValidCode ? code : "?"}\` | **${status}** | ${formatDuration(c && c.durationMs)} |`;
  });

  const normVerdict = String(auditorVerdict || "UNAUDITED").trim().toUpperCase();
  const hasCostNum = typeof dbCostUsd === "number" && Number.isFinite(dbCostUsd) && dbCostUsd >= 0;
  const zeroCostVerified = hasCostNum && dbCostUsd === 0;
  const billingLine = !hasCostNum
    ? "**UNVERIFIED** (no numeric `dbCostUsd` recorded)"
    : zeroCostVerified
      ? "**`$0.00` verified** (zero billed cost recorded)"
      : `**ALERT: NON-ZERO COST (\`$${dbCostUsd.toFixed(4)}\`)** — billing gate review required`;

  const lines = [
    `# Verification Receipt — \`${escapeCell(slug)}\``,
    "",
    `- **Generated (UTC)**: \`${generatedAt}\``,
    `- **Auditor Verdict**: **${escapeCell(normVerdict)}**`,
    `- **Commands Status**: **${cmds.length === 0 ? "NONE_RECORDED" : allCommandsPassed ? "ALL_PASS" : "FAILED"}**`,
    `- **Billing Proof**: ${billingLine}`,
    "",
    "## Diff Summary (`git diff --stat`)",
    "```text",
    resolvedDiffStat || "(clean working tree / no diff)",
    "```",
    "",
    "## Commands Executed",
  ];

  if (cmdRows.length === 0) {
    lines.push("_No commands recorded._");
  } else {
    lines.push("| Command | Exit Code | Status | Duration |", "|---|---|---|---|", ...cmdRows);
  }

  if (browserQaResult && typeof browserQaResult === "object") {
    const bPass = browserQaResult.passed === true;
    const rtlNote = typeof browserQaResult.rtlOk === "boolean" ? (browserQaResult.rtlOk ? "PASS" : "FAIL") : "n/a";
    const vpNote = typeof browserQaResult.overflowCount === "number" ? `${browserQaResult.overflowCount} overflows` : "n/a";
    lines.push(
      "",
      "## Browser QA",
      `- **Result**: **${bPass ? "PASS" : "FAIL"}**`,
      `- **RTL Check**: \`${rtlNote}\``,
      `- **Viewport Overflow**: \`${vpNote}\``,
      ...(browserQaResult.summary ? [`- **Detail**: ${escapeCell(browserQaResult.summary)}`] : [])
    );
  }

  lines.push("", "## Auditor Notes", auditorNotes && String(auditorNotes).trim() ? String(auditorNotes).trim() : "_No additional notes._", "");

  return {
    markdown: lines.join("\n"),
    allCommandsPassed,
    zeroCostVerified,
    auditorVerdict: normVerdict,
  };
}

/** Write verification-receipt.md atomically inside workDir. */
export function writeVerificationReceipt({ workDir, ...opts } = {}) {
  if (!workDir || typeof workDir !== "string") {
    throw new Error("workDir is required to write verification-receipt.md");
  }
  const rendered = renderVerificationReceipt({
    slug: opts.slug || path.basename(workDir),
    ...opts,
  });
  fs.mkdirSync(workDir, { recursive: true });
  const target = path.join(workDir, "verification-receipt.md");
  const tmpFile = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, rendered.markdown, "utf8");
  fs.renameSync(tmpFile, target);
  return { path: target, ...rendered };
}

function runCli() {
  const args = process.argv.slice(2);
  let workDir = null;
  let repoDir = process.cwd();
  let inputJson = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--work-dir" && args[i + 1]) workDir = args[++i];
    else if (args[i] === "--repo-dir" && args[i + 1]) repoDir = args[++i];
    else if (args[i] === "--input-json" && args[i + 1]) inputJson = args[++i];
  }
  const payload = inputJson ? JSON.parse(fs.readFileSync(inputJson, "utf8")) : {};
  if (workDir) {
    const out = writeVerificationReceipt({ workDir, repoDir, ...payload });
    console.log(JSON.stringify({ path: out.path, allCommandsPassed: out.allCommandsPassed, zeroCostVerified: out.zeroCostVerified }));
  } else {
    console.log(renderVerificationReceipt({ repoDir, ...payload }).markdown);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
