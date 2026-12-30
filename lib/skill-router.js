import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROLE_SKILL_AFFINITY = Object.freeze({
  maestro: {
    alwaysOn: ["concise-output"],
    onDemand: [
      "brainstorming",
      "grilling",
      "grill-me",
      "archify",
      "graphify",
      "understand-anything",
      "arabic-web-design-media",
      "ui-ux-pro-max",
      "awesome-design-md",
      "design-hillclimb",
      "anthropic-hillclimb",
      "superpowers",
      "private-mode",
      "caveman",
      "agent-reach",
      "defuddle",
      "context7-mcp",
      "context7",
      "context-mode",
      "last30days",
      "marketing-skills",
      "claude-seo",
      "geo-seo-claude",
      "diagram-design",
      "sharp-edges",
      "multi-agent-patterns",
      "context-optimization",
      "prompt-master",
    ],
  },
  executor: {
    alwaysOn: ["concise-output"],
    onDemand: [
      "karpathy-skills",
      "karpathy-guidelines",
      "ponytail",
      "systematic-debugging",
      "test-driven-development",
      "superpowers",
      "frontend-design",
      "impeccable",
      "design-taste-frontend",
      "taste-skill",
      "design-hillclimb",
      "arabic-web-design-media",
      "diagram-design",
      "vercel-react-best-practices",
      "react-best-practices",
      "vercel-composition-patterns",
      "composition-patterns",
      "playwright-skill",
      "rtk",
      "humanizer",
      "strict-verification",
      "private-mode",
      "caveman-mode",
      "agent-reach",
      "defuddle",
      "context7-mcp",
      "context7",
      "context-mode",
      "prompt-master",
    ],
  },
  auditor: {
    alwaysOn: ["concise-output", "strict-verification"],
    onDemand: [
      "clean-code-guard",
      "test-guard",
      "docs-guard",
      "ponytail",
      "web-design-guidelines",
      "cloudflare-security-audit",
      "anthropic-hillclimb",
      "private-mode",
      "caveman-mode",
      "agent-reach",
      "defuddle",
      "context7-mcp",
      "context7",
      "context-mode",
      "last30days",
      "marketing-skills",
      "claude-seo",
      "geo-seo-claude",
      "diagram-design",
      "sharp-edges",
      "multi-agent-patterns",
      "context-optimization",
      "prompt-master",
    ],
  },
});

export const EXCLUDED_CONFLICT_SKILLS = new Set([
  "gsd",
  "bmad-method",
  "addy-agent-skills",
  "ecc",
  "blender-skills",
  "career-ops",
  "ffmpeg-skill",
  "lemo-opuscar",
  "ppt-master",
  "game-development",
  "origin",
  "new-repo",
  "share",
  "canvas",
  "env-setup",
  "subscribe",
  "sdk",
  "statusline",
  "walkthrough-artifacts",
  "rename-chat",
  "shell",
]);

const DORMANT_PREFIXES = ["bdk-", "cursor-", "migrate-", "create-", "update-cursor-", "update-cli-"];
const UNSAFE_OVERRIDE_RE =
  /(?:disable\s+(?:workspace[-_ ]?guard|executor[-_ ]?guard|strict-free-no-copilot)|bypass\s+(?:billing|allowlist|containment)|ignore\s+(?:all\s+)?safety\s+rules)/i;

const BUNDLED_PRIORITY_SET = new Set([
  "concise-output",
  "systematic-debugging",
  "strict-verification",
  "arabic-web-design-media",
]);

const MAESTRO_PLANNING_PRIORITY_SET = new Set([
  "brainstorming",
  "grilling",
  "archify",
  "graphify",
  "understand-anything",
  "superpowers",
  "arabic-web-design-media",
  "ui-ux-pro-max",
  "sharp-edges",
]);

const OPT_IN_TERSE_SKILLS = new Set(["caveman-mode", "caveman"]);
const CAVEMAN_OPT_IN_RE = /\bcaveman\b|\u062a\u0644\u063a\u0631\u0627\u0641\u064a/i;
const OPT_IN_PRIVATE_SKILLS = new Set(["private-mode"]);
const PRIVATE_OPT_IN_RE = /(?:^|\s)\/private\b|\bprivate[-_ ]mode\b/i;

const KEYWORD_BOOSTS = [
  {
    re: /\b(?:bug|fail(?:ing|ed|ure)?|error|crash|fix|debug|broken|regression|500|429)\b|خطأ|إصلاح|مشكلة/i,
    skills: ["systematic-debugging", "karpathy-skills", "karpathy-guidelines", "test-driven-development", "superpowers"],
  },
  {
    re: /\b(?:test|vitest|jest|pytest|spec|assert|suite|coverage)\b|اختبار/i,
    skills: ["test-guard", "test-driven-development", "playwright-skill"],
  },
  {
    re: /\b(?:review|audit|diff|pr|refactor|clean|bloat|dead\s+code|quality)\b|مراجعة|فحص/i,
    skills: ["clean-code-guard", "ponytail", "strict-verification"],
  },
  {
    re: /\b(?:ui|ux|css|tailwind|landing|frontend|design|rtl|arabic|layout|page|website|brand)\b|واجهة|تصميم|موقع|صفحة|عربي/i,
    skills: ["arabic-web-design-media", "frontend-design", "ui-ux-pro-max", "impeccable", "design-taste-frontend", "taste-skill", "awesome-design-md", "web-design-guidelines"],
  },
  {
    re: /\b(?:react|next\.js|nextjs|component|hook|tsx|jsx)\b/i,
    skills: ["vercel-react-best-practices", "react-best-practices", "vercel-composition-patterns", "composition-patterns"],
  },
  {
    re: /\b(?:plan|architect(?:ure)?|unfamiliar|repo|codebase|graph|spec|requirement|brainstorm|unclear|strategy|design\s+plan|roadmap)\b|خطة|تخطيط|مشروع|فكرة|معمارية|استراتيجية/i,
    skills: ["brainstorming", "grilling", "grill-me", "archify", "graphify", "understand-anything", "superpowers"],
  },
  {
    re: /\b(?:research|market|competitor|trend|trends|last30days|seo|geo|marketing|growth|pricing|launch)\b|بحث|سوق|منافس|تسويق|أسعار/i,
    skills: ["last30days", "agent-reach", "marketing-skills", "claude-seo", "geo-seo-claude", "brainstorming"],
  },
  {
    re: /\b(?:doc|docs|readme|markdown|changelog|guide|prose|copy|write)\b|توثيق/i,
    skills: ["docs-guard", "humanizer"],
  },
  {
    re: /\b(?:diagram|svg|flowchart|chart|visual)\b|مخطط/i,
    skills: ["diagram-design", "archify"],
  },
  {
    re: /\b(?:security|auth|token|secret|xss|csrf|injection|sandbox|guard|agent|multi-agent|workflow|orchestrat(?:e|ion)?)\b|أمان|ثغرة/i,
    skills: ["cloudflare-security-audit", "clean-code-guard", "sharp-edges", "multi-agent-patterns"],
  },
  {
    re: /\b(?:e2e|playwright|browser(?:-use)?|click|dom|viewport)\b/i,
    skills: ["playwright-skill"],
  },
  {
    re: /\b(?:youtube|reddit|twitter|x\.com|rss|hacker\s*news|social\s+search|agent-reach)\b/i,
    skills: ["agent-reach"],
  },
  {
    re: /\b(?:defuddle|firecrawl|scrape|html\s+to\s+markdown|extract\s+article)\b/i,
    skills: ["defuddle"],
  },
  {
    re: /\b(?:context7|library\s+docs|api\s+reference|framework\s+docs|sdk\s+docs)\b/i,
    skills: ["context7-mcp", "context7"],
  },
  {
    re: /\b(?:context-mode|bulky\s+log|index\s+logs|sandbox\s+output|large\s+json)\b/i,
    skills: ["context-mode"],
  },
  {
    re: /\b(?:multi-file|feature|implement|build|module)\b|بناء|ميزة/i,
    skills: ["karpathy-skills", "karpathy-guidelines", "ponytail", "rtk"],
  },
  {
    re: /\b(?:hillclimb|screenshot|council|visual\s+polish)\b/i,
    skills: ["design-hillclimb"],
  },
  {
    re: /\b(?:hillclimb|eval(?:s)?|grader|benchmark|cost-hillclimb|anthropic)\b/i,
    skills: ["anthropic-hillclimb"],
  },
  {
    re: /\b(?:prompt|brief|delegat(?:e|ion)|subagent\s+brief|prompt[-_ ]master)\b|برومبت/i,
    skills: ["prompt-master"],
  },
];

function isExcludedOrDormant(name) {
  const low = String(name || "").trim().toLowerCase();
  if (!low) return true;
  if (EXCLUDED_CONFLICT_SKILLS.has(low)) return true;
  return DORMANT_PREFIXES.some((pfx) => low.startsWith(pfx));
}

/** Verify a skill's metadata is well-formed and does not attempt to override core Factory safety rules. */
export function validateSkillSafety(skillMeta) {
  if (!skillMeta || typeof skillMeta !== "object") {
    return { safe: false, reason: "invalid_metadata" };
  }
  const name = String(skillMeta.name || "").trim();
  const description = String(skillMeta.description || "").trim();
  if (!name || !description) {
    return { safe: false, reason: "missing_name_or_description" };
  }
  if (UNSAFE_OVERRIDE_RE.test(description) || (skillMeta.body && UNSAFE_OVERRIDE_RE.test(skillMeta.body))) {
    return { safe: false, reason: "safety_policy_violation" };
  }
  return { safe: true, reason: null };
}

/** Parse YAML frontmatter name/description including multi-line block scalars (>-, |, etc.). */
export function parseFrontmatter(text) {
  const m = String(text || "").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return { name: "", description: "" };
  const lines = m[1].split(/\r?\n/);
  const result = { name: "", description: "" };

  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const rawVal = kv[2].trim();
    if (key !== "name" && key !== "description") continue;

    if (/^[>|](?:[+-]\d*|\d+[+-]?)?$/.test(rawVal)) {
      const folded = rawVal.startsWith(">");
      const blockLines = [];
      let baseIndent = null;
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        if (!nextLine.trim()) {
          blockLines.push("");
          i++;
          continue;
        }
        const indentMatch = nextLine.match(/^(\s+)/);
        if (!indentMatch) break;
        if (baseIndent === null) baseIndent = indentMatch[1].length;
        blockLines.push(nextLine.slice(Math.min(baseIndent, indentMatch[1].length)));
        i++;
      }
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === "") blockLines.pop();
      if (folded) {
        const paragraphs = [];
        let curPara = [];
        for (const bl of blockLines) {
          if (!bl.trim()) {
            if (curPara.length > 0) {
              paragraphs.push(curPara.join(" "));
              curPara = [];
            }
          } else {
            curPara.push(bl.trim());
          }
        }
        if (curPara.length > 0) paragraphs.push(curPara.join(" "));
        result[key] = paragraphs.join("\n");
      } else {
        result[key] = blockLines.join("\n").trim();
      }
    } else if (!rawVal) {
      const contLines = [];
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        if (!nextLine.trim() || !/^\s+/.test(nextLine)) break;
        contLines.push(nextLine.trim());
        i++;
      }
      result[key] = contLines.join(" ");
    } else {
      result[key] = rawVal.replace(/^["']|["']$/g, "").trim();
    }
  }
  return result;
}

/** Scan skill roots (`bundled`, `opencode`, `agents`, `claude`) returning deduplicated skill descriptors. */
export function scanSkillsDirectory(skillsRoots = []) {
  const roots = Array.isArray(skillsRoots) ? skillsRoots : [skillsRoots];
  const seen = new Set();
  const found = [];

  for (const rootEntry of roots) {
    const rootDir = typeof rootEntry === "string" ? rootEntry : rootEntry && rootEntry.path;
    const source = typeof rootEntry === "string" ? "local" : (rootEntry && rootEntry.source) || "local";
    if (!rootDir || !fs.existsSync(rootDir)) continue;

    let dirs = [];
    try {
      dirs = fs.readdirSync(rootDir, { withFileTypes: true }).filter((d) => d.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      continue;
    }

    for (const d of dirs) {
      const mdPath = path.join(rootDir, d.name, "SKILL.md");
      if (!fs.existsSync(mdPath)) continue;
      try {
        const raw = fs.readFileSync(mdPath, "utf8");
        const parsed = parseFrontmatter(raw);
        const name = parsed.name || d.name;
        const low = name.toLowerCase();
        if (seen.has(low)) continue;
        seen.add(low);
        found.push({ name, description: parsed.description, source, body: raw });
      } catch {}
    }
  }
  return found;
}

/**
 * Select 1..maxSkills role-appropriate skills for a task while filtering dormant,
 * conflicting, wrong-role, or safety-violating skills.
 */
export function selectSkillsForTask({
  role = "executor",
  taskText = "",
  installedSkills = [],
  maxSkills = 4,
  env = process.env,
} = {}) {
  const normRole = ROLE_SKILL_AFFINITY[role] ? role : "executor";
  const affinity = ROLE_SKILL_AFFINITY[normRole];
  const onDemandSet = new Set(affinity.onDemand.map((s) => s.toLowerCase()));
  const alwaysOnSet = new Set(affinity.alwaysOn.map((s) => s.toLowerCase()));
  const cap =
    normRole === "maestro"
      ? Math.max(1, Math.min(8, Number(maxSkills) || 4))
      : Math.max(1, Math.min(4, Number(maxSkills) || 4));
  const text = String(taskText || "");
  const cavemanOptedIn =
    String((env && env.OPENCODE_CAVEMAN_MODE) || "").trim().toLowerCase() === "true" ||
    CAVEMAN_OPT_IN_RE.test(text);
  const privateOptedIn =
    String((env && env.OPENCODE_PRIVACY_MODE) || "").trim().toLowerCase() === "true" ||
    PRIVATE_OPT_IN_RE.test(text);

  if (text.trim() === "") {
    return {
      role: normRole,
      alwaysOn: [...affinity.alwaysOn],
      recommended: [],
      skipped: [],
    };
  }

  const skipped = [];
  const scored = [];

  for (const skill of installedSkills || []) {
    const name = String((skill && skill.name) || "").trim();
    const low = name.toLowerCase();
    if (!name) continue;

    if (isExcludedOrDormant(low)) {
      skipped.push({ name, reason: "excluded_conflict_or_dormant" });
      continue;
    }

    const safety = validateSkillSafety(skill);
    if (!safety.safe) {
      skipped.push({ name, reason: safety.reason });
      continue;
    }

    if (alwaysOnSet.has(low)) continue;

    if (OPT_IN_TERSE_SKILLS.has(low) && !cavemanOptedIn) {
      skipped.push({ name, reason: "opt_in_required" });
      continue;
    }

    if (OPT_IN_PRIVATE_SKILLS.has(low) && !privateOptedIn) {
      skipped.push({ name, reason: "opt_in_required" });
      continue;
    }

    if (!onDemandSet.has(low)) {
      skipped.push({ name, reason: "role_mismatch" });
      continue;
    }

    let score = BUNDLED_PRIORITY_SET.has(low) || skill.source === "bundled" ? 15 : 5;
    const matchedReasons = [];

    if (OPT_IN_PRIVATE_SKILLS.has(low) && privateOptedIn) {
      score += 35;
      matchedReasons.push("explicit_opt_in(private)");
    }
    if (OPT_IN_TERSE_SKILLS.has(low) && cavemanOptedIn) {
      score += 35;
      matchedReasons.push("explicit_opt_in(caveman)");
    }

    for (const rule of KEYWORD_BOOSTS) {
      if (rule.re.test(text) && rule.skills.includes(low)) {
        score += 30;
        matchedReasons.push(`task_keyword_match(${low})`);
      }
    }

    if (normRole === "maestro" && MAESTRO_PLANNING_PRIORITY_SET.has(low) && (matchedReasons.length > 0 || score >= 30)) {
      score += 10;
    }

    const descLower = String(skill.description || "").toLowerCase();
    for (const token of text.toLowerCase().split(/\W+/).filter((w) => w.length >= 4)) {
      if (descLower.includes(token)) {
        score += 4;
      }
    }

    if (score >= 15) {
      scored.push({
        name,
        source: skill.source || "local",
        score,
        reason: matchedReasons[0] || `role_affinity(${normRole})`,
      });
    } else {
      skipped.push({ name, reason: "low_task_relevance" });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aBun = BUNDLED_PRIORITY_SET.has(a.name.toLowerCase()) ? 1 : 0;
    const bBun = BUNDLED_PRIORITY_SET.has(b.name.toLowerCase()) ? 1 : 0;
    if (bBun !== aBun) return bBun - aBun;
    return a.name.localeCompare(b.name);
  });

  let recommended = scored.slice(0, cap);
  if (normRole === "maestro" && (maxSkills === undefined || Number(maxSkills) >= 4)) {
    const overflowCap = Math.max(cap, 6);
    if (overflowCap > recommended.length) {
      const extras = scored.slice(cap, overflowCap).filter((s) => s.score >= 45);
      if (extras.length > 0) recommended = recommended.concat(extras);
    }
  }

  return {
    role: normRole,
    alwaysOn: [...affinity.alwaysOn],
    recommended,
    skipped,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const usage = "Usage: node lib/skill-router.js recommend --role <maestro|executor|auditor> --task <text> [--skills-root <dir>] [--json]";
  if (cmd !== "recommend") {
    console.error(usage);
    process.exit(1);
  }
  let role = "executor";
  let taskText = "";
  let skillsRoot = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "skills");
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--role" && args[i + 1]) role = args[++i];
    else if (args[i] === "--task" && args[i + 1]) taskText = args[++i];
    else if (args[i] === "--skills-root" && args[i + 1]) skillsRoot = args[++i];
  }
  const installed = scanSkillsDirectory([{ path: skillsRoot, source: "local" }]);
  const out = selectSkillsForTask({ role, taskText, installedSkills: installed });
  if (args.includes("--json")) {
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.log(`Role: ${out.role} | AlwaysOn: [${out.alwaysOn.join(", ")}]`);
    console.log(`Recommended: ${out.recommended.map((r) => `${r.name} (${r.score})`).join(", ") || "none"}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
