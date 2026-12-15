import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ExecutorConcurrencyError, isWriteCapableAgent } from "./executor-guard.js";
import { emitTelemetryEvent } from "./telemetry.js";

export const DEFAULT_MAX_READONLY_CONCURRENCY = 2;
export const DEFAULT_ABANDONED_WRITE_TTL_MS = 10 * 60 * 1000;
const activeAbandonedWrites = new Map();

function normalizeScopeKey(scope = "__default__") {
  return typeof scope === "string" && scope.trim() ? scope.trim() : "__default__";
}

function pruneExpiredAbandonedWrites(scope = "__default__", nowMs = Date.now()) {
  const key = normalizeScopeKey(scope);
  const scopeMap = activeAbandonedWrites.get(key);
  if (!scopeMap) return 0;
  let pruned = 0;
  for (const [token, info] of scopeMap.entries()) {
    if (info && Number.isFinite(info.expiresAtMs) && nowMs >= info.expiresAtMs) {
      scopeMap.delete(token);
      pruned += 1;
    }
  }
  if (scopeMap.size === 0) activeAbandonedWrites.delete(key);
  return pruned;
}

export function getActiveAbandonedWriteCount(scope = "__default__", nowMs = Date.now()) {
  const key = normalizeScopeKey(scope);
  pruneExpiredAbandonedWrites(key, nowMs);
  const m = activeAbandonedWrites.get(key);
  return m ? m.size : 0;
}

export function forceReleaseAbandonedWrite(scope = "__default__", nodeId = "") {
  const targetNode = typeof nodeId === "string" ? nodeId.trim() : "";
  if (!targetNode) return 0;
  const key = normalizeScopeKey(scope);
  const m = activeAbandonedWrites.get(key);
  if (!m) return 0;
  let removed = 0;
  for (const [token, info] of [...m.entries()]) {
    if (info && info.nodeId === targetNode) {
      m.delete(token);
      removed += 1;
    }
  }
  if (m.size === 0) activeAbandonedWrites.delete(key);
  return removed;
}

export function forceReleaseAbandonedWrites(scope = null) {
  if (scope === null || scope === undefined) {
    let total = 0;
    for (const m of activeAbandonedWrites.values()) total += m.size;
    activeAbandonedWrites.clear();
    return total;
  }
  const key = normalizeScopeKey(scope);
  const m = activeAbandonedWrites.get(key);
  if (!m) return 0;
  const count = m.size;
  activeAbandonedWrites.delete(key);
  return count;
}

export class TaskGraphError extends Error {
  /** Construct a typed DAG validation or read-only concurrency error. */
  constructor(code, message, details = {}) {
    super(message);
    this.name = "TaskGraphError";
    this.code = code;
    this.details = details;
  }
}

function clampReadOnlyConcurrency(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.min(DEFAULT_MAX_READONLY_CONCURRENCY, Math.floor(n)) : DEFAULT_MAX_READONLY_CONCURRENCY;
}

function normalizeTaskNode(raw, index) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TaskGraphError("INVALID_TASK_GRAPH", `Task entry at index ${index} must be an object.`, { index });
  }
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!id) {
    throw new TaskGraphError("INVALID_TASK_GRAPH", `Task at index ${index} is missing a non-empty string 'id'.`, { index });
  }
  if (raw.deps !== undefined && (!Array.isArray(raw.deps) || raw.deps.some((d) => typeof d !== "string" || !d.trim()))) {
    throw new TaskGraphError("INVALID_DEPENDENCIES", `Task '${id}' must define 'deps' as an array of non-empty strings.`, { id });
  }

  const agent = typeof raw.agent === "string" ? raw.agent.trim() : "";
  // Fail-closed: never allow any non-read-only agent to masquerade as readOnly in parallel batches.
  if (raw.readOnly === true && agent && isWriteCapableAgent(agent)) {
    throw new TaskGraphError(
      "READONLY_AGENT_MISMATCH",
      `Task '${id}' declares readOnly=true but targets write-capable agent '${agent}'.`,
      { id, agent }
    );
  }

  return {
    id,
    deps: raw.deps ? raw.deps.map((d) => d.trim()) : [],
    readOnly: raw.readOnly === true,
    agent,
    label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : id,
  };
}

/**
 * Validate a task DAG for structural integrity, fail-closed readOnly contracts, and cycle freedom.
 * @throws {TaskGraphError} on malformed entries, duplicate IDs, unknown dependencies, or cycles.
 */
export function validateTaskGraph(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw new TaskGraphError("INVALID_TASK_GRAPH", "Task graph must be a non-empty array.");
  }

  const normalized = tasks.map((t, i) => normalizeTaskNode(t, i));
  const byId = new Map();
  for (const node of normalized) {
    if (byId.has(node.id)) {
      throw new TaskGraphError("DUPLICATE_TASK_ID", `Duplicate task ID '${node.id}' in task graph.`, { id: node.id });
    }
    byId.set(node.id, node);
  }

  const dependents = new Map(normalized.map((n) => [n.id, []]));
  const inDegree = new Map();
  for (const node of normalized) {
    const uniqueDeps = [];
    const seenDeps = new Set();
    for (const depId of node.deps) {
      if (depId === node.id) {
        throw new TaskGraphError("CYCLE_DETECTED", `Task '${node.id}' cannot depend on itself.`, { id: node.id });
      }
      if (!byId.has(depId)) {
        throw new TaskGraphError("UNKNOWN_DEPENDENCY", `Task '${node.id}' depends on unknown task '${depId}'.`, {
          id: node.id,
          dependency: depId,
        });
      }
      if (!seenDeps.has(depId)) {
        seenDeps.add(depId);
        uniqueDeps.push(depId);
        dependents.get(depId).push(node.id);
      }
    }
    node.deps = uniqueDeps;
    inDegree.set(node.id, uniqueDeps.length);
  }

  const queue = [];
  for (const node of normalized) {
    if (inDegree.get(node.id) === 0) queue.push(node.id);
  }

  const order = [];
  while (queue.length > 0) {
    const cur = queue.shift();
    order.push(cur);
    for (const childId of dependents.get(cur)) {
      const next = inDegree.get(childId) - 1;
      inDegree.set(childId, next);
      if (next === 0) queue.push(childId);
    }
  }

  if (order.length !== normalized.length) {
    const cyclic = normalized.filter((n) => (inDegree.get(n.id) || 0) > 0).map((n) => n.id);
    throw new TaskGraphError("CYCLE_DETECTED", `Cycle detected involving tasks: ${cyclic.join(", ")}.`, { cyclic });
  }

  return { tasks: normalized, byId, order, dependents };
}

/**
 * Verify a candidate execution batch preserves Single-Writer exclusivity and read-only cap.
 * Throws ExecutorConcurrencyError on overlapping writes or read+write mixes.
 */
export function assertParallelBatchSafe(
  batchTasks,
  { maxReadOnlyConcurrency = DEFAULT_MAX_READONLY_CONCURRENCY } = {}
) {
  if (!Array.isArray(batchTasks) || batchTasks.length === 0) {
    throw new TaskGraphError("INVALID_TASK_GRAPH", "Batch must be a non-empty array.");
  }

  const normalized = batchTasks.map((t, i) => normalizeTaskNode(t, i));
  const cap = clampReadOnlyConcurrency(maxReadOnlyConcurrency);
  const writeNodes = normalized.filter((n) => !n.readOnly);

  if (normalized.length > 1 && writeNodes.length >= 1) {
    const active = writeNodes[0];
    throw new ExecutorConcurrencyError(
      `Parallel batch blocked: write-capable task '${active.id}' cannot execute alongside other tasks.`,
      {
        activeSessionID: active.id,
        activeDescription: active.label,
        batchIds: normalized.map((n) => n.id),
      }
    );
  }

  if (writeNodes.length === 0 && normalized.length > cap) {
    throw new TaskGraphError(
      "READONLY_CONCURRENCY_LIMIT",
      `Read-only parallel batch size ${normalized.length} exceeds limit ${cap}.`,
      { count: normalized.length, limit: cap }
    );
  }

  return {
    safe: true,
    mode: writeNodes.length > 0 ? "single_writer" : "read_only_parallel",
    count: normalized.length,
  };
}

/** Partition a validated DAG into deterministic waves honoring read-only parallel caps and Single-Writer writes. */
export function planExecutionWaves(
  tasks,
  { maxReadOnlyConcurrency = DEFAULT_MAX_READONLY_CONCURRENCY } = {}
) {
  const graph = validateTaskGraph(tasks);
  const cap = clampReadOnlyConcurrency(maxReadOnlyConcurrency);
  const remaining = new Set(graph.tasks.map((n) => n.id));
  const completed = new Set();
  const waves = [];

  while (remaining.size > 0) {
    const ready = graph.tasks.filter(
      (n) => remaining.has(n.id) && n.deps.every((depId) => completed.has(depId))
    );
    const readyReads = ready.filter((n) => n.readOnly);
    const readyWrites = ready.filter((n) => !n.readOnly);

    const batch = readyReads.length > 0 ? readyReads.slice(0, cap) : [readyWrites[0]];
    assertParallelBatchSafe(batch, { maxReadOnlyConcurrency: cap });

    const mode = batch[0].readOnly ? (batch.length > 1 ? "read_only_parallel" : "read_only_single") : "single_writer";
    waves.push({
      wave: waves.length + 1,
      mode,
      tasks: batch.map((n) => n.id),
    });

    for (const node of batch) {
      remaining.delete(node.id);
      completed.add(node.id);
    }
  }

  return {
    waves,
    totalTasks: graph.tasks.length,
    maxReadOnlyConcurrency: cap,
  };
}

/**
 * Execute a task DAG with bounded read-only concurrency, strict Single-Writer isolation,
 * upstream dependency failure cancellation, optional fail-fast, and telemetry events.
 */
export async function executeTaskGraph(tasks, runTaskFn, options = {}) {
  if (typeof runTaskFn !== "function") {
    throw new TaskGraphError("INVALID_RUNNER", "executeTaskGraph requires a task runner function.");
  }

  const graph = validateTaskGraph(tasks);
  const {
    maxReadOnlyConcurrency = DEFAULT_MAX_READONLY_CONCURRENCY,
    configRoot = null,
    workflowId = null,
    projectSlug = null,
    deliverableRoot = null,
    sessionID = null,
    signal = null,
    failFast = false,
    abortGraceMs = 200,
    abandonedWriteTtlMs = DEFAULT_ABANDONED_WRITE_TTL_MS,
    workspaceKey = null,
  } = options || {};
  const scope =
    typeof workspaceKey === "string" && workspaceKey.trim()
      ? workspaceKey.trim()
      : deliverableRoot
        ? path.resolve(deliverableRoot)
        : projectSlug
          ? String(projectSlug)
          : configRoot
            ? path.resolve(configRoot)
            : "__default__";
  const effAbandonedTtlMs =
    Number.isFinite(Number(abandonedWriteTtlMs)) && Number(abandonedWriteTtlMs) > 0
      ? Math.round(Number(abandonedWriteTtlMs))
      : DEFAULT_ABANDONED_WRITE_TTL_MS;
  const cap = clampReadOnlyConcurrency(maxReadOnlyConcurrency);
  const graceMs = Number.isFinite(Number(abortGraceMs)) && Number(abortGraceMs) >= 0 ? Math.round(Number(abortGraceMs)) : 200;

  const state = new Map(graph.tasks.map((n) => [n.id, "pending"]));
  const results = {};
  const inFlight = new Map();
  const controllers = new Map();
  const failFastTrigger = new Map();
  const abandonedTokens = new Map();
  const abandonedRunningIds = [];
  const abandonedWriteIds = [];
  let activeReadOnly = 0;
  let activeWrites = 0;
  let maxObservedConcurrency = 0;
  let maxObservedWriteConcurrency = 0;
  let externalAborted = Boolean(signal && signal.aborted);
  let failFastTriggered = false;
  let abortDeadlineMs = 0;
  let wakeAbortWaiter = null;

  const emit = (eventName, extra = {}) => {
    if (!configRoot) return;
    emitTelemetryEvent(configRoot, {
      event: eventName,
      workflowId,
      projectSlug,
      sessionID,
      ...extra,
    });
  };

  const cancelNode = (nodeId, reason, failedDependency = null) => {
    if (state.get(nodeId) !== "pending") return;
    state.set(nodeId, "cancelled");
    results[nodeId] = {
      status: "cancelled",
      reason,
      ...(failedDependency ? { failedDependency } : {}),
    };
    emit("task_node_cancelled", { nodeId, reason, ...(failedDependency ? { failedDependency } : {}) });
  };

  const cancelTransitiveDependents = (rootFailedId) => {
    const queue = [...(graph.dependents.get(rootFailedId) || [])];
    const visited = new Set();
    while (queue.length > 0) {
      const cid = queue.shift();
      if (visited.has(cid)) continue;
      visited.add(cid);
      cancelNode(cid, "upstream_dependency_failed", rootFailedId);
      for (const nextId of graph.dependents.get(cid) || []) {
        queue.push(nextId);
      }
    }
  };

  const onExternalAbort = () => {
    externalAborted = true;
    if (!abortDeadlineMs) abortDeadlineMs = Date.now() + graceMs;
    for (const ctrl of controllers.values()) {
      try {
        ctrl.abort();
      } catch {}
    }
    for (const node of graph.tasks) {
      cancelNode(node.id, "external_abort");
    }
    if (wakeAbortWaiter) {
      const wake = wakeAbortWaiter;
      wakeAbortWaiter = null;
      wake("external_abort");
    }
  };

  if (signal && typeof signal.addEventListener === "function") {
    signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  emit("task_graph_started", { totalTasks: graph.tasks.length, maxReadOnlyConcurrency: cap, failFast: Boolean(failFast) });

  try {
    if (externalAborted) {
      for (const node of graph.tasks) {
        cancelNode(node.id, "external_abort");
      }
    }

    const launchNode = (node) => {
      state.set(node.id, "running");
      if (node.readOnly) activeReadOnly += 1;
      else activeWrites += 1;
      maxObservedConcurrency = Math.max(maxObservedConcurrency, activeReadOnly + activeWrites);
      maxObservedWriteConcurrency = Math.max(maxObservedWriteConcurrency, activeWrites);

      const ctrl = new AbortController();
      controllers.set(node.id, ctrl);

      const p = Promise.resolve()
        .then(() => runTaskFn({ ...node }, { signal: ctrl.signal }))
        .then((output) => {
          if (state.get(node.id) !== "running") return;
          const ffParent = failFastTrigger.get(node.id);
          if ((externalAborted || ffParent) && ctrl.signal.aborted) {
            const reason = externalAborted ? "external_abort" : "fail_fast_aborted";
            state.set(node.id, "cancelled");
            results[node.id] = { status: "cancelled", reason, ...(ffParent ? { failedDependency: ffParent } : {}) };
            emit("task_node_cancelled", { nodeId: node.id, reason, ...(ffParent ? { failedDependency: ffParent } : {}) });
            return;
          }
          state.set(node.id, "completed");
          results[node.id] = { status: "completed", output };
          emit("task_node_completed", { nodeId: node.id, readOnly: node.readOnly });
        })
        .catch((err) => {
          if (state.get(node.id) !== "running") return;
          const ffParent = failFastTrigger.get(node.id);
          if ((externalAborted || ffParent) && ctrl.signal.aborted) {
            const reason = externalAborted ? "external_abort" : "fail_fast_aborted";
            state.set(node.id, "cancelled");
            results[node.id] = { status: "cancelled", reason, ...(ffParent ? { failedDependency: ffParent } : {}) };
            emit("task_node_cancelled", { nodeId: node.id, reason, ...(ffParent ? { failedDependency: ffParent } : {}) });
            return;
          }
          const message = err && err.message ? err.message : String(err);
          state.set(node.id, "failed");
          results[node.id] = { status: "failed", error: message };
          emit("task_node_failed", { nodeId: node.id, readOnly: node.readOnly, error: message });
          cancelTransitiveDependents(node.id);
          if (failFast) {
            failFastTriggered = true;
            if (!abortDeadlineMs) abortDeadlineMs = Date.now() + graceMs;
            for (const [otherId, otherCtrl] of controllers.entries()) {
              if (otherId !== node.id) {
                failFastTrigger.set(otherId, node.id);
                try {
                  otherCtrl.abort();
                } catch {}
              }
            }
            for (const candidate of graph.tasks) {
              cancelNode(candidate.id, "fail_fast_aborted", node.id);
            }
          }
        })
        .finally(() => {
          controllers.delete(node.id);
          const abToken = abandonedTokens.get(node.id);
          if (abToken) {
            abandonedTokens.delete(node.id);
            const scopeMap = activeAbandonedWrites.get(scope);
            if (scopeMap) {
              scopeMap.delete(abToken);
              if (scopeMap.size === 0) activeAbandonedWrites.delete(scope);
            }
          }
          if (inFlight.delete(node.id)) {
            if (node.readOnly) activeReadOnly = Math.max(0, activeReadOnly - 1);
            else activeWrites = Math.max(0, activeWrites - 1);
          }
        });

      inFlight.set(node.id, p);
    };

    while (true) {
      if (!externalAborted && !failFastTriggered && activeWrites === 0) {
        const ready = graph.tasks.filter(
          (n) => state.get(n.id) === "pending" && n.deps.every((depId) => state.get(depId) === "completed")
        );
        const readyReads = ready.filter((n) => n.readOnly);
        while (activeReadOnly < cap && readyReads.length > 0) {
          launchNode(readyReads.shift());
        }
        if (activeReadOnly === 0) {
          const nextWrite = ready.find((n) => !n.readOnly);
          if (nextWrite) {
            pruneExpiredAbandonedWrites(scope);
            const abandonedMap = activeAbandonedWrites.get(scope);
            if (abandonedMap && abandonedMap.size > 0) {
              const firstAbandoned = abandonedMap.values().next().value;
              emit("task_graph_write_blocked", {
                nodeId: nextWrite.id,
                blockedByNodeId: firstAbandoned.nodeId,
                scope,
                remediation: "Wait for the unsettled write to finish, let abandonedWriteTtlMs expire, or call forceReleaseAbandonedWrites(scope).",
              });
              throw new ExecutorConcurrencyError(
                `Blocked write task '${nextWrite.id}': abandoned write task '${firstAbandoned.nodeId}' is still running after abort grace timeout.`,
                {
                  activeSessionID: firstAbandoned.nodeId,
                  activeDescription: "abandoned_write_running",
                  startedAt: firstAbandoned.startedAtMs,
                  agent: nextWrite.agent || "executor",
                }
              );
            }
            launchNode(nextWrite);
          }
        }
      }

      if (inFlight.size === 0) break;
      if (abortDeadlineMs > 0) {
        const remainingMs = Math.max(0, abortDeadlineMs - Date.now());
        let graceTimer = null;
        const outcome =
          remainingMs === 0
            ? "grace_expired"
            : await Promise.race([
                Promise.race(inFlight.values()).then(() => "settled"),
                new Promise((resolve) => {
                  graceTimer = setTimeout(() => resolve("grace_expired"), remainingMs);
                }),
              ]);
        if (graceTimer) clearTimeout(graceTimer);
        if (outcome === "grace_expired" && inFlight.size > 0) {
          let abandonedReadCount = 0;
          for (const nodeId of [...inFlight.keys()]) {
            const ffParent = failFastTrigger.get(nodeId);
            const reason = externalAborted ? "external_abort" : "fail_fast_aborted";
            const node = graph.byId.get(nodeId);
            const isWrite = Boolean(node && !node.readOnly);
            abandonedRunningIds.push(nodeId);
            if (!isWrite) abandonedReadCount += 1;
            if (isWrite) {
              abandonedWriteIds.push(nodeId);
              let scopeMap = activeAbandonedWrites.get(scope);
              if (!scopeMap) {
                scopeMap = new Map();
                activeAbandonedWrites.set(scope, scopeMap);
              }
              const token = Symbol(nodeId);
              const nowAbMs = Date.now();
              abandonedTokens.set(nodeId, token);
              scopeMap.set(token, {
                nodeId,
                startedAtMs: nowAbMs,
                expiresAtMs: nowAbMs + effAbandonedTtlMs,
              });
            }
            state.set(nodeId, "cancelled");
            results[nodeId] = {
              status: "cancelled",
              reason,
              abortedUnsettled: true,
              stillRunning: true,
              writeCapable: isWrite,
              ...(ffParent ? { failedDependency: ffParent } : {}),
            };
            emit("task_node_cancelled", {
              nodeId,
              reason,
              abortedUnsettled: true,
              stillRunning: true,
              writeCapable: isWrite,
              ...(ffParent ? { failedDependency: ffParent } : {}),
            });
          }
          inFlight.clear();
          controllers.clear();
          if (abandonedReadCount === 0) {
            activeReadOnly = 0;
          }
          if (abandonedWriteIds.length === 0) {
            activeWrites = 0;
          }
          break;
        }
      } else {
        await Promise.race([
          ...inFlight.values(),
          new Promise((resolve) => {
            wakeAbortWaiter = resolve;
          }),
        ]);
        wakeAbortWaiter = null;
      }
    }
  } finally {
    if (signal && typeof signal.removeEventListener === "function") {
      signal.removeEventListener("abort", onExternalAbort);
    }
  }

  let completed = 0;
  let failed = 0;
  let cancelled = 0;
  for (const st of state.values()) {
    if (st === "completed") completed += 1;
    else if (st === "failed") failed += 1;
    else if (st === "cancelled") cancelled += 1;
  }

  const status = failed > 0 ? "failed" : cancelled > 0 ? "cancelled" : "completed";
  const ok = status === "completed";
  const summary = {
    total: graph.tasks.length,
    completed,
    failed,
    cancelled,
    abandonedRunningTasks: abandonedRunningIds.length,
    abandonedWriteTasks: abandonedWriteIds.length,
    abandonedTaskIds: [...abandonedRunningIds],
    hasAbandonedRunningTasks: abandonedRunningIds.length > 0,
    hasAbandonedWriteTasks: abandonedWriteIds.length > 0,
    maxObservedConcurrency,
    maxObservedWriteConcurrency,
  };

  emit("task_graph_finished", { status, ok, ...summary });
  return { ok, status, results, summary };
}

function runCli() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const usage = "Usage: node lib/task-graph.js <validate|plan> --file <tasks.json> [--max-readonly <1|2>] [--json]";
  if (cmd !== "validate" && cmd !== "plan") {
    console.error(usage);
    process.exit(1);
  }

  let filePath = "";
  let maxReadOnly = DEFAULT_MAX_READONLY_CONCURRENCY;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--file" && args[i + 1]) filePath = args[++i];
    else if (args[i] === "--max-readonly" && args[i + 1]) maxReadOnly = Number(args[++i]);
  }
  if (!filePath || !fs.existsSync(filePath)) {
    console.error(usage);
    process.exit(1);
  }

  try {
    const rawTasks = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const out = cmd === "plan"
      ? planExecutionWaves(rawTasks, { maxReadOnlyConcurrency: maxReadOnly })
      : { valid: true, order: validateTaskGraph(rawTasks).order, totalTasks: rawTasks.length };
    if (args.includes("--json")) {
      console.log(JSON.stringify(out, null, 2));
    } else if (cmd === "plan") {
      console.log(`Waves: ${out.waves.length} | Tasks: ${out.totalTasks} | MaxReadOnly: ${out.maxReadOnlyConcurrency}`);
    } else {
      console.log(`Valid DAG: ${out.totalTasks} tasks (${out.order.join(" -> ")})`);
    }
  } catch (err) {
    console.error(err && err.message ? err.message : String(err));
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
