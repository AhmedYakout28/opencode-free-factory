// Zero-dependency Safe File Snapshot Rollback (v2.6).
// Avoids `git worktree` and `git clean -fd` so Windows `node_modules/` directories,
// `.opencode/work/` artifacts, user pre-existing untracked files, and NTFS junctions/symlinks
// are NEVER deleted or traversed during phase rollback.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PROTECTED_TOP_DIRS = new Set([".git", "node_modules"]);
const PROTECTED_PREFIXES = [".git/", "node_modules/", ".opencode/work/"];

function normalizeRel(relPath) {
  return String(relPath || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

function isProtectedPath(relNorm) {
  const low = relNorm.toLowerCase();
  if (PROTECTED_TOP_DIRS.has(low)) return true;
  if (low === ".opencode/work") return true;
  return PROTECTED_PREFIXES.some((p) => low.startsWith(p));
}

function assertInsideRepo(repoDir, absTarget) {
  const base = path.resolve(repoDir);
  const resolved = path.resolve(absTarget);
  const basePrefix = base.endsWith(path.sep) ? base : `${base}${path.sep}`;
  const inside =
    process.platform === "win32"
      ? resolved.toLowerCase().startsWith(basePrefix.toLowerCase())
      : resolved.startsWith(basePrefix);
  if (!inside) {
    throw new Error(`Refusing to touch path outside repository root: ${absTarget}`);
  }
  return resolved;
}

/** Return true if any existing segment between repoDir and relNorm is a symlink/NTFS junction. */
function hasSymlinkOrJunction(repoDir, relNorm) {
  const parts = relNorm.split("/").filter(Boolean);
  let cur = path.resolve(repoDir);
  for (const part of parts) {
    cur = path.join(cur, part);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      return false;
    }
    if (st.isSymbolicLink()) return true;
  }
  return false;
}

function gitZ(repoDir, gitArgs) {
  try {
    const out = execFileSync("git", gitArgs, {
      cwd: repoDir,
      encoding: "utf8",
      timeout: 15000,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return String(out || "").split("\0").filter(Boolean);
  } catch (err) {
    throw new Error(`git ${gitArgs.join(" ")} failed: ${err && err.message ? err.message : String(err)}`);
  }
}

function getHeadSha(repoDir) {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoDir,
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function hashBuffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function safePhaseSlug(phaseId) {
  const cleaned = String(phaseId || "phase").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "phase";
}

function removeEmptyParentDirs(repoDir, absFile) {
  const root = path.resolve(repoDir);
  let cur = path.dirname(path.resolve(absFile));
  while (
    process.platform === "win32"
      ? cur.toLowerCase() !== root.toLowerCase() && cur.toLowerCase().startsWith(root.toLowerCase() + path.sep)
      : cur !== root && cur.startsWith(root + path.sep)
  ) {
    const relNorm = normalizeRel(path.relative(root, cur));
    if (isProtectedPath(relNorm) || hasSymlinkOrJunction(root, relNorm)) break;
    try {
      const entries = fs.readdirSync(cur);
      if (entries.length > 0) break;
      fs.rmdirSync(cur);
      cur = path.dirname(cur);
    } catch {
      break;
    }
  }
}

/**
 * Create a lightweight phase snapshot storing dirty tracked file blobs
 * and the baseline list of pre-existing untracked files.
 */
export function createPhaseSnapshot({ repoDir, workDir, phaseId = "phase-1" } = {}) {
  if (!repoDir || !workDir) {
    throw new Error("repoDir and workDir are required for createPhaseSnapshot");
  }
  const absRepo = path.resolve(repoDir);
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const snapId = `${ts}-${safePhaseSlug(phaseId)}`;
  const snapshotDir = path.join(path.resolve(workDir), "snapshots", snapId);
  const blobsDir = path.join(snapshotDir, "blobs");
  fs.mkdirSync(blobsDir, { recursive: true });

  const trackedFiles = gitZ(absRepo, ["ls-files", "-z"]).map(normalizeRel);
  const baselineUntracked = gitZ(absRepo, ["ls-files", "--others", "--exclude-standard", "-z"])
    .map(normalizeRel)
    .filter((rel) => !isProtectedPath(rel) && !hasSymlinkOrJunction(absRepo, rel));

  // Capture exact bytes of any tracked file already dirty/staged/deleted BEFORE the phase begins.
  const statusEntries = gitZ(absRepo, ["status", "--porcelain=v1", "-z"]);
  const dirtyTrackedBlobs = {};
  for (let i = 0; i < statusEntries.length; i++) {
    const entry = statusEntries[i];
    const xy = entry.slice(0, 2);
    const relRaw = entry.slice(3);
    if (!relRaw || xy === "??") continue;
    if (xy.startsWith("R") || xy.startsWith("C")) {
      i++; // skip old path token in -z rename/copy record
    }
    const rel = normalizeRel(relRaw);
    if (isProtectedPath(rel) || hasSymlinkOrJunction(absRepo, rel)) continue;
    const absPath = assertInsideRepo(absRepo, path.join(absRepo, rel));
    if (fs.existsSync(absPath) && fs.lstatSync(absPath).isFile()) {
      const buf = fs.readFileSync(absPath);
      const blobName = `${hashBuffer(Buffer.from(rel, "utf8")).slice(0, 16)}.blob`;
      fs.writeFileSync(path.join(blobsDir, blobName), buf);
      dirtyTrackedBlobs[rel] = { existed: true, blob: blobName, sha256: hashBuffer(buf), bytes: buf.length };
    } else {
      dirtyTrackedBlobs[rel] = { existed: false, blob: null, sha256: null, bytes: 0 };
    }
  }

  const manifest = {
    schemaVersion: 1,
    snapshotId: snapId,
    phaseId: String(phaseId),
    createdAt: new Date().toISOString(),
    repoDir: absRepo,
    gitHeadSha: getHeadSha(absRepo),
    trackedFiles,
    dirtyTrackedBlobs,
    baselineUntracked,
  };

  fs.writeFileSync(path.join(snapshotDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  return { snapshotId: snapId, snapshotDir, manifest };
}

/**
 * Roll back a workspace to a previously saved phase snapshot.
 * Preserves node_modules/, .git/, .opencode/work/, baseline untracked files, and NTFS junctions/symlinks.
 */
export function rollbackPhaseSnapshot({ repoDir, snapshotDir } = {}) {
  if (!repoDir || !snapshotDir) {
    throw new Error("repoDir and snapshotDir are required for rollbackPhaseSnapshot");
  }
  const absRepo = path.resolve(repoDir);
  const absSnap = path.resolve(snapshotDir);
  const manifestPath = path.join(absSnap, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Snapshot manifest not found: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest || Number(manifest.schemaVersion) !== 1 || !Array.isArray(manifest.trackedFiles)) {
    throw new Error(`Invalid snapshot manifest: ${manifestPath}`);
  }

  const dirtyBlobs = manifest.dirtyTrackedBlobs || {};
  const baselineSet = new Set((manifest.baselineUntracked || []).map(normalizeRel));

  const restoredTracked = [];
  const restoredFromBlob = [];
  const removedNewUntracked = [];
  const preservedBaselineUntracked = [];
  const skippedProtected = [];

  // 1. Restore tracked files that were clean at snapshot time (modified or deleted during phase).
  const currentDirty = new Set();
  const statusEntries = gitZ(absRepo, ["status", "--porcelain=v1", "-z"]);
  for (let i = 0; i < statusEntries.length; i++) {
    const entry = statusEntries[i];
    const xy = entry.slice(0, 2);
    const relRaw = entry.slice(3);
    if (!relRaw || xy === "??") continue;
    if (xy.startsWith("R") || xy.startsWith("C")) i++;
    currentDirty.add(normalizeRel(relRaw));
  }

  for (const rel of currentDirty) {
    if (Object.prototype.hasOwnProperty.call(dirtyBlobs, rel)) continue;
    if (isProtectedPath(rel) || hasSymlinkOrJunction(absRepo, rel)) {
      skippedProtected.push(rel);
      continue;
    }
    if (!manifest.trackedFiles.includes(rel)) continue;
    assertInsideRepo(absRepo, path.join(absRepo, rel));
    execFileSync("git", ["checkout", "--", rel], {
      cwd: absRepo,
      timeout: 10000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    restoredTracked.push(rel);
  }

  // 2. Restore tracked files that were already dirty/deleted BEFORE the phase from exact blob backups.
  for (const [rel, meta] of Object.entries(dirtyBlobs)) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(absRepo, rel)) {
      skippedProtected.push(rel);
      continue;
    }
    const absTarget = assertInsideRepo(absRepo, path.join(absRepo, rel));
    if (meta && meta.existed && meta.blob) {
      const blobPath = path.join(absSnap, "blobs", meta.blob);
      if (!fs.existsSync(blobPath)) {
        throw new Error(`Missing snapshot blob for '${rel}': ${blobPath}`);
      }
      fs.mkdirSync(path.dirname(absTarget), { recursive: true });
      fs.writeFileSync(absTarget, fs.readFileSync(blobPath));
      restoredFromBlob.push(rel);
    } else if (fs.existsSync(absTarget)) {
      fs.unlinkSync(absTarget);
      restoredFromBlob.push(rel);
    }
  }

  // 3. Remove ONLY newly-created untracked files (never baseline, never protected, never symlinks/junctions).
  const currentUntracked = gitZ(absRepo, ["ls-files", "--others", "--exclude-standard", "-z"]).map(normalizeRel);
  for (const rel of currentUntracked) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(absRepo, rel)) {
      skippedProtected.push(rel);
      continue;
    }
    if (baselineSet.has(rel)) {
      preservedBaselineUntracked.push(rel);
      continue;
    }
    const absTarget = assertInsideRepo(absRepo, path.join(absRepo, rel));
    try {
      const st = fs.lstatSync(absTarget);
      if (st.isSymbolicLink() || st.isDirectory()) {
        skippedProtected.push(rel);
        continue;
      }
      fs.unlinkSync(absTarget);
      removeEmptyParentDirs(absRepo, absTarget);
      removedNewUntracked.push(rel);
    } catch {
      skippedProtected.push(rel);
    }
  }

  return {
    ok: true,
    snapshotId: manifest.snapshotId,
    restoredTracked,
    restoredFromBlob,
    removedNewUntracked,
    preservedBaselineUntracked,
    skippedProtected,
  };
}

/** List saved snapshots under workDir/snapshots sorted newest-first. */
export function listPhaseSnapshots({ workDir } = {}) {
  if (!workDir) return [];
  const snapsRoot = path.join(path.resolve(workDir), "snapshots");
  if (!fs.existsSync(snapsRoot)) return [];
  const dirs = fs.readdirSync(snapsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();
  const out = [];
  for (const name of dirs) {
    const manifestPath = path.join(snapsRoot, name, "manifest.json");
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      out.push({
        snapshotId: m.snapshotId || name,
        phaseId: m.phaseId || "",
        createdAt: m.createdAt || null,
        gitHeadSha: m.gitHeadSha || null,
        snapshotDir: path.join(snapsRoot, name),
      });
    } catch {}
  }
  return out;
}

function runCli() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  let repoDir = process.cwd();
  let workDir = null;
  let phaseId = "phase-1";
  let snapshotDir = null;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--repo-dir" && args[i + 1]) repoDir = args[++i];
    else if (args[i] === "--work-dir" && args[i + 1]) workDir = args[++i];
    else if (args[i] === "--phase" && args[i + 1]) phaseId = args[++i];
    else if (args[i] === "--snapshot-dir" && args[i + 1]) snapshotDir = args[++i];
  }
  if (cmd === "create") {
    const res = createPhaseSnapshot({ repoDir, workDir, phaseId });
    console.log(JSON.stringify({ snapshotId: res.snapshotId, snapshotDir: res.snapshotDir }));
  } else if (cmd === "rollback") {
    const res = rollbackPhaseSnapshot({ repoDir, snapshotDir });
    console.log(JSON.stringify(res));
  } else if (cmd === "list") {
    console.log(JSON.stringify(listPhaseSnapshots({ workDir }), null, 2));
  } else {
    console.error("Usage: node lib/workspace-snapshot.js create|rollback|list --repo-dir <dir> --work-dir <dir> [--phase <id>] [--snapshot-dir <dir>]");
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
