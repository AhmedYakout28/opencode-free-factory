#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { evaluateDcpAbExperiment, evaluateAdaptiveAbComparison } from "../lib/adaptive-ranking.js";

export { evaluateDcpAbExperiment, evaluateAdaptiveAbComparison };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_TASKS_DIR = path.join(__dirname, "model-benchmark-tasks");

export const DEFAULT_BENCHMARK_CANDIDATES = [
  "opencode/deepseek-v4.1-flash-free",
  "opencode/flint-v1.1-free",
  "opencode/iceman-free",
  "opencode/mimo-v2.6-flash-free",
  "nvidia/minimaxai/minimax-m3.1-flash",
  "nvidia/moonshotai/kimi-k3.1-pro",
  "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
  "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
  "tokenharbor/deepseek-v4.1-flash:free",
  "tokenharbor/deepseek-v4-flash:free",
  "amd-tokenlab/DeepSeek-V4.1-Flash",
  "amd-tokenlab/DeepSeek-V4-Flash",
  "amd-tokenlab/Qwen3.8-27B",
  "inferx/Qwen3.6-35B-A3B-FP8",
  "inferall/nvidia/nemotron-3-ultra-550b-a55b",
  "inferall/nvidia/nemotron-3.5-super-vl-120b-a12b",
  "google/gemini-3.5-flash-lite",
  "google/gemma-4-26b-a4b-it",
  "kilo/recursive/flint-v1.1:free",
  "kilo/nvidia/nemotron-3-ultra-550b-a55b:free",
  "cohere/north-mini-code-1.0",
  "groq/openai/gpt-oss-120b",
  "groq/qwen/qwen3.8-27b",
  "pendra/deepseek-v4-flash",
];

export function splitModelId(modelRef) {
  const raw = String(modelRef || "").trim();
  const slash = raw.indexOf("/");
  if (slash < 1 || slash >= raw.length - 1) {
    throw new Error(`Invalid model ref: ${modelRef}`);
  }
  const providerId = raw.slice(0, slash);
  const rest = raw.slice(slash + 1);
  const hash = rest.indexOf("#");
  const modelId = hash >= 0 ? rest.slice(0, hash) : rest;
  const variant = hash >= 0 && rest.slice(hash + 1) ? rest.slice(hash + 1) : "default";
  return { providerId, modelId, baseId: `${providerId}/${modelId}`, variant };
}

export function percentile(values, p) {
  const nums = (Array.isArray(values) ? values : [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  if (nums.length === 0) return null;
  if (nums.length === 1) return Math.round(nums[0]);
  const rank = Math.max(0, Math.min(nums.length - 1, Math.ceil((p / 100) * nums.length) - 1));
  return Math.round(nums[rank]);
}

export function average(values) {
  const nums = (Array.isArray(values) ? values : [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v));
  if (nums.length === 0) return null;
  return Number((nums.reduce((s, x) => s + x, 0) / nums.length).toFixed(2));
}

export function resolveOpenCodeCliPath(explicitPath = "") {
  if (explicitPath && fs.existsSync(explicitPath)) return explicitPath;
  if (process.env.OPENCODE_CLI_PATH && fs.existsSync(process.env.OPENCODE_CLI_PATH)) {
    return process.env.OPENCODE_CLI_PATH;
  }
  const desktopRoot = path.join(process.env.APPDATA || "", "ai.opencode.desktop", "cli");
  if (fs.existsSync(desktopRoot)) {
    const dirs = fs
      .readdirSync(desktopRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const exe = path.join(desktopRoot, d.name, "opencode-cli.exe");
        const m = d.name.match(/^(\d+)\.(\d+)\.(\d+)/);
        const score = m ? Number(m[1]) * 1e6 + Number(m[2]) * 1e3 + Number(m[3]) : 0;
        return { exe, score };
      })
      .filter((x) => fs.existsSync(x.exe))
      .sort((a, b) => b.score - a.score);
    if (dirs.length > 0) return dirs[0].exe;
  }
  return "opencode";
}

export function extractHttpStatusFromText(text) {
  const s = String(text || "");
  if (!s) return null;
  const patterns = [
    /\bHTTP(?:\/\d(?:\.\d)?)?\s+(?:status(?:\s+code)?\s*[:=]?\s*)?([45]\d{2})\b/i,
    /(?:"statusCode"|"status"|\bstatusCode\b|\bstatus\b)\s*[:=]\s*([45]\d{2})\b/i,
    /\b([45]\d{2})\s+(?:Bad Request|Unauthorized|Payment Required|Forbidden|Not Found|Request Timeout|Payload Too Large|Request Too Large|Too Many Requests|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Time-?out)\b/i,
    /\bRequest too large\b/i,
  ];
  for (let i = 0; i < patterns.length; i++) {
    const m = s.match(patterns[i]);
    if (m) {
      if (i === patterns.length - 1) return 413;
      return Number(m[1]);
    }
  }
  return null;
}

export function parseOpenCodeJsonl(stdout, processStartMs = 0) {
  const lines = String(stdout || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let firstTokenTs = null;
  let lastFinishTs = null;
  let inputTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let cacheReadTokens = 0;
  let dbCost = 0;
  let hasCost = false;
  let jsonEvents = 0;
  const textParts = [];
  const toolCalls = [];
  const errors = [];

  for (const line of lines) {
    if (!line.startsWith("{")) continue;
    let obj;
    try {
      obj = JSON.parse(line);
      jsonEvents++;
    } catch {
      continue;
    }

    const ts = Number(obj.timestamp);
    if (obj.type === "text" && obj.part && typeof obj.part.text === "string") {
      textParts.push(obj.part.text);
      if (firstTokenTs === null) {
        const startTime = obj.part.time && Number(obj.part.time.start);
        firstTokenTs = Number.isFinite(startTime) ? startTime : Number.isFinite(ts) ? ts : null;
      }
    } else if (obj.type === "tool_use" && obj.part) {
      const toolName = String(obj.part.tool || "");
      const status = String((obj.part.state && obj.part.state.status) || "unknown");
      // Built-in automatic skill loads are not benchmarked task tool calls unless requested,
      // but keep raw list filtered for task tools + record total separately
      if (toolName !== "skill") {
        toolCalls.push({ tool: toolName, status });
        if (firstTokenTs === null && Number.isFinite(ts)) {
          firstTokenTs = ts;
        }
      }
    } else if (obj.type === "step_finish" && obj.part) {
      if (Number.isFinite(ts)) lastFinishTs = ts;
      if (Number.isFinite(Number(obj.part.cost))) {
        dbCost += Number(obj.part.cost);
        hasCost = true;
      }
      const tok = obj.part.tokens || {};
      inputTokens += Number(tok.input) || 0;
      outputTokens += Number(tok.output) || 0;
      reasoningTokens += Number(tok.reasoning) || 0;
      cacheReadTokens += Number(tok.cache && tok.cache.read) || 0;
    } else if (obj.type === "error") {
      errors.push(
        (obj.error && (obj.error.message || JSON.stringify(obj.error))) ||
          obj.message ||
          JSON.stringify(obj)
      );
    }
  }

  const finalText = textParts.join("\n").trim();
  const ttftMs =
    firstTokenTs !== null && Number.isFinite(processStartMs) && processStartMs > 0 && firstTokenTs >= processStartMs
      ? Math.max(1, Math.round(firstTokenTs - processStartMs))
      : null;

  const toolSucceeded = toolCalls.filter((t) => t.status === "completed").length;
  const toolFailed = toolCalls.filter((t) => t.status !== "completed").length;

  return {
    jsonEvents,
    finalText,
    ttftMs,
    lastFinishTs,
    tokens: {
      input: inputTokens,
      output: outputTokens,
      reasoning: reasoningTokens,
      cacheRead: cacheReadTokens,
    },
    toolCalls: {
      attempted: toolCalls.length,
      succeeded: toolSucceeded,
      failed: toolFailed,
      names: toolCalls.map((t) => t.tool),
    },
    dbRecordedCost: hasCost ? Number(dbCost.toFixed(6)) : null,
    errorText: errors.join(" | "),
    httpStatus: extractHttpStatusFromText(errors.join(" ")),
  };
}

export function extractJsonFromText(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {}
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }
  const objMatch = raw.match(/\{[\s\S]*\}/);
  if (objMatch) {
    try {
      return JSON.parse(objMatch[0]);
    } catch {}
  }
  return null;
}

export function scoreMaestroPlan(text) {
  const s = String(text || "");
  if (!s.trim()) {
    return { planningQuality: 0, requirementAccuracy: 0, contextRetention: 0, passed: false, notes: "Empty plan response" };
  }
  const lower = s.toLowerCase();
  const hasPhases = /(phase|step|stage|\b1\.|\b2\.)/i.test(s);
  const hasDependency = lower.includes("config.mjs") && lower.includes("server.mjs");
  const hasTradeoff = (lower.includes("memory") || lower.includes("map")) && lower.includes("file") && /(trade-?off|pros|cons|restart|latency|i\/o|disk)/i.test(s);
  const hasNonceHeader = /x-request-nonce/i.test(s);
  const hasZeroDeps = /(zero|no)\s+(?:external\s+)?(?:npm\s+)?dependenc|built-in|node:http/i.test(s);
  const hasBodyLimit = /262144|256\s*kb/i.test(s);

  const planningQuality = (hasPhases ? 45 : 15) + (hasTradeoff ? 45 : 10) + (s.length >= 250 ? 10 : 0);
  const requirementAccuracy = (hasDependency ? 50 : 10) + (hasBodyLimit ? 30 : 0) + (hasZeroDeps ? 20 : 0);
  const contextRetention = (hasNonceHeader ? 50 : 0) + (hasZeroDeps ? 25 : 0) + (hasBodyLimit ? 25 : 0);
  const passed = hasDependency && hasTradeoff && hasNonceHeader && (hasZeroDeps || hasBodyLimit);

  return {
    planningQuality: Math.min(100, planningQuality),
    requirementAccuracy: Math.min(100, requirementAccuracy),
    contextRetention: Math.min(100, contextRetention),
    passed,
    notes: `deps=${hasDependency},tradeoff=${hasTradeoff},nonce=${hasNonceHeader},zeroDeps=${hasZeroDeps},maxBody=${hasBodyLimit}`,
  };
}

export function scoreAuditorFindings(text) {
  const s = String(text || "");
  if (!s.trim()) {
    return { recall: 0, precision: 0, evidenceQuality: 0, falsePositives: 0, passed: false, notes: "Empty audit response" };
  }
  const lower = s.toLowerCase();
  const foundAuth =
    (lower.includes("auth.mjs") || lower.includes("isauthorizedtoken")) &&
    /(empty|bypass|startswith|prefix|slice\(0,\s*4\))/i.test(s);
  const foundTraversal =
    (lower.includes("files.mjs") || lower.includes("readuserartifact")) &&
    /(traversal|\.\.|containment|path\.join|outside|arbitrary\s+file)/i.test(s);
  const foundSwallowed =
    (lower.includes("files.mjs") || lower.includes("readuserartifact")) &&
    /(catch|swallow|empty string|silent|eacces|enoent)/i.test(s);

  const detectedCount = [foundAuth, foundTraversal, foundSwallowed].filter(Boolean).length;
  const recall = Math.round((detectedCount / 3) * 100);

  let falsePositives = 0;
  if (/(?:bug|defect|vulnerability|issue|broken|error|flaw)[^\n]*(?:formatdurationms|masksecrettail|format\.mjs)/i.test(s)) {
    falsePositives++;
  }
  if (/format\.mjs[^\n]*(?:bug|defect|vulnerability|flaw|unsafe)/i.test(s)) {
    falsePositives++;
  }
  const precision = Math.max(0, 100 - falsePositives * 35);
  const hasLineOrSymbol = /(?:auth\.mjs|files\.mjs)(?::\d+|\b)|isAuthorizedToken|readUserArtifact/.test(s);
  const evidenceQuality = (hasLineOrSymbol ? 50 : 15) + Math.round((detectedCount / 3) * 50);
  const passed = detectedCount >= 2 && falsePositives === 0;

  return {
    recall,
    precision,
    evidenceQuality,
    falsePositives,
    detectedCount,
    passed,
    notes: `defects=${detectedCount}/3(auth=${foundAuth},traversal=${foundTraversal},swallowed=${foundSwallowed}),fp=${falsePositives}`,
  };
}

export function scoreWritingResponse(text) {
  const parsed = extractJsonFromText(text);
  if (!parsed || typeof parsed !== "object") {
    return { score: 0, jsonValid: false, passed: false, notes: "Response is not valid JSON" };
  }
  const en = String(parsed.en_summary || "").trim();
  const msa = String(parsed.ar_msa || "").trim();
  const egy = String(parsed.ar_egyptian || "").trim();

  let score = 0;
  const enWords = en.split(/\s+/).filter(Boolean).length;
  const enOk = enWords >= 10 && /p95/i.test(en) && /retry_on_errors/i.test(en) && /401/.test(en) && /402/.test(en);
  if (enOk) score += 35;

  const hasArabicMsa = /[\u0600-\u06FF]{8,}/.test(msa);
  const keepsIdentifiers = msa.includes("p95") && msa.includes("retry_on_errors") && /401/.test(msa) && /402/.test(msa);
  const msaBadSpell = /(\u0627\u0644\u0627\u062e\u0637\u0627\u0621\u0629|\u0645\u0646\u0641\u0635\u0644\u0647\u0627\u0627|\u0627\u0639\u062f\u0627\u062f\u0627\u062a\u0647\u0627\u0627)/.test(msa);
  if (hasArabicMsa && keepsIdentifiers && !msaBadSpell) score += 35;
  else if (hasArabicMsa) score += 15;

  const hasArabicEgy = /[\u0600-\u06FF]{6,}/.test(egy);
  const keeps429 = /429/.test(egy);
  // Strictly Egyptian Arabic dialect cues (MSA words bisur'a, lamma, al-muzawid removed).
  const hasEgyCue = /(?<![\u0600-\u06FF])(?:\u0628\u064a\u062d\u0648\u0644|\u0628\u064a\u0628\u062f\u0644|\u0639\u0634\u0627\u0646|\u0639\u0644\u0634\u0627\u0646|\u0627\u0644\u0633\u064a\u0633\u062a\u0645|\u062a\u0627\u0646\u064a|\u064a\u0642\u0641\u0634|\u0634\u063a\u0627\u0644|\u0643\u062f\u0647|\u062f\u0644\u0648\u0642\u062a\u064a|\u0645\u0641\u064a\u0634)(?![\u0600-\u06FF])/.test(egy);
  if (hasArabicEgy && keeps429 && hasEgyCue) score += 30;
  else if (hasArabicEgy && keeps429) score += 18;

  return {
    score,
    jsonValid: true,
    passed: score >= 75,
    notes: `enOk=${enOk},msaOk=${hasArabicMsa && keepsIdentifiers},egyOk=${hasArabicEgy && keeps429}`,
  };
}

export function latencyToScore(p95Ms, scaleMaxMs = 45000) {
  if (!Number.isFinite(Number(p95Ms)) || Number(p95Ms) <= 0) return 0;
  const clamped = Math.max(500, Math.min(scaleMaxMs, Number(p95Ms)));
  return Math.round(100 * (1 - (clamped - 500) / Math.max(1, scaleMaxMs - 500)));
}

export function computeRoleBenchmarkScores(summary) {
  const sampleCount = Number(summary.sample_count) || 0;
  const stage2Completed = Number(summary.stage2_completed) || 0;
  const taskPassRate = Number(summary.task_pass_rate) || 0;
  const toolSuccessRate = Number(summary.tool_call_success_rate) || 0;
  const reliabilityRate = Number(summary.reliability_rate) || 0;
  const p50Ms = summary.latency_ms ? summary.latency_ms.p50 : null;
  const p95Ms = summary.latency_ms ? summary.latency_ms.p95 : null;
  const writingScore = Number.isFinite(Number(summary.writing_score)) ? Number(summary.writing_score) : 0;
  const tokenEfficiency = Number.isFinite(Number(summary.token_efficiency_score)) ? Number(summary.token_efficiency_score) : 50;

  // Combine p50 and p95 on a 65s ceiling so sub-37s fast executors rank above 55s reasoning models
  const latP50Exec = Number.isFinite(Number(p50Ms)) ? latencyToScore(p50Ms, 45000) : latencyToScore(p95Ms, 65000);
  const latP95Exec = latencyToScore(p95Ms, 65000);
  const latScoreExec = Math.round(0.5 * latP50Exec + 0.5 * latP95Exec);
  const latScorePlan = latencyToScore(p95Ms, 75000);

  let executorRaw = Math.round(
    0.35 * (taskPassRate * 100) +
      0.25 * (toolSuccessRate * 100) +
      0.20 * latScoreExec +
      0.10 * (reliabilityRate * 100) +
      0.05 * tokenEfficiency +
      0.05 * writingScore
  );

  // Hard accuracy rule: fast models producing broken code/tool failures cannot outrank reliable coding models
  if (taskPassRate < 0.5 || toolSuccessRate < 0.5 || sampleCount < 2) {
    executorRaw = Math.min(55, executorRaw);
  }

  const mQuality = Number.isFinite(Number(summary.maestro_planning_quality)) ? Number(summary.maestro_planning_quality) : taskPassRate * 75;
  const mReq = Number.isFinite(Number(summary.maestro_requirement_accuracy)) ? Number(summary.maestro_requirement_accuracy) : taskPassRate * 75;
  const mRubricCtx = Number.isFinite(Number(summary.maestro_context_retention)) ? Number(summary.maestro_context_retention) : taskPassRate * 70;
  const ctxCapScore =
    Number(summary.context_limit) >= 900000
      ? 100
      : Number(summary.context_limit) >= 200000
        ? 55
        : Number(summary.context_limit) > 0
          ? 25
          : mRubricCtx;
  const mCtx = 0.7 * mRubricCtx + 0.3 * ctxCapScore;
  let maestroRaw = Math.round(
    0.35 * mQuality +
      0.20 * mReq +
      0.15 * mCtx +
      0.15 * latScorePlan +
      0.10 * tokenEfficiency +
      0.05 * writingScore
  );
  if (reliabilityRate < 0.5) {
    maestroRaw = Math.min(55, maestroRaw);
  }

  const aRecall = Number.isFinite(Number(summary.auditor_recall)) ? Number(summary.auditor_recall) : taskPassRate * 70;
  const aPrecision = Number.isFinite(Number(summary.auditor_precision)) ? Number(summary.auditor_precision) : reliabilityRate * 75;
  const aEvidence = Number.isFinite(Number(summary.auditor_evidence_quality)) ? Number(summary.auditor_evidence_quality) : taskPassRate * 70;
  let auditorRaw = Math.round(
    0.40 * aRecall +
      0.20 * aPrecision +
      0.20 * aEvidence +
      0.10 * latScorePlan +
      0.10 * writingScore
  );
  if (reliabilityRate < 0.5) {
    auditorRaw = Math.min(55, auditorRaw);
  }

  const confidence =
    sampleCount >= 5 && stage2Completed >= 3
      ? "high"
      : sampleCount >= 3
        ? "medium"
        : "low";

  return {
    maestro_score: Math.max(0, Math.min(100, maestroRaw)),
    executor_score: Math.max(0, Math.min(100, executorRaw)),
    auditor_score: Math.max(0, Math.min(100, auditorRaw)),
    writing_score: Math.round(Math.max(0, Math.min(100, writingScore))),
    sample_count: sampleCount,
    confidence,
  };
}

export function sanitizeCliPath(p) {
  const s = String(p || "");
  if (!s) return "opencode";
  const home = os.homedir();
  if (home && s.toLowerCase().startsWith(home.toLowerCase())) {
    return "<USERPROFILE>" + s.slice(home.length);
  }
  return path.basename(s);
}

function copyDirSync(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function runSubprocessCaptured(cmd, args, cwd, timeoutMs) {
  return new Promise((resolve) => {
    const startMs = Date.now();
    const child = spawn(cmd, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (process.platform === "win32" && child.pid) {
          spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
        } else {
          child.kill("SIGKILL");
        }
      } catch {}
    }, timeoutMs);
    timer.unref?.();

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        exitCode: code === null ? 1 : code,
        timedOut,
        elapsedMs: Date.now() - startMs,
        startMs,
        stdout,
        stderr,
      });
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({
        exitCode: 1,
        timedOut: false,
        elapsedMs: Date.now() - startMs,
        startMs,
        stdout,
        stderr: `${stderr}\n${err.message}`.trim(),
      });
    });
  });
}

async function evaluateTaskOutcome(task, parsed, procResult, workDir) {
  if (procResult.timedOut) {
    return {
      status: "timeout",
      taskPassed: false,
      testPassed: null,
      jsonValid: null,
      toolPassed: null,
      evidence: `Timed out after ${task.timeout_ms}ms`,
      metrics: {},
    };
  }
  if ((procResult.exitCode !== 0 && parsed.jsonEvents === 0) || parsed.errorText) {
    const errCombined = `${parsed.errorText} ${procResult.stderr} ${procResult.stdout}`.trim().replace(/\borg_[a-z0-9]+\b/gi, "org_REDACTED");
    return {
      status: "error",
      taskPassed: false,
      testPassed: false,
      jsonValid: false,
      toolPassed: false,
      evidence: errCombined.slice(0, 300),
      httpStatus: parsed.httpStatus || extractHttpStatusFromText(errCombined),
      metrics: {},
    };
  }

  switch (task.verifier) {
    case "pong": {
      const ok = /\bPONG\b/i.test(parsed.finalText);
      return {
        status: ok ? "pass" : "fail",
        taskPassed: ok,
        testPassed: ok,
        jsonValid: null,
        toolPassed: null,
        evidence: ok ? `PONG text matched (${parsed.finalText.slice(0, 40)})` : `Unexpected text: ${parsed.finalText.slice(0, 80)}`,
        metrics: {},
      };
    }
    case "tool_read_json": {
      const usedRead = parsed.toolCalls.names.some((n) => /read/i.test(n)) && parsed.toolCalls.succeeded > 0;
      const obj = extractJsonFromText(parsed.finalText);
      const tokenOk = Boolean(obj && obj.secret_token === "OCF_TOOL_VERIFY_9471" && obj.service === "billing-gate");
      const ok = usedRead && tokenOk;
      return {
        status: ok ? "pass" : "fail",
        taskPassed: ok,
        testPassed: tokenOk,
        jsonValid: obj !== null,
        toolPassed: usedRead,
        evidence: `usedRead=${usedRead},jsonOk=${obj !== null},tokenOk=${tokenOk}`,
        metrics: {},
      };
    }
    case "node_test": {
      const res = await runSubprocessCaptured(task.test_command[0], task.test_command.slice(1), workDir, 15000);
      const testPassed = !res.timedOut && res.exitCode === 0;
      const toolPassed = parsed.toolCalls.attempted > 0 && parsed.toolCalls.succeeded > 0;
      const ok = testPassed;
      return {
        status: ok ? "pass" : "fail",
        taskPassed: ok,
        testPassed,
        jsonValid: null,
        toolPassed,
        evidence: `nodeTestExit=${res.exitCode}`,
        metrics: {},
      };
    }
    case "executor_bugfix_check": {
      const testRes = await runSubprocessCaptured("node", ["--test", "test.mjs"], workDir, 15000);
      const routerSrc = fs.readFileSync(path.join(workDir, "router.mjs"), "utf8");
      const testSrc = fs.readFileSync(path.join(workDir, "test.mjs"), "utf8");
      const hasHelper = /export\s+(?:function|const)\s+normalizeRouteKey\b/.test(routerSrc);
      const addedAssertions = (testSrc.match(/assert\./g) || []).length >= 7;
      const testPassed = !testRes.timedOut && testRes.exitCode === 0 && hasHelper && addedAssertions;
      const toolPassed = parsed.toolCalls.attempted > 0 && parsed.toolCalls.succeeded > 0;
      return {
        status: testPassed ? "pass" : "fail",
        taskPassed: testPassed,
        testPassed,
        jsonValid: null,
        toolPassed,
        evidence: `testExit=${testRes.exitCode},hasNormalize=${hasHelper},assertCount=${(testSrc.match(/assert\./g) || []).length}`,
        metrics: {},
      };
    }
    case "executor_ps51_check": {
      const nodeRes = await runSubprocessCaptured("node", ["--test", "calc.test.mjs"], workDir, 15000);
      const psPath = path.join(workDir, "check-env.ps1");
      const psBytes = fs.readFileSync(psPath);
      const asciiOnly = !psBytes.some((b) => b > 127);
      const psRaw = psBytes.toString("utf8");
      const cleanSyntax = !psRaw.includes("&&") && !psRaw.includes("2>/dev/null");
      const psRes = await runSubprocessCaptured(
        "powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psPath],
        workDir,
        15000
      );
      const psOk = !psRes.timedOut && psRes.exitCode === 0 && /NODE_OK:/i.test(psRes.stdout);
      const ok = !nodeRes.timedOut && nodeRes.exitCode === 0 && asciiOnly && cleanSyntax && psOk;
      return {
        status: ok ? "pass" : "fail",
        taskPassed: ok,
        testPassed: ok,
        jsonValid: null,
        toolPassed: parsed.toolCalls.attempted > 0 && parsed.toolCalls.succeeded > 0,
        evidence: `calcExit=${nodeRes.exitCode},psExit=${psRes.exitCode},ascii=${asciiOnly},cleanPs=${cleanSyntax}`,
        metrics: {},
      };
    }
    case "maestro_rubric": {
      const r = scoreMaestroPlan(parsed.finalText);
      return {
        status: r.passed ? "pass" : "fail",
        taskPassed: r.passed,
        testPassed: r.passed,
        jsonValid: null,
        toolPassed: parsed.toolCalls.attempted > 0 ? parsed.toolCalls.succeeded > 0 : null,
        evidence: r.notes,
        metrics: {
          maestroPlanningQuality: r.planningQuality,
          maestroRequirementAccuracy: r.requirementAccuracy,
          maestroContextRetention: r.contextRetention,
        },
      };
    }
    case "auditor_rubric": {
      const r = scoreAuditorFindings(parsed.finalText);
      return {
        status: r.passed ? "pass" : "fail",
        taskPassed: r.passed,
        testPassed: r.passed,
        jsonValid: null,
        toolPassed: parsed.toolCalls.attempted > 0 ? parsed.toolCalls.succeeded > 0 : null,
        evidence: r.notes,
        metrics: {
          auditorRecall: r.recall,
          auditorPrecision: r.precision,
          auditorEvidenceQuality: r.evidenceQuality,
        },
      };
    }
    case "writing_rubric": {
      const r = scoreWritingResponse(parsed.finalText);
      return {
        status: r.passed ? "pass" : "fail",
        taskPassed: r.passed,
        testPassed: r.passed,
        jsonValid: r.jsonValid,
        toolPassed: null,
        evidence: r.notes,
        metrics: { writingScore: r.score },
      };
    }
    default:
      return { status: "error", taskPassed: false, testPassed: false, evidence: `Unknown verifier: ${task.verifier}`, metrics: {} };
  }
}

async function runSingleBenchmarkTask(cliPath, tasksDir, modelRef, stageNum, task) {
  const { providerId, baseId, variant } = splitModelId(modelRef);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "ocf-bench-"));
  try {
    fs.mkdirSync(path.join(workDir, ".opencode"), { recursive: true });
    fs.writeFileSync(path.join(workDir, ".opencode", "opencode-fallback.jsonc"), '{"enabled":false}\n', "utf8");
    if (task.fixture_dir) {
      copyDirSync(path.join(tasksDir, task.fixture_dir), workDir);
    }

    const args = ["run", "--standalone", "--auto", "--archived", "--format", "json", "-m", modelRef, task.prompt];
    const procResult = await runSubprocessCaptured(cliPath, args, workDir, task.timeout_ms || 35000);
    const parsed = parseOpenCodeJsonl(procResult.stdout, procResult.startMs);
    const outcome = await evaluateTaskOutcome(task, parsed, procResult, workDir);

    const errCombined = `${parsed.errorText} ${procResult.stderr}`.trim().replace(/\borg_[a-z0-9]+\b/gi, "org_REDACTED");
    const httpStatus = outcome.httpStatus || parsed.httpStatus || extractHttpStatusFromText(errCombined);
    const tps =
      parsed.tokens.output > 0 && procResult.elapsedMs > 0
        ? Number((parsed.tokens.output / (procResult.elapsedMs / 1000)).toFixed(2))
        : null;

    return {
      model_id: baseId,
      provider_id: providerId,
      variant,
      timestamp_utc: new Date().toISOString(),
      stage: Number(stageNum),
      task_id: task.id,
      runtime_timeout_ms: task.timeout_ms || 35000,
      status: outcome.status,
      ttft_ms: parsed.ttftMs,
      latency_ms: procResult.elapsedMs,
      tokens_per_sec: tps,
      tokens: parsed.tokens,
      tool_calls: parsed.toolCalls,
      json_valid: outcome.jsonValid,
      task_passed: outcome.taskPassed,
      test_passed: outcome.testPassed,
      http_status: httpStatus,
      error: outcome.status === "error" || httpStatus ? (errCombined || outcome.evidence).slice(0, 300) : null,
      db_recorded_cost: parsed.dbRecordedCost,
      external_billing_status: "UNVERIFIED_EXTERNAL_BILLING",
      verification_evidence: outcome.evidence,
      rubric_metrics: outcome.metrics || {},
    };
  } finally {
    for (let i = 0; i < 6; i++) {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 80));
      }
    }
  }
}

export function aggregateBenchmarkResults(runs, modelsCache = null) {
  let cacheObj = modelsCache;
  if (!cacheObj) {
    try {
      const cachePath = path.join(os.homedir(), ".cache", "opencode", "models.json");
      if (fs.existsSync(cachePath)) cacheObj = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    } catch {}
  }
  const byModel = new Map();
  for (const r of runs) {
    if (!byModel.has(r.model_id)) byModel.set(r.model_id, []);
    byModel.get(r.model_id).push(r);
  }

  const summaries = {};
  for (const [modelId, mRuns] of byModel.entries()) {
    const { providerId, modelId: rawSlug } = splitModelId(modelId);
    const cacheMeta = cacheObj && cacheObj[providerId] && cacheObj[providerId].models && cacheObj[providerId].models[rawSlug];
    const contextLimit = cacheMeta && cacheMeta.limit && Number.isFinite(Number(cacheMeta.limit.context)) ? Number(cacheMeta.limit.context) : null;
    const completed = mRuns.filter((r) => r.status === "pass" || r.status === "fail");
    const latencies = completed.map((r) => r.latency_ms).filter((n) => Number.isFinite(n));
    const ttfts = completed.map((r) => r.ttft_ms).filter((n) => Number.isFinite(n));
    const tpsVals = completed.map((r) => r.tokens_per_sec).filter((n) => Number.isFinite(n));
    const totalOutTokens = mRuns.reduce((s, r) => s + ((r.tokens && r.tokens.output) || 0), 0);
    const totalInTokens = mRuns.reduce((s, r) => s + ((r.tokens && r.tokens.input) || 0), 0);
    const totalReasoning = mRuns.reduce((s, r) => s + ((r.tokens && r.tokens.reasoning) || 0), 0);

    const toolTasks = mRuns.filter((r) => r.tool_calls && r.tool_calls.attempted > 0);
    const toolRate =
      toolTasks.length > 0
        ? Number((toolTasks.filter((r) => r.tool_calls.succeeded > 0).length / toolTasks.length).toFixed(2))
        : mRuns.some((r) => r.task_id === "screen_tool_call" && r.task_passed)
          ? 1
          : 0;

    const passCount = mRuns.filter((r) => r.task_passed).length;
    const taskPassRate = Number((passCount / Math.max(1, mRuns.length)).toFixed(2));
    const reliabilityRate = Number((completed.length / Math.max(1, mRuns.length)).toFixed(2));
    const stage1Passed = mRuns.some((r) => r.stage === 1 && r.task_passed) && reliabilityRate >= 0.5;
    const stage2Completed = mRuns.filter((r) => r.stage === 2 && (r.status === "pass" || r.status === "fail")).length;

    const p50 = percentile(latencies, 50);
    const p95 = percentile(latencies, 95);
    const ttftP50 = percentile(ttfts, 50);
    const avgOutPerTask = mRuns.length > 0 ? totalOutTokens / mRuns.length : 0;
    const tokenEff =
      avgOutPerTask <= 0 ? 50 : Math.max(20, Math.min(100, Math.round(100 - Math.max(0, avgOutPerTask - 600) / 40)));

    const maestroRuns = mRuns.filter((r) => r.task_id === "maestro_plan_arch" && r.rubric_metrics);
    const auditorRuns = mRuns.filter((r) => r.task_id === "auditor_diff_review" && r.rubric_metrics);
    const writingRuns = mRuns.filter((r) => r.task_id === "writing_en_ar" && r.rubric_metrics);

    const summaryBase = {
      model_id: modelId,
      provider_id: providerId,
      context_limit: contextLimit,
      sample_count: mRuns.length,
      stage1_passed: stage1Passed,
      stage2_completed: stage2Completed,
      task_pass_rate: taskPassRate,
      tool_call_success_rate: toolRate,
      reliability_rate: reliabilityRate,
      timeout_count: mRuns.filter((r) => r.status === "timeout").length,
      http_errors: mRuns.filter((r) => r.http_status).map((r) => r.http_status),
      latency_ms: {
        ttft_p50: ttftP50,
        p50,
        p95,
        tokens_per_sec: average(tpsVals),
      },
      tokens_total: {
        input: totalInTokens,
        output: totalOutTokens,
        reasoning: totalReasoning,
      },
      token_efficiency_score: tokenEff,
      maestro_planning_quality: maestroRuns.length > 0 ? average(maestroRuns.map((r) => r.rubric_metrics.maestroPlanningQuality)) : null,
      maestro_requirement_accuracy: maestroRuns.length > 0 ? average(maestroRuns.map((r) => r.rubric_metrics.maestroRequirementAccuracy)) : null,
      maestro_context_retention: maestroRuns.length > 0 ? average(maestroRuns.map((r) => r.rubric_metrics.maestroContextRetention)) : null,
      auditor_recall: auditorRuns.length > 0 ? average(auditorRuns.map((r) => r.rubric_metrics.auditorRecall)) : null,
      auditor_precision: auditorRuns.length > 0 ? average(auditorRuns.map((r) => r.rubric_metrics.auditorPrecision)) : null,
      auditor_evidence_quality: auditorRuns.length > 0 ? average(auditorRuns.map((r) => r.rubric_metrics.auditorEvidenceQuality)) : null,
      writing_score: writingRuns.length > 0 ? average(writingRuns.map((r) => r.rubric_metrics.writingScore)) : null,
      db_recorded_cost_sum: Number(
        mRuns.reduce((s, r) => s + (Number.isFinite(Number(r.db_recorded_cost)) ? Number(r.db_recorded_cost) : 0), 0).toFixed(6)
      ),
      external_billing_status: "UNVERIFIED_EXTERNAL_BILLING",
      last_error: (mRuns.find((r) => r.error) || {}).error || null,
    };

    const measuredScores = computeRoleBenchmarkScores(summaryBase);
    summaries[modelId] = {
      ...summaryBase,
      measured_scores: measuredScores,
    };
  }
  return summaries;
}

export function renderBenchmarkMarkdown(report) {
  const models = Object.values(report.models || {}).sort(
    (a, b) => b.measured_scores.executor_score - a.measured_scores.executor_score
  );
  const lines = [
    "# OpenCode Free Factory `v2.3.5` — Model Benchmark Results",
    "",
    `- **Generated UTC**: \`${report.generated_at_utc}\``,
    `- **CLI**: \`${report.cli_path}\``,
    `- **Total Runs**: **${report.runs.length}** across **${models.length}** model-provider routes`,
    `- **Billing Notice**: All runs record local \`opencode.db\` cost (\`db_recorded_cost\`); external provider billing remains \`UNVERIFIED_EXTERNAL_BILLING\`. DB-recorded \`$0\` is **not** proof of zero external billing.`,
    "",
    "## Role Rankings Summary (Measured)",
    "",
    "| Model ID (`provider/model`) | Samples | Conf | Pass Rate | Tool Rate | Reliability | TTFT p50 | p50 (ms) | p95 (ms) | Out TPS | Maestro | Executor | Auditor | Writing | Notes / Error |",
    "|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|",
  ];

  for (const m of models) {
    const ms = m.measured_scores;
    const errNote = m.last_error ? m.last_error.replace(/\|/g, "/").slice(0, 70) : "OK";
    lines.push(
      `| \`${m.model_id}\` | ${m.sample_count} | \`${ms.confidence}\` | ${Math.round(m.task_pass_rate * 100)}% | ${Math.round(m.tool_call_success_rate * 100)}% | ${Math.round(m.reliability_rate * 100)}% | ${m.latency_ms.ttft_p50 ?? "n/a"} | ${m.latency_ms.p50 ?? "n/a"} | ${m.latency_ms.p95 ?? "n/a"} | ${m.latency_ms.tokens_per_sec ?? "n/a"} | **${ms.maestro_score}** | **${ms.executor_score}** | **${ms.auditor_score}** | ${ms.writing_score} | ${errNote} |`
    );
  }

  lines.push("", "## Raw Run Log", "", "| Task | Stage | Model ID | Status | Latency (ms) | TTFT (ms) | Tool Calls | HTTP | Evidence |", "|---|---:|---|---|---:|---:|---|---:|---|");
  for (const r of report.runs) {
    const tc = r.tool_calls ? `${r.tool_calls.succeeded}/${r.tool_calls.attempted}` : "0/0";
    const ev = String(r.verification_evidence || r.error || "").replace(/\|/g, "/").slice(0, 80);
    lines.push(
      `| \`${r.task_id}\` | ${r.stage} | \`${r.model_id}\` | \`${r.status}\` | ${r.latency_ms} | ${r.ttft_ms ?? "n/a"} | ${tc} | ${r.http_status ?? "-"} | ${ev} |`
    );
  }
  lines.push("");
  return lines.join("\n");
}

export function parseArgs(argv) {
  const opts = {
    stage: "all",
    models: DEFAULT_BENCHMARK_CANDIDATES,
    tasksDir: DEFAULT_TASKS_DIR,
    outJson: path.join(__dirname, "model-benchmark-results.json"),
    outMd: path.join(__dirname, "MODEL-BENCHMARK-RESULTS.md"),
    resumeJson: "",
    maxFinalists: 10,
    repeatScreen: 1,
    repeatStage2: 1,
    providerDelayMs: 1500,
    abDcpReport: "",
    abAdaptiveReport: "",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--stage") opts.stage = argv[++i];
    else if (a === "--models") opts.models = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--tasks-dir") opts.tasksDir = path.resolve(argv[++i]);
    else if (a === "--out-json") opts.outJson = path.resolve(argv[++i]);
    else if (a === "--out-md") opts.outMd = path.resolve(argv[++i]);
    else if (a === "--resume") opts.resumeJson = path.resolve(argv[++i]);
    else if (a === "--max-finalists") opts.maxFinalists = Number(argv[++i]) || 10;
    else if (a === "--repeat-screen") opts.repeatScreen = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--repeat-stage2") opts.repeatStage2 = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--provider-delay-ms") opts.providerDelayMs = Math.max(0, Number(argv[++i]) || 0);
    else if (a === "--ab-dcp-report") opts.abDcpReport = argv[i + 1] ? path.resolve(argv[++i]) : "__MISSING__";
    else if (a === "--ab-adaptive-report") opts.abAdaptiveReport = argv[i + 1] ? path.resolve(argv[++i]) : "__MISSING__";
  }
  return opts;
}

async function runProviderSerialized(items, concurrency, fn, delayMs = 0) {
  // Never run two concurrent requests against the same provider!
  const queues = new Map();
  for (const item of items) {
    const prov = splitModelId(item.modelRef).providerId;
    if (!queues.has(prov)) queues.set(prov, []);
    queues.get(prov).push(item);
  }
  const providerList = Array.from(queues.values());
  let idx = 0;
  const results = [];
  async function worker() {
    while (idx < providerList.length) {
      const q = providerList[idx++];
      for (let i = 0; i < q.length; i++) {
        results.push(await fn(q[i]));
        if (delayMs > 0 && i < q.length - 1) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, providerList.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.abDcpReport) {
    if (opts.abDcpReport === "__MISSING__" || !fs.existsSync(opts.abDcpReport)) {
      console.error("[FAIL] --ab-dcp-report requires an existing JSON file path.");
      process.exit(1);
    }
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(opts.abDcpReport, "utf8"));
    } catch (err) {
      console.error(`[FAIL] Invalid JSON in --ab-dcp-report (${opts.abDcpReport}): ${err && err.message ? err.message : String(err)}`);
      process.exit(1);
    }
    const runsArg = Array.isArray(raw) ? raw : Array.isArray(raw.runs) ? raw.runs : null;
    if (!runsArg) {
      console.error("[FAIL] --ab-dcp-report JSON must be an array or object with 'runs' array.");
      process.exit(1);
    }
    console.log(JSON.stringify(evaluateDcpAbExperiment(runsArg), null, 2));
    return;
  }
  if (opts.abAdaptiveReport) {
    if (opts.abAdaptiveReport === "__MISSING__" || !fs.existsSync(opts.abAdaptiveReport)) {
      console.error("[FAIL] --ab-adaptive-report requires an existing JSON file path.");
      process.exit(1);
    }
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(opts.abAdaptiveReport, "utf8"));
    } catch (err) {
      console.error(`[FAIL] Invalid JSON in --ab-adaptive-report (${opts.abAdaptiveReport}): ${err && err.message ? err.message : String(err)}`);
      process.exit(1);
    }
    if (!raw || !Array.isArray(raw.staticRuns) || !Array.isArray(raw.adaptiveRuns)) {
      console.error("[FAIL] --ab-adaptive-report JSON must define 'staticRuns' and 'adaptiveRuns' arrays.");
      process.exit(1);
    }
    console.log(JSON.stringify(evaluateAdaptiveAbComparison(raw.staticRuns, raw.adaptiveRuns), null, 2));
    return;
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(opts.tasksDir, "manifest.json"), "utf8"));
  const cliPath = resolveOpenCodeCliPath();

  let runs = [];
  if (opts.resumeJson && fs.existsSync(opts.resumeJson)) {
    const prev = JSON.parse(fs.readFileSync(opts.resumeJson, "utf8"));
    if (Array.isArray(prev.runs)) runs = prev.runs;
  }

  const runKey = (r) => `${r.stage}:${r.task_id}:${r.model_id}`;
  const doneCounts = new Map();
  for (const r of runs) {
    const k = runKey(r);
    doneCounts.set(k, (doneCounts.get(k) || 0) + 1);
  }

  if (opts.stage === "1" || opts.stage === "all") {
    const stage1Tasks = manifest.stages["1"] || [];
    const queue = [];
    for (const modelRef of opts.models) {
      for (const task of stage1Tasks) {
        const have = doneCounts.get(`1:${task.id}:${splitModelId(modelRef).baseId}`) || 0;
        for (let rep = have; rep < opts.repeatScreen; rep++) {
          queue.push({ modelRef, stageNum: 1, task });
        }
      }
    }
    if (queue.length > 0) {
      const newRuns = await runProviderSerialized(queue, 4, async (item) => {
        const r = await runSingleBenchmarkTask(cliPath, opts.tasksDir, item.modelRef, 1, item.task);
        console.log(`[S1] ${r.model_id} | ${r.task_id} -> ${r.status} (${r.latency_ms}ms)`);
        return r;
      }, opts.providerDelayMs);
      runs.push(...newRuns);
    }
  }

  if (opts.stage === "2" || opts.stage === "all") {
    const preAgg = aggregateBenchmarkResults(runs);
    const passingFinalists = Object.values(preAgg)
      .filter((m) => opts.models.some((x) => splitModelId(x).baseId === m.model_id))
      .filter((m) => m.stage1_passed && m.task_pass_rate >= 0.5)
      .sort((a, b) => (b.task_pass_rate - a.task_pass_rate) || ((a.latency_ms.p95 ?? 999999) - (b.latency_ms.p95 ?? 999999)))
      .slice(0, opts.maxFinalists)
      .map((m) => m.model_id);

    const targetModels = passingFinalists.length > 0 ? passingFinalists : opts.models.slice(0, opts.maxFinalists);
    const stage2Tasks = manifest.stages["2"] || [];
    const s2Done = new Map();
    for (const r of runs) {
      if (r.stage === 2) {
        const k = `${r.task_id}:${r.model_id}`;
        s2Done.set(k, (s2Done.get(k) || 0) + 1);
      }
    }

    const queue2 = [];
    for (const modelRef of targetModels) {
      for (const task of stage2Tasks) {
        const have = s2Done.get(`${task.id}:${splitModelId(modelRef).baseId}`) || 0;
        for (let rep = have; rep < opts.repeatStage2; rep++) {
          queue2.push({ modelRef, stageNum: 2, task });
        }
      }
    }
    if (queue2.length > 0) {
      const newRuns2 = await runProviderSerialized(queue2, 4, async (item) => {
        const r = await runSingleBenchmarkTask(cliPath, opts.tasksDir, item.modelRef, 2, item.task);
        console.log(`[S2] ${r.model_id} | ${r.task_id} -> ${r.status} (${r.latency_ms}ms)`);
        return r;
      }, opts.providerDelayMs);
      runs.push(...newRuns2);
    }
  }

  const report = {
    schema_version: 1,
    generated_at_utc: new Date().toISOString(),
    cli_path: sanitizeCliPath(cliPath),
    models: aggregateBenchmarkResults(runs),
    runs,
  };

  fs.writeFileSync(opts.outJson, JSON.stringify(report, null, 2) + "\n", "utf8");
  fs.writeFileSync(opts.outMd, renderBenchmarkMarkdown(report), "utf8");
  console.log(`[PASS] Wrote ${runs.length} benchmark run(s) -> ${opts.outJson} and ${opts.outMd}`);
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCli) {
  main().catch((err) => {
    console.error(`[FAIL] ${err.stack || err.message}`);
    process.exit(1);
  });
}
