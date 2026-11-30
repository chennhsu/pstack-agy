#!/usr/bin/env node
// Packaging linter for the Antigravity Hybrid pstack build.
// Catches portability defects, leftover Cursor/Claude Code strings, /swarm collisions,
// visibility regressions, agent frontmatter gaps, hook contract issues, and manifest defects.

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(ROOT, "pstack");
const OVERLAY = join(ROOT, "overlay");
const ADAPTER_REL = "pstack/docs/harness/antigravity.md";

const BINARY_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".pdf", ".zip"]);

const EXPECTED_HYBRID_SKILLS = [
  "babysit",
  "deslop",
  "fix-ci",
  "fix-merge-conflicts",
  "get-pr-comments",
  "make-pr-easy-to-review",
  "thermo-nuclear-code-quality-review",
  "thermo-nuclear-review",
  "thermos",
  "what-did-i-get-done",
];

const EXPECTED_AGENTS = [
  "poteto-agent.md",
  "comment-sicko.md",
  "thermo-nuclear-review-subagent.md",
  "thermo-nuclear-code-quality-review-subagent.md",
];

const HIDDEN_NON_PRINCIPLE_SKILLS = new Set(["make-bot-ui"]);

const FORBIDDEN_PATTERNS = [
  { label: "macOS user home path", re: /\/Users\/(?!you\/|user\/|username\/|alice\/|bob\/)[A-Za-z0-9._-]+\// },
  { label: "Linux user home path", re: /\/home\/(?!you\/|user\/|username\/|alice\/|bob\/)[A-Za-z0-9._-]+\// },
  { label: "Windows user home path", re: /[A-Za-z]:\\Users\\(?!you\\|user\\|username\\)[A-Za-z0-9._-]+\\/i },
  { label: "external local bin wrapper path", re: /~\/\.gemini\/bin\/|~\/\.claude\/scripts\// },
  { label: "personal email address", re: /[A-Za-z0-9._%+-]+@(?:gmail|naver|daum|hanmail|kakao)\.com/i },
];

const LEFTOVER_CURSOR_PATTERNS = [
  { label: "unreplaced AskQuestion", re: /\bAskQuestion\b/ },
  { label: "unreplaced .cursor/skills/", re: /\.cursor\/skills\// },
  { label: "unreplaced ~/.cursor/plugins/", re: /~\/\.cursor\/plugins\// },
  { label: "unreplaced .cursor/worktrees/", re: /\.cursor\/worktrees\// },
  { label: "unreplaced ~/.cursor/projects/", re: /~\/\.cursor\/projects\// },
  { label: "unscoped global brain transcript grep", re: /xargs -0 grep -l -F -- <workspace-path>/ },
  { label: "unreplaced pstack-models.mdc", re: /pstack-models\.mdc/ },
  { label: "leftover Claude Code text", re: /\bClaude Code\b/ },
  { label: "leftover agy-tools.md reference", re: /agy-tools\.md/ },
  { label: "garbled Cursor schedule rewrite", re: /Cursor's the `schedule`/ },
  { label: "garbled schedule-as-Cursor text", re: /`schedule` tool.*Cursor (?:built-in|feature)/ },
  { label: "garbled /agy-customizations slash command", re: /\/agy-customizations\b/ },
  { label: "unreplaced Cursor /add-plugin install step", re: /\/add-plugin pstack/ },
];

function walk(dir, onSymlink = null) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      if (name === ".DS_Store" || name === ".git" || name === "node_modules") return [];
      const full = join(dir, name);
      const st = lstatSync(full);
      if (st.isSymbolicLink()) {
        if (onSymlink) onSymlink(full);
        return [];
      }
      return st.isDirectory() ? walk(full, onSymlink) : [full];
    });
}

function isBinary(path) {
  const lower = path.toLowerCase();
  return [...BINARY_EXTS].some((ext) => lower.endsWith(ext));
}

const failures = [];
const fail = (msg) => failures.push(msg);

// 1. Scan pstack/, overlay/, upstream/pstack/ (for symlinks), and root README.md for leaks or leftover strings.
const reportSymlink = (full) => fail(`unexpected symlink in tree: ${relative(ROOT, full)}`);
walk(join(ROOT, "upstream", "pstack"), reportSymlink);
const scanTargets = [
  ...walk(PLUGIN, reportSymlink),
  ...walk(OVERLAY, reportSymlink),
  ...(existsSync(join(ROOT, "README.md")) ? [join(ROOT, "README.md")] : []),
];

for (const full of scanTargets) {
  if (isBinary(full)) continue;
  const rel = relative(ROOT, full);
  const text = readFileSync(full, "utf8");
  for (const { label, re } of FORBIDDEN_PATTERNS) {
    const match = text.match(re);
    if (match) {
      fail(`portability/leak (${label}) in ${rel}: matched ${JSON.stringify(match[0])}`);
    }
  }
  if (rel.startsWith("pstack/") && rel.endsWith(".md") && rel !== ADAPTER_REL) {
    for (const { label, re } of LEFTOVER_CURSOR_PATTERNS) {
      const match = text.match(re);
      if (match) {
        fail(`${label} in ${rel}: matched ${JSON.stringify(match[0])}`);
      }
    }
  }
}

// 2. Manifest checks (pstack/plugin.json only; no duplicate .antigravity-plugin/plugin.json).
const upstreamManifestPath = join(ROOT, "upstream", "pstack", "plugin.json");
const upstreamMetaPath = join(ROOT, "upstream", "UPSTREAM.json");
let upstreamVersion = null;
if (existsSync(upstreamManifestPath) && existsSync(upstreamMetaPath)) {
  try {
    const upPkg = JSON.parse(readFileSync(upstreamManifestPath, "utf8"));
    const upMeta = JSON.parse(readFileSync(upstreamMetaPath, "utf8"));
    upstreamVersion = upPkg.version ?? null;
    if (upPkg.version !== upMeta.version) {
      fail(`upstream version mismatch: upstream/pstack/plugin.json (${upPkg.version}) != upstream/UPSTREAM.json (${upMeta.version})`);
    }
  } catch (err) {
    fail(`invalid JSON in upstream version metadata: ${err.message}`);
  }
}

const manifestPath = join(PLUGIN, "plugin.json");
if (!existsSync(manifestPath)) {
  fail("missing pstack/plugin.json");
} else {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (err) {
    fail(`invalid JSON in pstack/plugin.json: ${err.message}`);
  }
  if (manifest) {
    if (manifest.name !== "pstack") fail(`plugin.json name must be "pstack", got ${JSON.stringify(manifest.name)}`);
    if (manifest.license !== "MIT") fail(`plugin.json license must be "MIT", got ${JSON.stringify(manifest.license)}`);
    if (!/^\d+\.\d+\.\d+\+agy\.hybrid\.\d+$/.test(manifest.version ?? "")) {
      fail(`plugin.json version ${JSON.stringify(manifest.version)} must match <upstream>+agy.hybrid.<rev>`);
    } else if (upstreamVersion && !manifest.version.startsWith(`${upstreamVersion}+agy.hybrid.`)) {
      fail(`plugin.json version ${JSON.stringify(manifest.version)} does not match upstream version ${JSON.stringify(upstreamVersion)}`);
    }
    if (/\b\d+\.\d+\.\d+\b/.test(manifest.description ?? "")) {
      fail(`pstack/plugin.json description must not duplicate a hardcoded upstream version: ${JSON.stringify(manifest.description)}`);
    }
    if (!manifest.logo || !existsSync(join(PLUGIN, manifest.logo))) {
      fail(`plugin.json logo missing on disk: ${JSON.stringify(manifest.logo)}`);
    }
  }
}
if (existsSync(join(PLUGIN, ".antigravity-plugin", "plugin.json"))) {
  fail("duplicate .antigravity-plugin/plugin.json exists alongside root plugin.json");
}
if (!existsSync(join(OVERLAY, "plugin.manifest.json"))) {
  fail("missing overlay/plugin.manifest.json");
}
const NON_PLUGIN_SKIP_DIRS = new Set([".git", ".worktrees", "node_modules", "pstack"]);
const PLUGIN_MANIFEST_MARKERS = [
  "plugin.json",
  join(".antigravity-plugin", "plugin.json"),
  join(".claude-plugin", "plugin.json"),
  "gemini-extension.json",
];
for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
  if (!entry.isDirectory() || NON_PLUGIN_SKIP_DIRS.has(entry.name)) continue;
  for (const marker of PLUGIN_MANIFEST_MARKERS) {
    if (existsSync(join(ROOT, entry.name, marker))) {
      fail(`unexpected top-level plugin manifest ${entry.name}/${marker} would cause \`agy plugin install <repo-url>\` to double-install`);
    }
  }
}

// 3. License and README checks.
const licensePath = join(PLUGIN, "LICENSE");
if (!existsSync(licensePath)) {
  fail("missing pstack/LICENSE");
} else {
  const lic = readFileSync(licensePath, "utf8");
  if (!lic.includes("MIT License") || !lic.includes("Lauren Tan")) {
    fail("pstack/LICENSE must preserve Lauren Tan's MIT copyright notice");
  }
}

const readmePath = join(PLUGIN, "README.md");
if (!existsSync(readmePath)) {
  fail("missing pstack/README.md");
} else {
  const rm = readFileSync(readmePath, "utf8");
  if (!/unofficial/i.test(rm) || !rm.includes("Lauren Tan")) {
    fail("pstack/README.md must declare unofficial hybrid status and credit Lauren Tan");
  }
  if (/\b\d+\.\d+\.\d+\b/.test(rm)) {
    fail("pstack/README.md must not duplicate a hardcoded upstream version");
  }
}

const rootReadmePath = join(ROOT, "README.md");
if (existsSync(rootReadmePath) && /\b\d+\.\d+\.\d+\b/.test(readFileSync(rootReadmePath, "utf8"))) {
  fail("README.md must not duplicate a hardcoded upstream version");
}

// 4. Antigravity runtime invariants: /swarm rename, bundled hybrid skills, visibility policy.
if (existsSync(join(PLUGIN, "skills", "swarm"))) {
  fail("pstack/skills/swarm exists (collides with Antigravity built-in /swarm); must be renamed to skills/pstack-swarm");
}
for (const full of walk(join(PLUGIN, "skills"))) {
  if (!full.endsWith(".md")) continue;
  const rel = relative(ROOT, full);
  if (/(^|[\s`("'])\/swarm(?=$|[\s`.,;:)?"'])/m.test(readFileSync(full, "utf8"))) {
    fail(`unrenamed /swarm command reference in ${rel}`);
  }
}

const pstackSwarmPath = join(PLUGIN, "skills", "pstack-swarm", "SKILL.md");
if (!existsSync(pstackSwarmPath)) {
  fail("missing pstack/skills/pstack-swarm/SKILL.md");
} else if (!/^name:\s*pstack-swarm\s*$/m.test(readFileSync(pstackSwarmPath, "utf8"))) {
  fail("pstack/skills/pstack-swarm/SKILL.md frontmatter must declare name: pstack-swarm");
}

for (const skill of EXPECTED_HYBRID_SKILLS) {
  if (!existsSync(join(PLUGIN, "skills", skill, "SKILL.md"))) {
    fail(`missing bundled hybrid skill pstack/skills/${skill}/SKILL.md`);
  }
}

const allSkillDirs = readdirSync(join(PLUGIN, "skills"))
  .filter((name) => existsSync(join(PLUGIN, "skills", name, "SKILL.md")))
  .sort();

let hiddenCount = 0;
let visibleCount = 0;
for (const skill of allSkillDirs) {
  const skillMd = readFileSync(join(PLUGIN, "skills", skill, "SKILL.md"), "utf8");
  const fm = skillMd.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const isHidden = /^disable-model-invocation:\s*true\s*$/m.test(fm);
  const shouldHide = skill.startsWith("principle-") || HIDDEN_NON_PRINCIPLE_SKILLS.has(skill);
  if (shouldHide && !isHidden) {
    fail(`skills/${skill}/SKILL.md must keep disable-model-invocation: true`);
  } else if (!shouldHide && isHidden) {
    fail(`skills/${skill}/SKILL.md should be visible (remove disable-model-invocation: true)`);
  }
  if (isHidden) hiddenCount++;
  else visibleCount++;
}

// 5. Rule checks.
const rulePath = join(PLUGIN, "rules", "pstack-models.md");
if (!existsSync(rulePath)) {
  fail("missing pstack/rules/pstack-models.md");
} else {
  const rule = readFileSync(rulePath, "utf8");
  if (!/^---\n[\s\S]*?trigger:\s*model_decision[\s\S]*?\n---/.test(rule)) {
    fail("pstack/rules/pstack-models.md must declare trigger: model_decision frontmatter");
  }
  if (!rule.includes("~/.gemini/config/pstack-models.md")) {
    fail("pstack/rules/pstack-models.md must reference drop-in override ~/.gemini/config/pstack-models.md");
  }
  if (!rule.includes("thermos reviewers:") || !rule.includes("session hook:")) {
    fail("pstack/rules/pstack-models.md must define thermos reviewers and session hook defaults");
  }
  if (/^arena cross-judge pool:\s*auto\s*$/m.test(rule)) {
    fail("pstack/rules/pstack-models.md must not overload `auto` on `arena cross-judge pool` (use `auto-other-vendor`)");
  }
  if (!/^arena cross-judge pool:\s*auto-other-vendor\s*$/m.test(rule)) {
    fail("pstack/rules/pstack-models.md must default `arena cross-judge pool` to `auto-other-vendor`");
  }
  if (rule.includes("single-vendor fallback")) {
    fail("pstack/rules/pstack-models.md must skip Phase C on single-vendor accounts instead of running a same-vendor fallback");
  }
  for (const token of [
    "@coordinator",
    "@coordinator [stall]",
    "swarm_monitor",
    "TimerCondition",
    "[done]",
    "read_board",
    "swarm_wait",
    'swarm{action:"status"}',
    "killed",
    "stopped",
    "dropped",
  ]) {
    if (!rule.includes(token)) {
      fail(`pstack/rules/pstack-models.md must document native swarm collection token ${token}`);
    }
  }
}

// 5b. Hybrid regression checks (transcript scoping, swarm collection, cross-judge, setup idempotency, readonly isolation).
const adapterPath = join(ROOT, ADAPTER_REL);
if (!existsSync(adapterPath)) {
  fail(`missing ${ADAPTER_REL}`);
} else {
  const adapter = readFileSync(adapterPath, "utf8");
  if (adapter.includes("xargs -0 grep -l -F")) {
    fail("pstack/docs/harness/antigravity.md must not discover transcripts via global brain/ body grep");
  }
  for (const token of [
    "ConversationService/ListConversations",
    "jetski.product.v1.ConversationService",
    "parentConversationId",
    "ANTIGRAVITY_PROJECT_ID",
    "never query `parentConversationId` without",
    "--noproxy",
    "-fsS",
    "@coordinator",
    "@coordinator [stall]",
    "swarm_monitor",
    "TimerCondition",
    "[done]",
    "read_board",
    "swarm_wait",
    "killed",
    "dropped",
    "auto-other-vendor",
  ]) {
    if (!adapter.includes(token)) {
      fail(`pstack/docs/harness/antigravity.md missing required hybrid guidance token: ${token}`);
    }
  }
  if (!/\| `readonly: true` \| Prefer `invoke_subagent\(TypeName: "research"\)`/.test(adapter)) {
    fail("pstack/docs/harness/antigravity.md must prefer `invoke_subagent(TypeName: \"research\")` or isolated swarm workspaces for `readonly: true`");
  }
}

const recallPath = join(PLUGIN, "skills", "recall", "SKILL.md");
if (!existsSync(recallPath)) {
  fail("missing pstack/skills/recall/SKILL.md");
} else {
  const recall = readFileSync(recallPath, "utf8");
  for (const token of [
    "ConversationService/ListConversations",
    "product.v1.ConversationService",
    "jetski.product.v1.ConversationService",
    "ANTIGRAVITY_PROJECT_ID:?",
    "alongside `projectId:",
    "metadata.projectId",
    "--noproxy",
    "-fsS",
  ]) {
    if (!recall.includes(token)) {
      fail(`pstack/skills/recall/SKILL.md missing project-metadata filtering token: ${token}`);
    }
  }
}

const evalPlaybookPath = join(PLUGIN, "skills", "poteto-mode", "playbooks", "eval.md");
if (!existsSync(evalPlaybookPath)) {
  fail("missing pstack/skills/poteto-mode/playbooks/eval.md");
} else {
  const evalMd = readFileSync(evalPlaybookPath, "utf8");
  for (const token of ["parentConversationId", "ANTIGRAVITY_CONVERSATION_ID", "metadata.projectId"]) {
    if (!evalMd.includes(token)) {
      fail(`pstack/skills/poteto-mode/playbooks/eval.md missing child-transcript scoping token: ${token}`);
    }
  }
}

for (const relWorkflow of [
  "skills/automate-me/SKILL.md",
  "skills/poteto-mode/playbooks/session-pickup.md",
  "skills/show-me-your-work/SKILL.md",
]) {
  const workflowPath = join(PLUGIN, relWorkflow);
  if (!existsSync(workflowPath)) {
    fail(`missing pstack/${relWorkflow}`);
  } else {
    const workflowMd = readFileSync(workflowPath, "utf8");
    if (workflowMd.includes("`projectId`, or `parentConversationId`")) {
      fail(`pstack/${relWorkflow} must not allow querying child sessions by parentConversationId without projectId`);
    }
    for (const token of ['pass both `parentConversationId` and `projectId: "$ANTIGRAVITY_PROJECT_ID"`', "metadata.projectId"]) {
      if (!workflowMd.includes(token)) {
        fail(`pstack/${relWorkflow} missing required child-transcript project filter token: ${token}`);
      }
    }
  }
}

const thermosPath = join(PLUGIN, "skills", "thermos", "SKILL.md");
if (!existsSync(thermosPath)) {
  fail("missing pstack/skills/thermos/SKILL.md");
} else {
  const thermos = readFileSync(thermosPath, "utf8");
  if (/swarm[\s\S]*workspace:\s*"inherit"/.test(thermos)) {
    fail("pstack/skills/thermos/SKILL.md must use an isolated workspace for model-pinned swarm reviewers");
  }
  if (/\.\.\.FETCH_HEAD|FETCH_HEAD:<path>/.test(thermos)) {
    fail("pstack/skills/thermos/SKILL.md must not diff or read files through FETCH_HEAD");
  }
  for (const token of [
    "@coordinator",
    "@coordinator [stall]",
    "swarm_monitor",
    "TimerCondition",
    "[done]",
    "read_board",
    "swarm_wait",
    "killed",
    "partial",
    "git diff --cached",
    "git ls-files --others",
    "gh pr diff",
    "baseRefOid",
    "headRefOid",
    "git cat-file -e <baseRefOid>^{commit}",
    "git merge-base <baseRefOid> <headRefOid>",
    "--is-shallow-repository",
    "--deepen=",
    "git diff <baseRefOid>...<headRefOid>",
    "git show <headRefOid>:<path>",
    "refs/remotes/origin/",
    "git rev-parse --verify",
  ]) {
    if (!thermos.includes(token)) {
      fail(`pstack/skills/thermos/SKILL.md missing required token: ${token}`);
    }
  }
}

const setupPath = join(PLUGIN, "skills", "setup-pstack", "SKILL.md");
if (!existsSync(setupPath)) {
  fail("missing pstack/skills/setup-pstack/SKILL.md");
} else {
  const setup = readFileSync(setupPath, "utf8");
  for (const token of ["auto-other-vendor", "stable baseline effort", "never the effort token previously saved"]) {
    if (!setup.includes(token)) {
      fail(`pstack/skills/setup-pstack/SKILL.md missing required token: ${token}`);
    }
  }
}

// 6. SessionStart hook checks + live smoke tests.
const rootHooksJson = join(PLUGIN, "hooks.json");
const nestedHooksJson = join(PLUGIN, "hooks", "hooks.json");
if (!existsSync(rootHooksJson)) {
  fail("missing pstack/hooks.json at plugin root");
} else {
  try {
    const hj = JSON.parse(readFileSync(rootHooksJson, "utf8"));
    const cmd = hj?.["pstack-routing"]?.SessionStart?.[0]?.command;
    if (cmd !== "./hooks/session-start.sh") {
      fail(`pstack/hooks.json SessionStart command must be "./hooks/session-start.sh", got ${JSON.stringify(cmd)}`);
    }
  } catch (err) {
    fail(`invalid JSON in pstack/hooks.json: ${err.message}`);
  }
}
if (existsSync(nestedHooksJson)) {
  fail("pstack/hooks/hooks.json must not exist (triggers agy plugin validate warning)");
}

const hookScript = join(PLUGIN, "hooks", "session-start.sh");
if (!existsSync(hookScript)) {
  fail("missing pstack/hooks/session-start.sh");
} else {
  if ((statSync(hookScript).mode & 0o111) === 0) fail("hooks/session-start.sh is not executable");
  try {
    execFileSync("sh", ["-n", hookScript], { stdio: "pipe" });
  } catch (err) {
    fail(`hooks/session-start.sh failed sh -n: ${err.stderr?.toString() ?? err.message}`);
  }

  // Smoke-test all 3 runtime modes of session-start.sh
  const tmpDir = mkdtempSync(join(tmpdir(), "pstack-hook-test-"));
  try {
    const missingSheet = join(tmpDir, "missing.md");
    const offSheet = join(tmpDir, "off.md");
    writeFileSync(offSheet, "# test\nsession hook: off\n");

    const outDefault = execFileSync("./hooks/session-start.sh", [], {
      cwd: PLUGIN,
      env: { ...process.env, PLUGIN_ROOT: "/tmp/pstack&test", PSTACK_MODELS_SHEET: missingSheet, PSTACK_SESSION_HOOK: "" },
      encoding: "utf8",
    });
    const parsedDefault = JSON.parse(outDefault);
    const msg = parsedDefault?.injectSteps?.[0]?.systemMessage?.systemMessage ?? "";
    if (!msg.includes("/tmp/pstack&test/skills/poteto-mode/SKILL.md")) {
      fail("hooks/session-start.sh did not literally substitute PLUGIN_ROOT into poteto-mode path");
    }
    if (!msg.includes("pstack-swarm") || msg.includes("agy-tools.md")) {
      fail("hooks/session-start.sh injected stale routing text");
    }

    const outDiffCwd = execFileSync(hookScript, [], {
      cwd: tmpDir,
      env: { ...process.env, PLUGIN_ROOT: "", PSTACK_MODELS_SHEET: missingSheet, PSTACK_SESSION_HOOK: "" },
      encoding: "utf8",
    });
    const parsedDiffCwd = JSON.parse(outDiffCwd);
    const msgDiffCwd = parsedDiffCwd?.injectSteps?.[0]?.systemMessage?.systemMessage ?? "";
    if (!msgDiffCwd.includes(`${PLUGIN}/skills/poteto-mode/SKILL.md`)) {
      fail("hooks/session-start.sh failed when invoked from outside plugin root cwd");
    }

    const outEnvOff = execFileSync("./hooks/session-start.sh", [], {
      cwd: PLUGIN,
      env: { ...process.env, PSTACK_MODELS_SHEET: missingSheet, PSTACK_SESSION_HOOK: "off" },
      encoding: "utf8",
    }).trim();
    if (outEnvOff !== "{}") {
      fail(`hooks/session-start.sh with PSTACK_SESSION_HOOK=off must emit "{}", got ${JSON.stringify(outEnvOff)}`);
    }

    const outEnvOffUpper = execFileSync("./hooks/session-start.sh", [], {
      cwd: PLUGIN,
      env: { ...process.env, PSTACK_MODELS_SHEET: missingSheet, PSTACK_SESSION_HOOK: "OFF" },
      encoding: "utf8",
    }).trim();
    if (outEnvOffUpper !== "{}") {
      fail(`hooks/session-start.sh with PSTACK_SESSION_HOOK=OFF must emit "{}", got ${JSON.stringify(outEnvOffUpper)}`);
    }

    const outSheetOff = execFileSync("./hooks/session-start.sh", [], {
      cwd: PLUGIN,
      env: { ...process.env, PSTACK_MODELS_SHEET: offSheet, PSTACK_SESSION_HOOK: "" },
      encoding: "utf8",
    }).trim();
    if (outSheetOff !== "{}") {
      fail(`hooks/session-start.sh with session hook: off must emit "{}", got ${JSON.stringify(outSheetOff)}`);
    }
  } catch (err) {
    fail(`hooks/session-start.sh smoke test failed: ${err.message}`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

// 7. Dynamically validate EVERY agent file under pstack/agents/.
const agentFiles = walk(join(PLUGIN, "agents")).filter((f) => f.endsWith(".md"));
const agentNames = new Set(agentFiles.map((f) => relative(join(PLUGIN, "agents"), f)));
for (const expected of EXPECTED_AGENTS) {
  if (!agentNames.has(expected)) fail(`missing expected agent pstack/agents/${expected}`);
}
for (const full of agentFiles) {
  const rel = relative(ROOT, full);
  const text = readFileSync(full, "utf8");
  const fm = text.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  if (!fm) {
    fail(`${rel} missing YAML frontmatter`);
    continue;
  }
  if (!/^subagent:\s*true\s*$/m.test(fm)) {
    fail(`${rel} missing Antigravity frontmatter 'subagent: true'`);
  }
  if (!/^model:\s*(?:inherit|flash|flash_lite|pro)\s*$/m.test(fm)) {
    fail(`${rel} has invalid Antigravity agent model tier in frontmatter (must be inherit/flash/flash_lite/pro)`);
  }
  if (!/^tools:\s*\[/m.test(fm)) {
    fail(`${rel} missing Antigravity 'tools: [...]' frontmatter`);
  }
}

// 8. Validate worktree-audit.sh syntax.
const auditScript = join(PLUGIN, "skills", "poteto-mode", "scripts", "worktree-audit.sh");
if (!existsSync(auditScript)) {
  fail("missing worktree-audit.sh");
} else {
  if ((statSync(auditScript).mode & 0o111) === 0) fail("worktree-audit.sh is not executable");
  try {
    execFileSync("bash", ["-n", auditScript], { stdio: "pipe" });
  } catch (err) {
    fail(`worktree-audit.sh failed bash -n: ${err.stderr?.toString() ?? err.message}`);
  }
}

// 8b. Smoke-test builder CLI safety guards inside an isolated disposable copy of the repo.
const builderScript = join(ROOT, "scripts", "build-antigravity-pstack.mjs");
if (existsSync(builderScript)) {
  const sandboxTmp = mkdtempSync(join(tmpdir(), "pstack-builder-guard-"));
  try {
    const disposableParent = join(sandboxTmp, "parent");
    const repoCopy = join(disposableParent, "repo");
    const callerCwd = join(sandboxTmp, "caller-cwd");
    const extraOverlayParent = join(sandboxTmp, "extra-parent");
    const extraOverlayDir = join(extraOverlayParent, "extra-overlay");
    const extraOverlaySub = join(extraOverlayDir, "sub");
    const pstackExtraSub = join(repoCopy, "pstack", "extra-sub");
    const safeOut = join(sandboxTmp, "safe-out");

    mkdirSync(repoCopy, { recursive: true });
    mkdirSync(callerCwd, { recursive: true });
    mkdirSync(extraOverlaySub, { recursive: true });
    mkdirSync(join(repoCopy, ".git"), { recursive: true });
    mkdirSync(join(repoCopy, ".github"), { recursive: true });
    mkdirSync(pstackExtraSub, { recursive: true });

    for (const dir of ["scripts", "overlay", "upstream"]) {
      cpSync(join(ROOT, dir), join(repoCopy, dir), { recursive: true });
    }

    const markers = {
      caller: join(callerCwd, "CALLER_MARKER.txt"),
      parent: join(disposableParent, "PARENT_MARKER.txt"),
      repo: join(repoCopy, "REPO_MARKER.txt"),
      overlay: join(repoCopy, "overlay", "OVERLAY_MARKER.txt"),
      overlaySub: join(repoCopy, "overlay", "hooks", "OVERLAY_SUB_MARKER.txt"),
      upstream: join(repoCopy, "upstream", "UPSTREAM_MARKER.txt"),
      upstreamSub: join(repoCopy, "upstream", "pstack", "skills", "UPSTREAM_SUB_MARKER.txt"),
      scripts: join(repoCopy, "scripts", "SCRIPTS_MARKER.txt"),
      git: join(repoCopy, ".git", "GIT_MARKER.txt"),
      github: join(repoCopy, ".github", "GITHUB_MARKER.txt"),
      extraParent: join(extraOverlayParent, "EXTRA_PARENT_MARKER.txt"),
      extra: join(extraOverlayDir, "EXTRA_MARKER.txt"),
      extraSub: join(extraOverlaySub, "EXTRA_SUB_MARKER.txt"),
      pstackExtraSub: join(pstackExtraSub, "PSTACK_SUB_MARKER.txt"),
    };
    const seedMarkers = () => {
      for (const markerPath of Object.values(markers)) {
        mkdirSync(dirname(markerPath), { recursive: true });
        writeFileSync(markerPath, "keep\n");
      }
    };
    seedMarkers();

    const copyBuilder = join(repoCopy, "scripts", "build-antigravity-pstack.mjs");
    const overlaySubSymlink = join(sandboxTmp, "overlay-hooks-link");
    symlinkSync(join(repoCopy, "overlay", "hooks"), overlaySubSymlink);
    const rejectedCases = [
      ["missing --out value", ["--out"], /Missing value for --out/, [markers.caller, markers.repo]],
      ["flag-swallowed --out --check", ["--out", "--check"], /Missing value for --out/, [markers.caller, markers.repo]],
      ["missing --extra-overlay value", ["--extra-overlay"], /Missing value for --extra-overlay/, [markers.caller, markers.repo]],
      ["missing --default-code-seat value", ["--default-code-seat"], /Missing value for --default-code-seat/, [markers.caller, markers.repo]],
      ["repo root --out", ["--out", repoCopy], /Refusing to delete unsafe --out directory/, [markers.repo, markers.parent, markers.caller]],
      ["repo ancestor --out", ["--out", disposableParent], /Refusing to delete unsafe --out directory/, [markers.parent, markers.repo, markers.caller]],
      ["overlay dir --out", ["--out", join(repoCopy, "overlay")], /Refusing to delete unsafe --out directory/, [markers.overlay, markers.overlaySub]],
      ["overlay subdir --out", ["--out", join(repoCopy, "overlay", "hooks")], /Refusing to delete unsafe --out directory/, [markers.overlaySub, markers.overlay]],
      ["symlinked overlay subdir --out", ["--out", overlaySubSymlink], /Refusing to delete unsafe --out directory/, [markers.overlaySub, markers.overlay]],
      ["symlinked overlay subdir child --out", ["--out", join(overlaySubSymlink, "nested-new")], /Refusing to delete unsafe --out directory/, [markers.overlaySub, markers.overlay]],
      ["overlay non-existent subdir --out", ["--out", join(repoCopy, "overlay", "hooks", "nested-new")], /Refusing to delete unsafe --out directory/, [markers.overlaySub, markers.overlay]],
      ["overlay dotdot-prefixed subdir --out", ["--out", join(repoCopy, "overlay", "..sneaky")], /Refusing to delete unsafe --out directory/, [markers.overlay]],
      ["upstream dir --out", ["--out", join(repoCopy, "upstream")], /Refusing to delete unsafe --out directory/, [markers.upstream, markers.upstreamSub]],
      ["upstream subdir --out", ["--out", join(repoCopy, "upstream", "pstack", "skills")], /Refusing to delete unsafe --out directory/, [markers.upstreamSub, markers.upstream]],
      ["scripts dir --out", ["--out", join(repoCopy, "scripts")], /Refusing to delete unsafe --out directory/, [markers.scripts]],
      ["scripts subdir --out", ["--out", join(repoCopy, "scripts", "nested")], /Refusing to delete unsafe --out directory/, [markers.scripts]],
      [".git subdir --out", ["--out", join(repoCopy, ".git", "hooks")], /Refusing to delete unsafe --out directory/, [markers.git]],
      [".github subdir --out", ["--out", join(repoCopy, ".github", "workflows")], /Refusing to delete unsafe --out directory/, [markers.github]],
      ["--extra-overlay same dir --out", ["--extra-overlay", extraOverlayDir, "--out", extraOverlayDir], /Refusing to delete unsafe --out directory/, [markers.extra, markers.extraSub]],
      ["--extra-overlay subdir --out", ["--extra-overlay", extraOverlayDir, "--out", extraOverlaySub], /Refusing to delete unsafe --out directory/, [markers.extraSub, markers.extra]],
      ["--extra-overlay ancestor --out", ["--extra-overlay", extraOverlayDir, "--out", extraOverlayParent], /Refusing to delete unsafe --out directory/, [markers.extraParent, markers.extra, markers.extraSub]],
      ["default --out overlapping --extra-overlay subdir", ["--extra-overlay", pstackExtraSub], /Refusing to delete unsafe --out directory/, [markers.pstackExtraSub, markers.repo]],
    ];

    for (const [label, args, expectedErr, checkMarkers] of rejectedCases) {
      let failed = false;
      let errOutput = "";
      try {
        execFileSync(process.execPath, [copyBuilder, ...args], { cwd: callerCwd, encoding: "utf8", stdio: "pipe" });
      } catch (err) {
        failed = true;
        errOutput = `${err.stderr ?? ""}${err.stdout ?? ""}${err.message ?? ""}`;
      }
      if (!failed) {
        fail(`build-antigravity-pstack.mjs must reject ${label}`);
      } else if (!expectedErr.test(errOutput)) {
        fail(`build-antigravity-pstack.mjs rejected ${label} with unexpected error: ${errOutput.trim()}`);
      }
      for (const markerPath of [markers.caller, markers.parent, markers.repo, ...checkMarkers]) {
        if (!existsSync(markerPath) || readFileSync(markerPath, "utf8") !== "keep\n") {
          fail(`build-antigravity-pstack.mjs damaged marker ${relative(sandboxTmp, markerPath)} during ${label}`);
        }
      }
    }

    // Verify default output pstack/ and a non-overlapping --out + --extra-overlay still build cleanly inside the disposable copy.
    try {
      execFileSync(process.execPath, [copyBuilder], { cwd: callerCwd, encoding: "utf8", stdio: "pipe" });
      if (!existsSync(join(repoCopy, "pstack", "plugin.json"))) {
        fail("build-antigravity-pstack.mjs default build in disposable copy did not produce pstack/plugin.json");
      }
      execFileSync(process.execPath, [copyBuilder, "--extra-overlay", extraOverlayDir, "--out", safeOut], {
        cwd: callerCwd,
        encoding: "utf8",
        stdio: "pipe",
      });
      if (!existsSync(join(safeOut, "plugin.json")) || !existsSync(join(safeOut, "EXTRA_MARKER.txt"))) {
        fail("build-antigravity-pstack.mjs safe custom --out with --extra-overlay did not produce expected outputs");
      }
      for (const [name, markerPath] of Object.entries(markers)) {
        if (name === "pstackExtraSub") continue;
        if (!existsSync(markerPath) || readFileSync(markerPath, "utf8") !== "keep\n") {
          fail(`build-antigravity-pstack.mjs damaged marker ${relative(sandboxTmp, markerPath)} during valid build`);
        }
      }
    } catch (err) {
      fail(`build-antigravity-pstack.mjs valid build in disposable copy failed: ${err.stderr?.toString() || err.message}`);
    }

    // Verify POSIX backslash filenames stay strictly inside --out and never traverse out of the output root.
    if (process.platform !== "win32") {
      const bsOverlay = join(sandboxTmp, "bs-overlay");
      const bsOutParent = join(sandboxTmp, "bs-out-parent");
      const bsOut = join(bsOutParent, "out");
      mkdirSync(bsOverlay, { recursive: true });
      mkdirSync(bsOutParent, { recursive: true });
      writeFileSync(join(bsOverlay, "..\\escaped.txt"), "stay-inside\n");
      writeFileSync(join(bsOverlay, "nested\\..\\..\\also-escaped.txt"), "stay-inside-2\n");
      try {
        execFileSync(process.execPath, [copyBuilder, "--extra-overlay", bsOverlay, "--out", bsOut], {
          cwd: callerCwd,
          encoding: "utf8",
          stdio: "pipe",
        });
        if (existsSync(join(bsOutParent, "escaped.txt")) || existsSync(join(bsOutParent, "also-escaped.txt"))) {
          fail("build-antigravity-pstack.mjs wrote backslash-named file outside --out directory");
        }
        if (
          !existsSync(join(bsOut, "..\\escaped.txt")) ||
          !existsSync(join(bsOut, "nested\\..\\..\\also-escaped.txt"))
        ) {
          fail("build-antigravity-pstack.mjs did not keep backslash-named files inside --out directory");
        }
        execFileSync(process.execPath, [copyBuilder, "--check", "--extra-overlay", bsOverlay, "--out", bsOut], {
          cwd: callerCwd,
          encoding: "utf8",
          stdio: "pipe",
        });
      } catch (err) {
        fail(`build-antigravity-pstack.mjs backslash-filename test failed: ${err.stderr?.toString() || err.message}`);
      }
    }

    // Verify symlinks in input trees, --out under overlay, and --check outputs are rejected without touching existing output.
    const externalSecret = join(sandboxTmp, "EXTERNAL_SECRET.txt");
    const externalDir = join(sandboxTmp, "external-dir");
    mkdirSync(externalDir, { recursive: true });
    writeFileSync(externalSecret, "secret-data\n");
    writeFileSync(join(externalDir, "nested.txt"), "secret-nested\n");

    const symFileOverlay = join(sandboxTmp, "sym-file-overlay");
    mkdirSync(symFileOverlay, { recursive: true });
    symlinkSync(externalSecret, join(symFileOverlay, "leak.txt"));

    const symDirOverlay = join(sandboxTmp, "sym-dir-overlay");
    mkdirSync(symDirOverlay, { recursive: true });
    symlinkSync(externalDir, join(symDirOverlay, "leak-dir"));

    const symDanglingOverlay = join(sandboxTmp, "sym-dangling-overlay");
    mkdirSync(symDanglingOverlay, { recursive: true });
    symlinkSync(join(sandboxTmp, "does-not-exist.txt"), join(symDanglingOverlay, "dangling.txt"));

    const symRootOverlay = join(sandboxTmp, "sym-root-overlay");
    symlinkSync(extraOverlayDir, symRootOverlay);

    const preservedOut = join(sandboxTmp, "preserved-out");
    const preservedMarker = join(preservedOut, "PRESERVED_OUT.txt");
    mkdirSync(preservedOut, { recursive: true });
    writeFileSync(preservedMarker, "keep\n");

    const overlayOutSymlink = join(repoCopy, "overlay", "out-escape-link");
    symlinkSync(preservedOut, overlayOutSymlink);

    const assertRejected = (label, args, expectedErr, extraCheckMarkers = []) => {
      let failed = false;
      let errOutput = "";
      try {
        execFileSync(process.execPath, [copyBuilder, ...args], { cwd: callerCwd, encoding: "utf8", stdio: "pipe" });
      } catch (err) {
        failed = true;
        errOutput = `${err.stderr ?? ""}${err.stdout ?? ""}${err.message ?? ""}`;
      }
      if (!failed) {
        fail(`build-antigravity-pstack.mjs must reject ${label}`);
      } else if (!expectedErr.test(errOutput)) {
        fail(`build-antigravity-pstack.mjs rejected ${label} with unexpected error: ${errOutput.trim()}`);
      }
      for (const m of extraCheckMarkers) {
        if (!existsSync(m) || readFileSync(m, "utf8") !== "keep\n") {
          fail(`build-antigravity-pstack.mjs damaged marker ${relative(sandboxTmp, m)} during ${label}`);
        }
      }
    };

    assertRejected("symlink inside overlay passed as --out", ["--out", overlayOutSymlink], /Refusing to delete unsafe --out directory/, [preservedMarker]);
    unlinkSync(overlayOutSymlink);

    assertRejected("file symlink in --extra-overlay", ["--extra-overlay", symFileOverlay, "--out", preservedOut], /Refusing to follow symlink/, [preservedMarker]);
    assertRejected("directory symlink in --extra-overlay", ["--extra-overlay", symDirOverlay, "--out", preservedOut], /Refusing to follow symlink/, [preservedMarker]);
    assertRejected("dangling symlink in --extra-overlay", ["--extra-overlay", symDanglingOverlay, "--out", preservedOut], /Refusing to follow symlink/, [preservedMarker]);
    assertRejected("symlink root --extra-overlay", ["--extra-overlay", symRootOverlay, "--out", preservedOut], /Refusing to follow symlink/, [preservedMarker]);

    const upstreamSymlink = join(repoCopy, "upstream", "pstack", "LEAK_LINK.txt");
    symlinkSync(externalSecret, upstreamSymlink);
    try {
      assertRejected("file symlink in upstream/pstack", ["--out", preservedOut], /Refusing to follow symlink/, [preservedMarker]);
    } finally {
      unlinkSync(upstreamSymlink);
    }

    if (existsSync(safeOut)) {
      const checkSymlink = join(safeOut, "CHECK_LINK.txt");
      symlinkSync(externalSecret, checkSymlink);
      try {
        assertRejected("symlink inside --out during --check", ["--check", "--extra-overlay", extraOverlayDir, "--out", safeOut], /Refusing to follow symlink/);
      } finally {
        unlinkSync(checkSymlink);
      }
    }

    // Verify file-vs-directory collision in overlay is rejected before touching previous successful output and leaves no temp staging dirs.
    const collideOverlay = join(sandboxTmp, "collide-overlay");
    const atomicParent = join(sandboxTmp, "atomic-parent");
    const atomicOut = join(atomicParent, "out");
    mkdirSync(collideOverlay, { recursive: true });
    mkdirSync(atomicParent, { recursive: true });
    writeFileSync(join(collideOverlay, "profile.txt"), "keep\n");
    try {
      execFileSync(process.execPath, [copyBuilder, "--extra-overlay", collideOverlay, "--out", atomicOut], {
        cwd: callerCwd,
        encoding: "utf8",
        stdio: "pipe",
      });
      if (!existsSync(join(atomicOut, "profile.txt")) || !existsSync(join(atomicOut, "plugin.json"))) {
        fail("build-antigravity-pstack.mjs initial build for collision test did not produce profile.txt and plugin.json");
      }
      mkdirSync(join(collideOverlay, "plugin.json"), { recursive: true });
      writeFileSync(join(collideOverlay, "plugin.json", "conflict.txt"), "boom\n");
      assertRejected(
        "file-vs-directory collision in --extra-overlay",
        ["--extra-overlay", collideOverlay, "--out", atomicOut],
        /Output path conflict:.*"plugin\.json".*"plugin\.json\/conflict\.txt"/,
        [join(atomicOut, "profile.txt")],
      );
      if (!existsSync(join(atomicOut, "plugin.json"))) {
        fail("build-antigravity-pstack.mjs lost previous plugin.json after collision failure");
      }
      const leftoverEntries = readdirSync(atomicParent).filter((n) => n !== "out");
      if (leftoverEntries.length > 0) {
        fail(`build-antigravity-pstack.mjs left temporary staging/backup entries after collision failure: ${leftoverEntries.join(", ")}`);
      }
      assertRejected(
        "file-vs-directory collision during --check",
        ["--check", "--extra-overlay", collideOverlay, "--out", atomicOut],
        /Output path conflict:.*"plugin\.json".*"plugin\.json\/conflict\.txt"/,
      );
    } catch (err) {
      fail(`build-antigravity-pstack.mjs collision/atomic test setup failed: ${err.stderr?.toString() || err.message}`);
    }
  } finally {
    rmSync(sandboxTmp, { recursive: true, force: true });
  }
}

// 8c. Validate sync-upstream workflow safety (privilege separation, no shell injection, valid bash syntax, safe branch updates).
const syncWorkflowPath = join(ROOT, ".github", "workflows", "sync-upstream.yml");
if (!existsSync(syncWorkflowPath)) {
  fail("missing .github/workflows/sync-upstream.yml");
} else {
  const wfText = readFileSync(syncWorkflowPath, "utf8");
  if (/(?:git|git_remote)\s+push\b[^\n]*(?:--force(?![-\w])|-f\b)/.test(wfText)) {
    fail(".github/workflows/sync-upstream.yml must not use unconditional git push --force/-f");
  }
  if (!/^permissions:\s*\{\}\s*$/m.test(wfText)) {
    fail(".github/workflows/sync-upstream.yml must declare top-level permissions: {}");
  }
  const checkoutBlocks = wfText.match(/uses:\s*actions\/checkout@[\s\S]*?(?=\n\s*- name:|\n\s{2}[a-z0-9_-]+:|\s*$)/g) ?? [];
  if (checkoutBlocks.length < 2) {
    fail(".github/workflows/sync-upstream.yml must use separate prepare and publish checkouts");
  }
  for (const blk of checkoutBlocks) {
    if (!/persist-credentials:\s*false/.test(blk)) {
      fail(".github/workflows/sync-upstream.yml checkout step must set persist-credentials: false");
    }
  }
  const prepareSection = wfText.match(/\n  prepare:\n([\s\S]*?)\n  publish:\n/)?.[1] ?? "";
  if (!prepareSection) {
    fail(".github/workflows/sync-upstream.yml must separate read-only prepare and write-scoped publish jobs");
  } else {
    if (/:\s*write\b/.test(prepareSection)) {
      fail(".github/workflows/sync-upstream.yml prepare job must not declare write permissions");
    }
    const buildStep = prepareSection.match(/- name: Rebuild and lint Antigravity plugin[\s\S]*?(?=\n      - name:|$)/)?.[0] ?? "";
    if (!buildStep || buildStep.includes("GH_TOKEN")) {
      fail(".github/workflows/sync-upstream.yml prepare build step must run without GH_TOKEN");
    }
  }
  const publishSection = wfText.match(/\n  publish:\n([\s\S]*)$/)?.[1] ?? "";
  if (!publishSection || !/needs:\s*prepare\b/.test(publishSection)) {
    fail(".github/workflows/sync-upstream.yml publish job must depend on prepare");
  } else {
    const validateStep = publishSection.match(/- name: Validate staged payload[\s\S]*?(?=\n      - name:|$)/)?.[0] ?? "";
    if (!validateStep || validateStep.includes("GH_TOKEN")) {
      fail(".github/workflows/sync-upstream.yml publish payload validation step must run without GH_TOKEN");
    }
  }
  for (const token of [
    "isSymbolicLink()",
    "/^\\d+\\.\\d+\\.\\d+$/",
    "isCrossRepository === false",
    "git merge-base --is-ancestor",
    "create_pr_only",
    "replace_merged_branch",
    "--force-with-lease=refs/heads/${BRANCH}:${EXPECTED_REMOTE_OID}",
    "use_main_builder_if_unmodified",
  ]) {
    if (!wfText.includes(token)) {
      fail(`.github/workflows/sync-upstream.yml missing required safety guard token: ${token}`);
    }
  }
  const runBlocks = [];
  const lines = wfText.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)run:\s*\|[-+]?\s*$/);
    if (!m) {
      const single = lines[i].match(/^\s*run:\s+([^|>\s].*)$/);
      if (single) {
        runBlocks.push({ startLine: i + 1, script: single[1] });
      }
      continue;
    }
    const baseIndent = m[1].length;
    const rawBlock = [];
    let j = i + 1;
    let contentIndent = null;
    while (j < lines.length) {
      const line = lines[j];
      if (line.trim() === "") {
        rawBlock.push("");
        j++;
        continue;
      }
      const indent = line.match(/^(\s*)/)[1].length;
      if (indent <= baseIndent) break;
      if (contentIndent === null) contentIndent = indent;
      rawBlock.push(line.slice(Math.min(contentIndent, indent)));
      j++;
    }
    runBlocks.push({ startLine: i + 1, script: rawBlock.join("\n") });
    i = j - 1;
  }
  if (runBlocks.length === 0) {
    fail(".github/workflows/sync-upstream.yml contains no parsed run blocks");
  }
  for (const { startLine, script } of runBlocks) {
    if (script.includes("${{")) {
      fail(`.github/workflows/sync-upstream.yml run block at line ${startLine} directly interpolates GitHub Actions expression \${{ ... }}; pass values via env instead`);
    }
    try {
      execFileSync("bash", ["-n"], { input: script, stdio: ["pipe", "pipe", "pipe"] });
    } catch (err) {
      fail(`.github/workflows/sync-upstream.yml run block at line ${startLine} failed bash -n: ${err.stderr?.toString() ?? err.message}`);
    }
  }
}

const syncScriptPath = join(ROOT, "scripts", "sync-upstream.sh");
if (existsSync(syncScriptPath)) {
  try {
    execFileSync("bash", ["-n", syncScriptPath], { stdio: "pipe" });
  } catch (err) {
    fail(`scripts/sync-upstream.sh failed bash -n: ${err.stderr?.toString() ?? err.message}`);
  }
}

// 9. Optional Antigravity CLI strict validation.
if (process.argv.includes("--with-agy")) {
  try {
    execFileSync("agy", ["plugin", "validate", PLUGIN, "--strict"], { stdio: "inherit" });
  } catch (err) {
    fail(`agy plugin validate ./pstack --strict failed: ${err.message}`);
  }
}

if (failures.length > 0) {
  for (const f of failures) console.error(`LINT FAIL: ${f}`);
  process.exit(1);
}

console.log(
  `LINT PASS (${scanTargets.length} files scanned, ${allSkillDirs.length} skills [${visibleCount} visible / ${hiddenCount} hidden], ${agentFiles.length} agents, 1 hook smoke-tested, 0 leaks).`,
);
