// Zero-dependency Verification Receipt generator (v2.6.1).
// Produces copy-paste-ready PR Markdown strictly from real git diff stats
// (unstaged + staged + untracked, UNKNOWN on git error), strict numeric exit codes,
// optional Browser QA output, Auditor verdict, and DB cost proof.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Collect unstaged, staged, and untracked changes safely. Returns { ok, stat, error? }. */
export function collectGitDiffStat(repoDir) {
  if (!repoDir || typeof repoDir !== "string" || !fs.existsSync(repoDir)) {
    return { ok: false, stat: "", error: `directory not found: ${repoDir || "(empty)"}` };
  }
  const runGit = (gitArgs, cwd = repoDir) =>
    execFileSync("git", gitArgs, {
      cwd,
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();

  try {
    const inside = runGit(["rev-parse", "--is-inside-work-tree"]);
    if (inside !== "true") {
      return { ok: false, stat: "", error: "not inside a git work tree" };
    }
    const repoTop = path.resolve(runGit(["rev-parse", "--show-toplevel"]));
    const unstaged = runGit(["diff", "--stat"], repoTop);
    const staged = runGit(["diff", "--cached", "--stat"], repoTop);
    const untrackedRaw = runGit(["ls-files", "--others", "--exclude-standard"], repoTop);
    const untracked = untrackedRaw
      ? untrackedRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      : [];

    const sections = [];
    if (staged) sections.push(`Staged:\n${staged}`);
    if (unstaged) sections.push(`Unstaged:\n${unstaged}`);
    if (untracked.length > 0) sections.push(`Untracked:\n${untracked.map((f) => ` ${f}`).join("\n")}`);
    return { ok: true, stat: sections.join("\n\n"), error: null };
  } catch (err) {
    return {
      ok: false,
      stat: "",
      error: err && err.message ? err.message.split(/\r?\n/)[0] : String(err),
    };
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
 * Requires strict numeric integer exitCode for PASS and never masks git errors as clean.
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
  let diffDisplay;
  if (diffStat !== null && diffStat !== undefined) {
    if (typeof diffStat === "object" && diffStat.ok === false) {
      diffDisplay = `UNKNOWN (git diff unavailable: ${diffStat.error || "unknown error"})`;
    } else if (typeof diffStat === "object" && diffStat.ok === true) {
      diffDisplay = String(diffStat.stat || "").trim() || "(clean working tree / no diff)";
    } else {
      diffDisplay = String(diffStat).trim() || "(clean working tree / no diff)";
    }
  } else {
    const collected = collectGitDiffStat(repoDir);
    diffDisplay = collected.ok
      ? collected.stat || "(clean working tree / no diff)"
      : `UNKNOWN (git diff unavailable: ${collected.error || "unknown error"})`;
  }

  const cmds = Array.isArray(commandsRun) ? commandsRun : [];
  let allCommandsPassed = cmds.length > 0;
  const cmdRows = cmds.map((c) => {
    const rawCode = c ? c.exitCode : undefined;
    const hasValidCode = typeof rawCode === "number" && Number.isInteger(rawCode);
    const passed = hasValidCode && rawCode === 0;
    if (!passed) allCommandsPassed = false;
    const status = passed ? "PASS" : hasValidCode ? "FAIL" : "UNKNOWN";
    return `| \`${escapeCell(c && c.command)}\` | \`${hasValidCode ? rawCode : "?"}\` | **${status}** | ${formatDuration(c && c.durationMs)} |`;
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
    diffDisplay,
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
  try {
    fs.renameSync(tmpFile, target);
  } catch (err) {
    try {
      fs.unlinkSync(tmpFile);
    } catch {}
    throw err;
  }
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
