import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT_MARKERS = [
  ".git",
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "opencode.json",
  "index.html",
];

export class WorkspaceContainmentError extends Error {
  constructor(message, { tool = "", targetPath = "", activeRoot = "", reason = "outside_workspace" } = {}) {
    super(message);
    this.name = "WorkspaceContainmentError";
    this.code = "WORKSPACE_CONTAINMENT_BLOCKED";
    this.tool = tool;
    this.targetPath = targetPath;
    this.activeRoot = activeRoot;
    this.reason = reason;
  }
}

export function normalizeFsPath(p) {
  if (!p || typeof p !== "string") return "";
  let resolved = path.resolve(p);
  try {
    if (fs.existsSync(resolved)) {
      resolved = fs.realpathSync(resolved);
    } else {
      const parts = [];
      let cur = resolved;
      while (cur && !fs.existsSync(cur)) {
        const parent = path.dirname(cur);
        if (parent === cur) break;
        parts.unshift(path.basename(cur));
        cur = parent;
      }
      if (cur && fs.existsSync(cur)) {
        resolved = path.join(fs.realpathSync(cur), ...parts);
      }
    }
  } catch {
    // Fallback to path.resolve if realpath fails
  }
  return path.normalize(resolved);
}

function cmpPath(p) {
  const n = normalizeFsPath(p);
  return process.platform === "win32" ? n.toLowerCase() : n;
}

export function isPathInsideRoot(candidatePath, rootDir) {
  if (!candidatePath || !rootDir) return false;
  const cand = cmpPath(candidatePath);
  const root = cmpPath(rootDir);
  if (cand === root) return true;
  const rel = path.relative(root, cand);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function isUserHomeRoot(dirPath) {
  const home = os.homedir();
  return Boolean(home && cmpPath(dirPath) === cmpPath(home));
}

function hasAnyMarker(dirPath) {
  for (const marker of PROJECT_MARKERS) {
    if (fs.existsSync(path.join(dirPath, marker))) return true;
  }
  return false;
}

export function isMultiRepoParentDir(dirPath) {
  if (!dirPath || typeof dirPath !== "string") return false;
  const norm = normalizeFsPath(dirPath);
  if (!fs.existsSync(norm)) return false;
  if (isUserHomeRoot(norm)) return true;
  if (hasAnyMarker(norm)) return false;

  try {
    const entries = fs.readdirSync(norm, { withFileTypes: true });
    let repoChildren = 0;
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith(".")) continue;
      const childPath = path.join(norm, ent.name);
      if (hasAnyMarker(childPath)) {
        repoChildren++;
        if (repoChildren >= 2) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function loadCrossRepoAllowlist(launchDir, env = process.env) {
  const entries = [];
  const pushEntry = (rawPath, readOnly = true) => {
    if (!rawPath || typeof rawPath !== "string" || !rawPath.trim()) return;
    const base = launchDir || process.cwd();
    const resolved = path.isAbsolute(rawPath.trim()) ? rawPath.trim() : path.resolve(base, rawPath.trim());
    entries.push({ path: normalizeFsPath(resolved), readOnly: readOnly !== false });
  };

  if (launchDir) {
    const filePath = path.join(launchDir, ".opencode", "workspace-allowlist.json");
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        const list = Array.isArray(parsed)
          ? parsed
          : parsed && Array.isArray(parsed.allowedPaths)
            ? parsed.allowedPaths
            : [];
        for (const item of list) {
          if (typeof item === "string") {
            pushEntry(item, true);
          } else if (item && typeof item === "object" && typeof item.path === "string") {
            pushEntry(item.path, item.readOnly !== false);
          }
        }
      } catch {}
    }
  }

  const envRaw = env && env.OPENCODE_ALLOWED_CROSS_REPO_PATHS;
  if (typeof envRaw === "string" && envRaw.trim()) {
    for (const seg of envRaw.split(path.delimiter)) {
      pushEntry(seg, true);
    }
  }

  return entries;
}

function parseDeliverableRootFromState(stateFilePath, launchDir) {
  if (!stateFilePath || !fs.existsSync(stateFilePath)) return null;
  try {
    const txt = fs.readFileSync(stateFilePath, "utf8");
    const m = txt.match(
      /^\s*[-*]?\s*(?:\*\*)?(?:Deliverable\s+Root|Project\s+Root|Target\s+Root|Target\s+Directory)(?:\*\*)?\s*:\s*(.+)$/im
    );
    if (!m || !m[1]) return null;
    const cleaned = m[1].trim().replace(/^['"`]|['"`]$/g, "");
    if (!cleaned) return null;
    const base = launchDir || process.cwd();
    return normalizeFsPath(path.isAbsolute(cleaned) ? cleaned : path.resolve(base, cleaned));
  } catch {
    return null;
  }
}

export function inspectWorkStateRoots(launchDir) {
  const results = [];
  if (!launchDir) return results;
  const workRoot = path.join(normalizeFsPath(launchDir), ".opencode", "work");
  if (!fs.existsSync(workRoot)) return results;

  try {
    for (const d of fs.readdirSync(workRoot, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const stPath = path.join(workRoot, d.name, "STATE.md");
      const root = parseDeliverableRootFromState(stPath, launchDir);
      if (root) {
        results.push({ slug: d.name, statePath: stPath, deliverableRoot: root });
      }
    }
  } catch {}
  return results;
}

export function extractSessionContextHint({ toolName = "", input = {}, launchDir = "" } = {}) {
  const hints = { workSlug: null, deliverableRoot: null };
  const obj = input && typeof input === "object" ? input : {};
  const rawPath = obj.path || obj.filePath || obj.file || obj.dir || obj.directory || "";

  if (typeof rawPath === "string" && rawPath) {
    const m = rawPath.match(/\.opencode[\\/]+work[\\/]+([a-zA-Z0-9._-]+)/i);
    if (m && m[1]) {
      hints.workSlug = m[1];
      if (launchDir) {
        const stPath = path.join(normalizeFsPath(launchDir), ".opencode", "work", hints.workSlug, "STATE.md");
        hints.deliverableRoot = parseDeliverableRootFromState(stPath, launchDir);
      }
    }
  }

  if (String(toolName || "").toLowerCase() === "subagent" && typeof obj.prompt === "string") {
    const pm = obj.prompt.match(/\.opencode[\\/]+work[\\/]+([a-zA-Z0-9._-]+)/i);
    if (pm && pm[1]) {
      hints.workSlug = pm[1];
      if (launchDir) {
        const stPath = path.join(normalizeFsPath(launchDir), ".opencode", "work", pm[1], "STATE.md");
        hints.deliverableRoot = parseDeliverableRootFromState(stPath, launchDir);
      }
    }
    const rm = obj.prompt.match(
      /(?:Deliverable\s+Root|Project\s+Root|Target\s+Root|Create\s+everything\s+under)\s*:?\s*['"`]?([A-Za-z]:[\\/][^\s'"`]+|\/[^\s'"`]+|[a-zA-Z0-9._-]+(?:[\\/][a-zA-Z0-9._-]+)*)/i
    );
    if (rm && rm[1] && !hints.deliverableRoot) {
      const cleaned = rm[1].replace(/[\\/]+$/, "");
      const base = launchDir || process.cwd();
      hints.deliverableRoot = normalizeFsPath(path.isAbsolute(cleaned) ? cleaned : path.resolve(base, cleaned));
    }
  }

  return hints;
}

export function resolveActiveProjectRoot({
  launchDir,
  sessionID = null,
  sessionRoot = null,
  workSlug = null,
  explicitRoot = null,
  env = process.env,
} = {}) {
  const resolveRel = (raw) => {
    if (!raw || typeof raw !== "string" || !raw.trim()) return null;
    const cleaned = raw.trim().replace(/^['"`]|['"`]$/g, "");
    if (!cleaned) return null;
    const base = launchDir || process.cwd();
    return normalizeFsPath(path.isAbsolute(cleaned) ? cleaned : path.resolve(base, cleaned));
  };

  if (sessionRoot) return resolveRel(sessionRoot);
  if (explicitRoot) return resolveRel(explicitRoot);
  if (env && env.OPENCODE_ACTIVE_PROJECT_ROOT) return resolveRel(env.OPENCODE_ACTIVE_PROJECT_ROOT);
  if (!launchDir) return null;

  const normLaunch = normalizeFsPath(launchDir);

  if (workSlug) {
    const slugRoot = parseDeliverableRootFromState(
      path.join(normLaunch, ".opencode", "work", String(workSlug), "STATE.md"),
      normLaunch
    );
    if (slugRoot) return slugRoot;
  }

  const scopeFile = path.join(normLaunch, ".opencode", "workspace-scope.json");
  if (fs.existsSync(scopeFile)) {
    try {
      const scope = JSON.parse(fs.readFileSync(scopeFile, "utf8"));
      if (scope && sessionID && scope.sessions && typeof scope.sessions[sessionID] === "string") {
        const sRoot = resolveRel(scope.sessions[sessionID]);
        if (sRoot) return sRoot;
      }
      if (scope && typeof scope.activeProjectRoot === "string" && scope.activeProjectRoot.trim()) {
        return resolveRel(scope.activeProjectRoot);
      }
    } catch {}
  }

  // Only auto-resolve from STATE.md when there is a single unambiguous deliverable root.
  // If multiple active work projects exist under one multi-repo parent, refuse to guess by newest mtime.
  const allWorkRoots = inspectWorkStateRoots(normLaunch);
  const distinctRoots = [];
  const seenCmp = new Set();
  for (const item of allWorkRoots) {
    const key = cmpPath(item.deliverableRoot);
    if (!seenCmp.has(key)) {
      seenCmp.add(key);
      distinctRoots.push(item.deliverableRoot);
    }
  }
  if (distinctRoots.length === 1) {
    return distinctRoots[0];
  }
  if (distinctRoots.length >= 2) {
    return null;
  }

  if (isMultiRepoParentDir(normLaunch)) {
    return null;
  }

  return normLaunch;
}

function extractTargetInput(toolName, input = {}) {
  const tool = String(toolName || "").trim().toLowerCase();
  const obj = input && typeof input === "object" ? input : {};
  const rawPath =
    obj.path ||
    obj.filePath ||
    obj.file ||
    obj.directory ||
    obj.dir ||
    obj.cwd ||
    obj.workdir ||
    obj.targetPath ||
    null;
  const pattern = typeof obj.pattern === "string" ? obj.pattern : "";
  const isSearchTool =
    tool === "grep" ||
    tool === "glob" ||
    tool === "find_by_name" ||
    tool === "grep_search" ||
    tool === "list_dir";
  const isWriteTool = tool === "write" || tool === "edit" || tool === "write_file" || tool === "edit_file";
  return { tool, rawPath, pattern, isSearchTool, isWriteTool };
}

function patternHasParentEscape(pattern) {
  if (!pattern) return false;
  return /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(pattern) || path.isAbsolute(pattern);
}

export function evaluateWorkspaceAccess({
  toolName,
  input = {},
  launchDir,
  activeRoot = null,
  crossRepoAllowlist = [],
  tempDir = path.join(os.tmpdir(), "opencode"),
} = {}) {
  const { tool, rawPath, pattern, isSearchTool, isWriteTool } = extractTargetInput(toolName, input);
  const normLaunch = launchDir ? normalizeFsPath(launchDir) : normalizeFsPath(process.cwd());
  const normWorkRoot = normalizeFsPath(path.join(normLaunch, ".opencode", "work"));
  const normOpenCodeMeta = normalizeFsPath(path.join(normLaunch, ".opencode"));
  const normActive = activeRoot ? normalizeFsPath(activeRoot) : null;
  const effectiveBase = normActive || normLaunch;

  const resolvedTarget = rawPath
    ? normalizeFsPath(path.isAbsolute(rawPath) ? rawPath : path.resolve(effectiveBase, rawPath))
    : effectiveBase;

  if (isPathInsideRoot(resolvedTarget, normWorkRoot) && !patternHasParentEscape(pattern)) {
    return { allowed: true, targetPath: resolvedTarget, scope: "work_artifacts" };
  }

  if (!isWriteTool && !isSearchTool && isPathInsideRoot(resolvedTarget, normOpenCodeMeta)) {
    return { allowed: true, targetPath: resolvedTarget, scope: "opencode_meta" };
  }

  if (tempDir && isPathInsideRoot(resolvedTarget, tempDir) && !patternHasParentEscape(pattern)) {
    return { allowed: true, targetPath: resolvedTarget, scope: "temp_sandbox" };
  }

  if (isSearchTool && patternHasParentEscape(pattern)) {
    const allowedFromPattern =
      path.isAbsolute(pattern) &&
      ((normActive && isPathInsideRoot(pattern, normActive)) || isPathInsideRoot(pattern, normWorkRoot));
    if (!allowedFromPattern) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': search pattern '${pattern}' traverses outside active workspace`,
        {
          tool,
          targetPath: pattern,
          activeRoot: normActive || normLaunch,
          reason: "pattern_traversal",
        }
      );
    }
  }

  if (normActive) {
    if (isPathInsideRoot(resolvedTarget, normActive)) {
      return { allowed: true, targetPath: resolvedTarget, scope: "active_project" };
    }

    for (const allowEntry of crossRepoAllowlist || []) {
      if (allowEntry && allowEntry.path && isPathInsideRoot(resolvedTarget, allowEntry.path)) {
        if (isWriteTool && allowEntry.readOnly !== false) {
          throw new WorkspaceContainmentError(
            `Workspace containment blocked '${tool}': '${resolvedTarget}' is read-only under cross-repo allowlist`,
            {
              tool,
              targetPath: resolvedTarget,
              activeRoot: normActive,
              reason: "cross_repo_readonly",
            }
          );
        }
        return { allowed: true, targetPath: resolvedTarget, scope: "cross_repo_allowlist" };
      }
    }

    throw new WorkspaceContainmentError(
      `Workspace containment blocked '${tool}': target '${resolvedTarget}' is outside active project root '${normActive}'`,
      {
        tool,
        targetPath: resolvedTarget,
        activeRoot: normActive,
        reason: "outside_active_root",
      }
    );
  }

  if (isMultiRepoParentDir(normLaunch)) {
    const workRoots = inspectWorkStateRoots(normLaunch);
    const ambiguousMsg =
      workRoots.length >= 2
        ? `Multiple active projects detected under '${normLaunch}' (${workRoots.map((w) => w.slug).join(", ")}); bind session/workSlug before running '${tool}'.`
        : `Multi-repo parent containment blocked unbounded '${tool}' on '${normLaunch}'. Target a specific project subdirectory or bind active project root.`;

    if (isSearchTool && (!rawPath || cmpPath(resolvedTarget) === cmpPath(normLaunch))) {
      throw new WorkspaceContainmentError(ambiguousMsg, {
        tool,
        targetPath: resolvedTarget,
        activeRoot: normLaunch,
        reason: workRoots.length >= 2 ? "ambiguous_multi_project" : "multi_repo_parent_unbounded_search",
      });
    }

    if (!isPathInsideRoot(resolvedTarget, normLaunch)) {
      for (const allowEntry of crossRepoAllowlist || []) {
        if (allowEntry && allowEntry.path && isPathInsideRoot(resolvedTarget, allowEntry.path)) {
          if (isWriteTool && allowEntry.readOnly !== false) {
            throw new WorkspaceContainmentError(
              `Workspace containment blocked '${tool}': '${resolvedTarget}' is read-only under cross-repo allowlist`,
              {
                tool,
                targetPath: resolvedTarget,
                activeRoot: normLaunch,
                reason: "cross_repo_readonly",
              }
            );
          }
          return { allowed: true, targetPath: resolvedTarget, scope: "cross_repo_allowlist" };
        }
      }
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': target '${resolvedTarget}' escapes multi-repo root '${normLaunch}'`,
        {
          tool,
          targetPath: resolvedTarget,
          activeRoot: normLaunch,
          reason: "outside_parent_root",
        }
      );
    }

    return { allowed: true, targetPath: resolvedTarget, scope: "unlocked_child_subdir" };
  }

  if (isPathInsideRoot(resolvedTarget, normLaunch)) {
    return { allowed: true, targetPath: resolvedTarget, scope: "launch_project" };
  }

  for (const allowEntry of crossRepoAllowlist || []) {
    if (allowEntry && allowEntry.path && isPathInsideRoot(resolvedTarget, allowEntry.path)) {
      if (isWriteTool && allowEntry.readOnly !== false) {
        throw new WorkspaceContainmentError(
          `Workspace containment blocked '${tool}': '${resolvedTarget}' is read-only under cross-repo allowlist`,
          {
            tool,
            targetPath: resolvedTarget,
            activeRoot: normLaunch,
            reason: "cross_repo_readonly",
          }
        );
      }
      return { allowed: true, targetPath: resolvedTarget, scope: "cross_repo_allowlist" };
    }
  }

  throw new WorkspaceContainmentError(
    `Workspace containment blocked '${tool}': target '${resolvedTarget}' is outside workspace '${normLaunch}'`,
    {
      tool,
      targetPath: resolvedTarget,
      activeRoot: normLaunch,
      reason: "outside_launch_root",
    }
  );
}

function getSiblingRepoDirs(launchDir, activeRoot) {
  const dirs = [];
  const normLaunch = launchDir ? normalizeFsPath(launchDir) : null;
  const normActive = activeRoot ? normalizeFsPath(activeRoot) : null;
  const scanBase =
    normLaunch && isMultiRepoParentDir(normLaunch)
      ? normLaunch
      : normActive && isMultiRepoParentDir(path.dirname(normActive))
        ? path.dirname(normActive)
        : null;

  if (!scanBase || !fs.existsSync(scanBase)) return dirs;
  try {
    for (const ent of fs.readdirSync(scanBase, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
      const full = normalizeFsPath(path.join(scanBase, ent.name));
      if (normActive && cmpPath(full) === cmpPath(normActive)) continue;
      if (hasAnyMarker(full)) {
        dirs.push({ name: ent.name, fullPath: full });
      }
    }
  } catch {}
  return dirs;
}

function extractShellPathCandidates(command) {
  const candidates = [];
  const cmd = String(command || "");
  if (!cmd.trim()) return candidates;

  // 1. Capture quoted path/string literals
  for (const m of cmd.matchAll(/["']([^"'\r\n]+)["']/g)) {
    candidates.push(m[1].trim());
  }

  // 2. Capture bare path-like tokens (Windows drives, UNC, POSIX absolute, ../, ./)
  for (const m of cmd.matchAll(/(?:^|[\s=,(;])((?:[A-Za-z]:[\\/][^\s"'`;,|&)>]+)|(?:\.\.[\\/][^\s"'`;,|&)>]*)|(?:\.\.)|(?:\/[a-zA-Z0-9._-][^\s"'`;,|&)>]*))/g)) {
    candidates.push(m[1].trim());
  }

  return candidates;
}

export function evaluateShellWorkspaceAccess({
  command,
  workdir = null,
  launchDir,
  activeRoot = null,
  crossRepoAllowlist = [],
  tempDir = path.join(os.tmpdir(), "opencode"),
} = {}) {
  const normLaunch = launchDir ? normalizeFsPath(launchDir) : normalizeFsPath(process.cwd());
  const normActive = activeRoot ? normalizeFsPath(activeRoot) : null;
  const normWorkRoot = normalizeFsPath(path.join(normLaunch, ".opencode", "work"));
  const effectiveBase = normActive || normLaunch;

  if (workdir) {
    evaluateWorkspaceAccess({
      toolName: "read",
      input: { path: workdir },
      launchDir: normLaunch,
      activeRoot: normActive,
      crossRepoAllowlist,
      tempDir,
    });
  }

  const cmd = String(command || "");
  if (!cmd.trim()) {
    return { allowed: true, scope: "empty_command" };
  }

  const siblings = getSiblingRepoDirs(normLaunch, normActive);
  const candidates = extractShellPathCandidates(cmd);

  for (const rawCand of candidates) {
    if (!rawCand) continue;

    // Skip URLs (http://, https://, file:// handled separately if local) and Windows slash switches like /F /PID /s
    if (/^https?:\/\//i.test(rawCand)) continue;
    if (/^\/[a-zA-Z]{1,6}$/.test(rawCand) && !fs.existsSync(rawCand)) continue;

    // Check explicit sibling repo name in path segment when embedded inside code or shell args
    const lowerCand = rawCand.replace(/\\/g, "/").toLowerCase();
    for (const sib of siblings) {
      const sibLower = sib.name.toLowerCase();
      if (
        lowerCand === sibLower ||
        lowerCand.startsWith(`../${sibLower}`) ||
        lowerCand.startsWith(`${sibLower}/`) ||
        lowerCand.includes(`/${sibLower}/`) ||
        lowerCand.endsWith(`/${sibLower}`)
      ) {
        const resolvedSibTarget = path.isAbsolute(rawCand)
          ? normalizeFsPath(rawCand)
          : rawCand.startsWith("..")
            ? normalizeFsPath(path.resolve(effectiveBase, rawCand))
            : sib.fullPath;
        const allowedByCross = (crossRepoAllowlist || []).some(
          (e) => e && e.path && isPathInsideRoot(resolvedSibTarget, e.path)
        );
        if (!allowedByCross) {
          throw new WorkspaceContainmentError(
            `Shell workspace containment blocked access to sibling repository '${sib.name}' in command`,
            {
              tool: "shell",
              targetPath: resolvedSibTarget,
              activeRoot: effectiveBase,
              reason: "shell_sibling_traversal",
            }
          );
        }
      }
    }

    // Check relative parent escapes (e.g. `../secret.js`, `cd ..`, `open('../other')`)
    if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(rawCand)) {
      const resolvedEsc = normalizeFsPath(path.resolve(effectiveBase, rawCand));
      const allowedTarget =
        (normActive && isPathInsideRoot(resolvedEsc, normActive)) ||
        (!normActive && !isMultiRepoParentDir(normLaunch) && isPathInsideRoot(resolvedEsc, normLaunch)) ||
        isPathInsideRoot(resolvedEsc, normWorkRoot) ||
        (tempDir && isPathInsideRoot(resolvedEsc, tempDir)) ||
        (crossRepoAllowlist || []).some((e) => e && e.path && isPathInsideRoot(resolvedEsc, e.path));

      if (!allowedTarget) {
        throw new WorkspaceContainmentError(
          `Shell workspace containment blocked parent traversal '${rawCand}' -> '${resolvedEsc}' outside active root '${effectiveBase}'`,
          {
            tool: "shell",
            targetPath: resolvedEsc,
            activeRoot: effectiveBase,
            reason: "shell_parent_traversal",
          }
        );
      }
    }

    // Check absolute paths explicitly referencing files outside activeRoot
    if (path.isAbsolute(rawCand)) {
      const normAbs = normalizeFsPath(rawCand);
      const allowedTarget =
        (normActive && isPathInsideRoot(normAbs, normActive)) ||
        (!normActive && !isMultiRepoParentDir(normLaunch) && isPathInsideRoot(normAbs, normLaunch)) ||
        isPathInsideRoot(normAbs, normWorkRoot) ||
        (tempDir && isPathInsideRoot(normAbs, tempDir)) ||
        (crossRepoAllowlist || []).some((e) => e && e.path && isPathInsideRoot(normAbs, e.path));

      if (!allowedTarget) {
        throw new WorkspaceContainmentError(
          `Shell workspace containment blocked absolute path '${normAbs}' outside active root '${effectiveBase}'`,
          {
            tool: "shell",
            targetPath: normAbs,
            activeRoot: effectiveBase,
            reason: "shell_outside_active_root",
          }
        );
      }
    }
  }

  // Also scan bare command tokens for unquoted sibling references (e.g. `find midad-agency -name ...`, `grep -r x ../midad-agency`)
  for (const sib of siblings) {
    const escapedSib = sib.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const bareSibRe = new RegExp(`(?:^|[\\s/"'\\\\=])${escapedSib}(?:$|[\\s/"'\\\\])`, "i");
    if (bareSibRe.test(cmd)) {
      const allowedByCross = (crossRepoAllowlist || []).some(
        (e) => e && e.path && isPathInsideRoot(e.path, sib.fullPath)
      );
      if (!allowedByCross) {
        throw new WorkspaceContainmentError(
          `Shell workspace containment blocked sibling repository reference '${sib.name}' in command`,
          {
            tool: "shell",
            targetPath: sib.fullPath,
            activeRoot: effectiveBase,
            reason: "shell_sibling_reference",
          }
        );
      }
    }
  }

  // If still unlocked inside a multi-repo parent, reject recursive discovery commands on the parent dir
  if (!normActive && isMultiRepoParentDir(normLaunch)) {
    const isRecursiveSearch =
      /\b(?:grep|rg|ag|fd|find)\b/i.test(cmd) ||
      /\bGet-ChildItem\b[^\r\n]*-Recurse\b/i.test(cmd) ||
      /\bdir\s+[^\r\n]*\/s\b/i.test(cmd) ||
      /\bls\s+-[a-zA-Z]*R\b/.test(cmd);

    if (isRecursiveSearch) {
      throw new WorkspaceContainmentError(
        `Shell containment blocked recursive search command inside multi-repo parent '${normLaunch}' without an active project root.`,
        {
          tool: "shell",
          targetPath: normLaunch,
          activeRoot: normLaunch,
          reason: "shell_unbounded_multi_repo_search",
        }
      );
    }
  }

  return { allowed: true, scope: normActive ? "shell_active_project" : "shell_launch_project" };
}
