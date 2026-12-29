import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  DEFAULT_PRIVACY_TTL_MS,
  loadPrivacyState,
  savePrivacyState,
} from "../lib/cooldown-fallback.js";
import {
  MIN_COMPRESS_LINES,
  LARGE_OUTPUT_CHARS,
  classifyCommand,
  compressOutput,
} from "../lib/output-compressor.js";
import { summarizeTelemetryRouteMetrics } from "../lib/adaptive-ranking.js";
import {
  DEFAULT_QUOTA_PREEMPT_RATIO,
  resolveQuotaPreemptRatio,
  isProviderNearDailyQuota,
  selectOptimalRoute,
} from "../plugins/factory-auto-router.js";

function makeTempDir(prefix) {
  const base = fs.existsSync("D:\\Projects\\AntigravitySkills\\tmp")
    ? "D:\\Projects\\AntigravitySkills\\tmp"
    : os.tmpdir();
  return fs.mkdtempSync(path.join(base, prefix));
}

test("v2.9 privacy state persists atomically, merges concurrently, prunes expired TTLs, and fails closed on corrupt JSON", () => {
  const tmp = makeTempDir("ocf-v29-priv-");
  try {
    const file = path.join(tmp, "factory-privacy.state.json");
    const nowMs = Date.now();
    const map = new Map([
      ["ses-active", nowMs + DEFAULT_PRIVACY_TTL_MS],
      ["ses-expired", nowMs - 1000],
    ]);
    savePrivacyState(file, map, nowMs);
    assert.ok(fs.existsSync(file));

    const loaded = loadPrivacyState(file, nowMs);
    assert.equal(loaded.has("ses-active"), true);
    assert.equal(loaded.has("ses-expired"), false);

    // Explicit removal deletes ONLY specified session ID
    savePrivacyState(file, new Map([["ses-b", nowMs + DEFAULT_PRIVACY_TTL_MS]]), nowMs);
    assert.equal(loadPrivacyState(file, nowMs).has("ses-active"), true);
    assert.equal(loadPrivacyState(file, nowMs).has("ses-b"), true);

    savePrivacyState(file, new Map(), nowMs, { removedSessionIds: new Set(["ses-active", "ses-b"]) });
    assert.equal(loadPrivacyState(file, nowMs).size, 0);

    // Corrupt file fails closed by throwing PrivacyStateError
    fs.writeFileSync(file, "{BROKEN_JSON");
    assert.throws(() => loadPrivacyState(file, nowMs), /invalid JSON|PRIVACY_STATE_CORRUPT/i);
    assert.equal(loadPrivacyState(file, nowMs, { throwOnCorrupt: false }).size, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.9 adaptive ranking defaults ON and honors explicit opt-out values", () => {
  const metrics = summarizeTelemetryRouteMetrics([
    ...Array.from({ length: 10 }, () => ({
      event: "route_outcome",
      data: { baseId: "provA/good", agent: "executor", ok: true, auditFirstPass: true, latencyMs: 5000 },
    })),
    ...Array.from({ length: 10 }, () => ({
      event: "fallback_dispatched",
      data: { from: "provB/flaky", agent: "executor" },
    })),
  ]);
  const allowlist = {
    presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"] } },
    provider_policies: {
      provA: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
      provB: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
    },
    models: {
      "provA/good": { cost_class: "zero_billing", family: "famA", role_scores: { executor: 82 } },
      "provB/flaky": { cost_class: "zero_billing", family: "famB", role_scores: { executor: 86 } },
    },
  };

  const defaultOn = selectOptimalRoute({ agent: "executor", allowlist, env: {}, adaptiveMetrics: metrics });
  assert.equal(defaultOn.baseId, "provA/good");
  assert.equal(defaultOn.explanation.adaptiveRanking.enabled, true);

  for (const offVal of ["false", "0", "off", "FALSE"]) {
    const optOut = selectOptimalRoute({
      agent: "executor",
      allowlist,
      env: { OPENCODE_ADAPTIVE_RANKING: offVal },
      adaptiveMetrics: metrics,
    });
    assert.equal(optOut.baseId, "provB/flaky");
    assert.equal(optOut.explanation.adaptiveRanking.enabled, false);
  }
});

test("v2.9 tool_call_reliable=false excluded for tool-heavy roles unless no reliable candidate remains", () => {
  const allowlist = {
    presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"] } },
    provider_policies: {
      provA: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
      provB: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false },
    },
    models: {
      "provA/no-tools": { cost_class: "zero_billing", family: "famA", role_scores: { executor: 95, auditor: 95 }, tool_call_reliable: false },
      "provB/tools-ok": { cost_class: "zero_billing", family: "famB", role_scores: { executor: 80, auditor: 80 }, tool_call_reliable: true },
    },
  };
  const pick = selectOptimalRoute({ agent: "executor", allowlist, env: {} });
  assert.equal(pick.baseId, "provB/tools-ok");
  assert.equal(pick.explanation.excludedCounts.unreliableTools, 1);

  const onlyUnreliable = {
    ...allowlist,
    models: {
      "provA/no-tools": allowlist.models["provA/no-tools"],
    },
  };
  const fallbackPick = selectOptimalRoute({ agent: "executor", allowlist: onlyUnreliable, env: {} });
  assert.equal(fallbackPick.baseId, "provA/no-tools");
});

test("v2.9 proactive 90% daily quota pre-emption steers away at >=90% and allows 89%", () => {
  assert.equal(DEFAULT_QUOTA_PREEMPT_RATIO, 0.9);
  assert.equal(resolveQuotaPreemptRatio({}), 0.9);
  assert.equal(resolveQuotaPreemptRatio({ OPENCODE_QUOTA_PREEMPT_PCT: "75" }), 0.75);
  assert.equal(resolveQuotaPreemptRatio({ OPENCODE_QUOTA_PREEMPT_PCT: "invalid" }), 0.9);

  const allowlist = {
    presets: { "strict-free-no-copilot": { allowed_cost_classes: ["zero_billing"] } },
    provider_policies: {
      provA: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, limits: { rpd: 100 } },
      provB: { admission: "admitted", tos_policy: "allowed", hard_stop_verified: true, card_required: false, billing_required: false, limits: { tpd: 200_000 } },
    },
    models: {
      "provA/fast": { cost_class: "zero_billing", family: "famA", role_scores: { executor: 92 } },
      "provB/backup": { cost_class: "zero_billing", family: "famB", role_scores: { executor: 85 } },
    },
  };

  // 89% RPD stays allowed
  const usage89 = { byProvider: { provA: { requests: 89, estimatedTokens: 0 }, provB: { requests: 0, estimatedTokens: 0 } } };
  assert.equal(isProviderNearDailyQuota("provA", allowlist, usage89, 0.9).nearLimit, false);
  assert.equal(selectOptimalRoute({ agent: "executor", allowlist, env: {}, dailyQuotaUsage: usage89 }).baseId, "provA/fast");

  // 90% RPD pre-empts to provB
  const usage90 = { byProvider: { provA: { requests: 90, estimatedTokens: 0 }, provB: { requests: 0, estimatedTokens: 0 } } };
  const chk90 = isProviderNearDailyQuota("provA", allowlist, usage90, 0.9);
  assert.equal(chk90.nearLimit, true);
  assert.equal(chk90.metric, "rpd");
  const route90 = selectOptimalRoute({ agent: "executor", allowlist, env: {}, dailyQuotaUsage: usage90 });
  assert.equal(route90.baseId, "provB/backup");
  assert.equal(route90.explanation.excludedCounts.quotaNearLimit, 1);
  assert.equal(route90.explanation.quotaPreemptedProviders[0].provider, "provA");

  // All providers near limit -> graceful fallback (never throws needlessly)
  const usageBoth = { byProvider: { provA: { requests: 95, estimatedTokens: 0 }, provB: { requests: 0, estimatedTokens: 190_000 } } };
  assert.equal(selectOptimalRoute({ agent: "executor", allowlist, env: {}, dailyQuotaUsage: usageBoth }).baseId, "provA/fast");
});

test("v2.9 output compressor uses 80-line/4000-char threshold and preserves diagnostics", () => {
  assert.equal(MIN_COMPRESS_LINES, 80);
  assert.equal(LARGE_OUTPUT_CHARS, 4000);
  assert.equal(classifyCommand("python -m pytest tests/"), "test");
  assert.equal(classifyCommand("npx vitest run"), "test");
  assert.equal(classifyCommand("npx tsc --noEmit"), "build");

  const noisy = Array.from({ length: 95 }, (_, i) => `    \u2713 passed test item ${i} with ok`).join("\n") + "\nERROR: src/auth.js:42 null pointer";
  const res = compressOutput(noisy, { command: "npx vitest run", exitCode: 1 });
  assert.equal(res.compressed, true);
  assert.ok(res.text.includes("ERROR: src/auth.js:42 null pointer"));
});
