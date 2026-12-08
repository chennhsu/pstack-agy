#!/usr/bin/env node
// Deterministic generator: upstream/pstack + overlay (+ optional --extra-overlay) -> pstack/ (Antigravity plugin)
// Modeled after cursor/plugins/scripts/generate-pstack-harness-trees.mjs with zero npm dependencies.
//
// Usage:
//   node scripts/build-antigravity-pstack.mjs [--check] [--extra-overlay <dir>] [--out <dir>] [--default-code-seat <text>]

import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const UPSTREAM = join(ROOT, "upstream", "pstack");
const OVERLAY = join(ROOT, "overlay");
const ADAPTER = "docs/harness/antigravity.md";
const UPSTREAM_GITHUB = "https://github.com/cursor/plugins";
const COMMAND = "node scripts/build-antigravity-pstack.mjs";
const HIDDEN_SKILLS = new Set(["make-bot-ui"]);

function requireArgValue(argv, nextIndex, flag) {
  const value = argv[nextIndex];
  if (!value || value.trim() === "" || value.startsWith("--")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function canonicalPath(p) {
  const abs = resolve(p);
  if (existsSync(abs)) return realpathSync(abs);
  const parent = dirname(abs);
  return parent === abs ? abs : join(canonicalPath(parent), basename(abs));
}

function canonicalTargetLocation(p) {
  const abs = resolve(p);
  const parent = dirname(abs);
  return parent === abs ? abs : join(canonicalPath(parent), basename(abs));
}

function isSameOrAncestor(candidate, target) {
  const rel = relative(candidate, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function isStrictlyInside(parentDir, targetPath) {
  const rel = relative(parentDir, targetPath);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function pathsOverlap(a, b) {
  return isSameOrAncestor(a, b) || isSameOrAncestor(b, a);
}

function assertSafeOutDir(outDir, extraOverlay = null) {
  const candidates = [canonicalPath(outDir), canonicalTargetLocation(outDir)];
  const repoRoot = canonicalPath(ROOT);
  for (const target of candidates) {
    if (isSameOrAncestor(target, repoRoot)) {
      throw new Error(`Refusing to delete unsafe --out directory: ${outDir}`);
    }
  }

  const protectedSourceDirs = [
    join(ROOT, "upstream"),
    UPSTREAM,
    OVERLAY,
    join(ROOT, "scripts"),
    join(ROOT, ".git"),
    join(ROOT, ".github"),
  ];
  if (extraOverlay) {
    protectedSourceDirs.push(extraOverlay);
  }
  const protectedPaths = protectedSourceDirs.flatMap((p) => [canonicalPath(p), canonicalTargetLocation(p)]);
  for (const target of candidates) {
    for (const protectedPath of protectedPaths) {
      if (pathsOverlap(target, protectedPath)) {
        throw new Error(`Refusing to delete unsafe --out directory: ${outDir}`);
      }
    }
  }
}

function resolveOutputTargets(outDir, files) {
  const outRoot = canonicalTargetLocation(outDir);
  const targets = [];
  const fileSet = new Set();
  const parentDirs = new Map();
  for (const [rel, entry] of files) {
    if (!rel || typeof rel !== "string" || rel.includes("\0") || isAbsolute(rel) || posix.isAbsolute(rel)) {
      throw new Error(`Refusing to write unsafe output path outside ${outDir}: ${rel}`);
    }
    const segments = rel.split("/");
    if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
      throw new Error(`Refusing to write unsafe output path outside ${outDir}: ${rel}`);
    }
    if (sep !== "/" && segments.some((seg) => seg.includes(sep))) {
      throw new Error(`Refusing to write unsafe output path outside ${outDir}: ${rel}`);
    }
    const dest = resolve(outRoot, ...segments);
    if (!isStrictlyInside(outRoot, dest)) {
      throw new Error(`Refusing to write unsafe output path outside ${outDir}: ${rel}`);
    }
    fileSet.add(rel);
    for (let i = 1; i < segments.length; i++) {
      const dirPrefix = segments.slice(0, i).join("/");
      if (!parentDirs.has(dirPrefix)) {
        parentDirs.set(dirPrefix, rel);
      }
    }
    targets.push({ rel, segments, dest, entry });
  }
  for (const [dirPrefix, descendantRel] of parentDirs) {
    if (fileSet.has(dirPrefix)) {
      throw new Error(`Output path conflict: file "${dirPrefix}" collides with parent directory of "${descendantRel}"`);
    }
  }
  return { outRoot, targets };
}

function parseArgs(argv) {
  const opts = {
    check: false,
    extraOverlay: null,
    outDir: join(ROOT, "pstack"),
    defaultCodeSeat: "your configured role model in `~/.gemini/config/pstack-models.md`",
    keepUpstreamVisibility: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check") {
      opts.check = true;
    } else if (arg === "--extra-overlay") {
      opts.extraOverlay = resolve(requireArgValue(argv, ++i, arg));
    } else if (arg === "--out") {
      opts.outDir = resolve(requireArgValue(argv, ++i, arg));
    } else if (arg === "--default-code-seat") {
      opts.defaultCodeSeat = requireArgValue(argv, ++i, arg);
    } else if (arg === "--keep-upstream-visibility") {
      opts.keepUpstreamVisibility = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

const OPTS = parseArgs(process.argv.slice(2));
if (!OPTS.check) {
  assertSafeOutDir(OPTS.outDir, OPTS.extraOverlay);
}

const EXCLUDED_TOP_LEVEL = new Set([
  ".cursor-plugin",
  ".gitignore",
  "automations",
]);
const EXCLUDED_PATHS = new Set([
  "docs/harness/claude-code.md",
]);

const REWRITE_EXEMPT = new Set([
  ADAPTER,
  "rules/pstack-models.md",
  "skills/setup-pstack/SKILL.md",
  "README.md",
]);

const ADAPTER_WRAP_EXEMPT = new Set([
  "setup-pstack",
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
]);

const LINK_RE = /\]\(([^)\s]+)\)/g;
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Every Cursor-specific token remaining after mechanical rewrites must have an explicit row in docs/harness/antigravity.md.
const TERMS = [
  { key: "`Task`", re: /`Task`|\bTask (tool|subagent|call)/ },
  { key: "`AskQuestion`", re: /AskQuestion/ },
  { key: "todolist", re: /\btodo ?list\b/i },
  { key: "generalPurpose", re: /generalPurpose/ },
  { key: "poteto-agent", re: /poteto-agent/ },
  { key: "comment-sicko", re: /comment-sicko/ },
  { key: "`readonly: true`", re: /readonly: (true|false)|readonly\/Ask/ },
  { key: "`environment: \"cloud\"`", re: /environment: "(cloud|local)"/ },
  { key: "cloud_base_branch", re: /cloud_base_branch/ },
  { key: "`run_in_background: true`", re: /run_in_background/ },
  { key: "`resume`", re: /`resume`/ },
  { key: "`file_attachments`", re: /file_attachments/ },
  { key: "`claude-`", re: /\bclaude-[a-z]+-\d/ },
  { key: "`gemini-`", re: /\bgemini-\d/ },
  { key: "`grok-`", re: /\bgrok-\d/ },
  { key: "`gpt-`", re: /\bgpt-\d/ },
  { key: "`inherit-parent`", re: /inherit-parent/ },
  { key: "`pstack-models.mdc`", re: /pstack-models\.mdc/ },
  { key: "`.cursor/skills/`", re: /\.cursor\/skills/ },
  { key: "`~/.cursor/plugins/`", re: /\.cursor\/plugins|\.cursor-plugin/ },
  { key: "`.cursor/rules/*.mdc`", re: /\.cursor\/rules|always-applied rule/ },
  { key: "`agent-transcripts`", re: /agent-transcripts|\.cursor\/projects/ },
  { key: "`.cursor/worktrees/`", re: /\.cursor\/worktrees/ },
  { key: "`/loop`", re: /`\/loop`/ },
  { key: "Cursor-only features", re: /Bugbot|Cursor [Aa]utomation|cursor\.(sh|com)\/automations|[Cc]loud [Aa]gent|built-in PR tool|cursor-team-kit|control-ui|control-cli/ },
];
const ROUTE_KEY = "Run another pstack skill";

function walk(dir) {
  let rootStat;
  try {
    rootStat = lstatSync(dir);
  } catch (err) {
    if (err?.code === "ENOENT") return [];
    throw err;
  }
  if (rootStat.isSymbolicLink()) {
    throw new Error(`Refusing to follow symlink directory: ${dir}`);
  }
  if (!rootStat.isDirectory()) {
    throw new Error(`Expected directory: ${dir}`);
  }
  const visit = (currentDir) =>
    readdirSync(currentDir)
      .sort()
      .flatMap((name) => {
        if (name === ".DS_Store" || name === ".git" || name === "node_modules") return [];
        const full = join(currentDir, name);
        const st = lstatSync(full);
        if (st.isSymbolicLink()) {
          throw new Error(`Refusing to follow symlink: ${full}`);
        }
        if (st.isDirectory()) return visit(full);
        if (!st.isFile()) {
          throw new Error(`Refusing to read non-regular file: ${full}`);
        }
        return [full];
      });
  return visit(dir);
}

function readEntry(fullPath) {
  const st = lstatSync(fullPath);
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing to follow symlink: ${fullPath}`);
  }
  if (!st.isFile()) {
    throw new Error(`Refusing to read non-regular file: ${fullPath}`);
  }
  return {
    bytes: readFileSync(fullPath),
    executable: (st.mode & 0o111) !== 0,
  };
}

function toPosix(p) {
  return sep === "/" ? p : p.split(sep).join("/");
}

function stripFencedCode(md) {
  let out = "";
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  for (const line of md.split("\n")) {
    const m = line.match(/^\s*(`{3,}|~{3,})/);
    if (m) {
      const ch = m[1][0];
      const len = m[1].length;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
        fenceLen = len;
      } else if (ch === fenceChar && len >= fenceLen) {
        inFence = false;
      }
      out += "\n";
      continue;
    }
    out += (inFence ? "" : line) + "\n";
  }
  return out;
}

// Deterministic, context-safe mechanical rewrites from Cursor names to Antigravity equivalents.
function applyMechanicalRewrites(relPath, text) {
  if (REWRITE_EXEMPT.has(relPath)) return text;
  let out = text;

  // 1. Rename /swarm skill to /pstack-swarm (collides with Antigravity built-in /swarm).
  if (relPath === "skills/pstack-swarm/SKILL.md") {
    out = out.replace(/^name:\s*swarm\s*$/m, "name: pstack-swarm");
    out = out.replace(/`swarm workers`/g, "`pstack-swarm workers`");
  }
  out = out.replace(/(\.\.\/|\.\/|skills\/)swarm(\/|(?=\)))/g, "$1pstack-swarm$2");
  out = out.replace(/(^|[\s`("'])\/swarm(?=$|[\s`.,;:)?"'])/gm, "$1/pstack-swarm");
  out = out.replace(/the \*\*swarm\*\* skill/g, "the **pstack-swarm** skill");
  out = out.replace(/Fan-out → \*\*swarm\*\*/g, "Fan-out → **pstack-swarm**");
  out = out.replace(/Routed workflow skills \(`interrogate`, `swarm`\)/g, "Routed workflow skills (`interrogate`, `pstack-swarm`)");
  out = out.replace(/`arena`, `swarm`, `interrogate`/g, "`arena`, `pstack-swarm`, `interrogate`");
  out = out.replace(/`arena`, `interrogate`, `swarm`/g, "`arena`, `interrogate`, `pstack-swarm`");
  out = out.replace(/read `swarm workers`/g, "read `pstack-swarm workers`");

  // 2. Exact 1:1 tool, path, and config file rewrites.
  out = out.replace(/`AskQuestion`|\bAskQuestion\b/g, "`ask_question`");
  out = out.replace(/~\/\.cursor\/rules\/pstack-models\.mdc/g, "~/.gemini/config/pstack-models.md");
  out = out.replace(/`pstack-models\.mdc`/g, "`pstack-models.md`");
  out = out.replace(/~\/\.cursor\/skills\//g, "~/.gemini/config/skills/");
  out = out.replace(/\.cursor\/skills\//g, ".agents/skills/");
  out = out.replace(/~\/\.cursor\/plugins\//g, "~/.gemini/config/plugins/");
  out = out.replace(/\.cursor-plugin\/plugin\.json/g, "plugin.json");
  out = out.replace(/\.cursor\/worktrees\//g, "~/.gemini/antigravity/worktrees/");

  // 3. Unambiguous subagent calls.
  out = out.replace(
    /Spawn `Task` with `subagent_type: "comment-sicko"`/g,
    'Spawn `invoke_subagent(TypeName: "comment-sicko")`',
  );
  out = out.replace(
    /Spawn one Task subagent with `subagent_type: generalPurpose` and `readonly: true`/g,
    'Spawn one read-only subagent with `invoke_subagent(TypeName: "research")`',
  );

  // 4. Built-in skill & loop rewrites.
  out = out.replace(
    /Use the \*\*create-skill\*\* skill \(Cursor's built-in for authoring SKILL\.md files\)\./g,
    "Use Antigravity's built-in **agy-customizations** skill (and **plugin** skill when shipping a plugin) for authoring SKILL.md files.",
  );
  out = out.replace(/A `create-skill`-style/g, "An `agy-customizations`-style");
  out = out.replace(/Cursor's built-in `create-skill` skill/g, "Antigravity's built-in `agy-customizations` skill");
  out = out.replace(/Cursor's built-in `create-skill`/g, "Antigravity's built-in `agy-customizations`");
  out = out.replace(/`create-skill`/g, "`agy-customizations`");
  out = out.replace(/\bcreate-skill\b/g, "agy-customizations");
  out = out.replace(
    /^- `\/loop` is Cursor's built-in wake mechanism, not a pstack skill\./gm,
    "- The `schedule` tool is Antigravity's built-in wake mechanism, not a pstack skill.",
  );
  out = out.replace(/Cursor's `\/loop` command/g, "Antigravity's `schedule` tool");
  out = out.replace(/\| `\/loop` needs /g, "| The `schedule` tool needs ");
  out = out.replace(/Give `\/loop` /g, "Give the `schedule` tool ");
  out = out.replace(/gives `\/loop` /g, "gives the `schedule` tool ");
  out = out.replace(/give `\/loop` /g, "give the `schedule` tool ");
  out = out.replace(/`\/loop` per component/g, "Loop each component with the `schedule` tool");
  out = out.replace(/`\/loop`/g, "the `schedule` tool");
  out = out.replace(/ \/loop until done\./g, " use the schedule tool to recheck until done.");

  // 5. Transcript path guidance (Antigravity stores one folder per conversation; filter by project metadata first).
  out = out.replace(
    /Transcripts live at `~\/\.cursor\/projects\/<slug>\/agent-transcripts\/<uuid>\/<uuid>\.jsonl`, where `<slug>` is the workspace path with the leading slash dropped and each "\/" turned into "-" \(so `\/Users\/you\/proj` becomes `Users-you-proj`\)\. Every line is one chat message\./g,
    "Transcripts live at `${ANTIGRAVITY_APP_DATA_DIR:-~/.gemini/antigravity}/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (and `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` for CLI sessions), one folder per conversation with no workspace header inside the file. Never scan global `brain/` transcripts with `grep` over message bodies (substring matches pull in prefix-colliding workspaces and unrelated chats that merely mention this path). Filter conversation IDs by project metadata first using Antigravity's `ConversationService/ListConversations` endpoint (`product.v1.ConversationService` on Desktop, `jetski.product.v1.ConversationService` on Antigravity CLI; check the active host's built-in `conversations` skill if different) with a non-empty `projectId: \"$ANTIGRAVITY_PROJECT_ID\"` (`: \"${ANTIGRAVITY_LS_ADDRESS:?missing ANTIGRAVITY_LS_ADDRESS}\" \"${ANTIGRAVITY_CSRF_TOKEN:?missing ANTIGRAVITY_CSRF_TOKEN}\" \"${ANTIGRAVITY_PROJECT_ID:?missing ANTIGRAVITY_PROJECT_ID}\" && case \"${ANTIGRAVITY_APP_DATA_DIR:-}:${ANTIGRAVITY_AGENTAPI_EXE:-}\" in *antigravity-cli*) SVC=jetski.product.v1.ConversationService;; *) SVC=product.v1.ConversationService;; esac && curl --noproxy '*' -fsS -X POST \"http://$ANTIGRAVITY_LS_ADDRESS/$SVC/ListConversations\" -H \"Content-Type: application/json\" -H \"Connect-Protocol-Version: 1\" -H \"x-antigravity-csrf-token: $ANTIGRAVITY_CSRF_TOKEN\" -d '{\"pageSize\": 100, \"projectId\": \"'\"$ANTIGRAVITY_PROJECT_ID\"'\"}'`, paging via `nextPageToken`, and rerunning only that call outside the sandbox if the localhost port is blocked; note `ListConversations` omits agent-started child conversations unless `parentConversationId` is also set alongside `projectId: \"$ANTIGRAVITY_PROJECT_ID\"`, and always verify `metadata.projectId` matches `$ANTIGRAVITY_PROJECT_ID`), then read only the matching IDs' `transcript.jsonl` files. If `ANTIGRAVITY_PROJECT_ID` or `ConversationService` is unavailable, tell the user project-metadata filtering could not run and ask before scanning transcripts outside this session. Every line is one chat message.",
  );
  if (relPath === "skills/poteto-mode/playbooks/eval.md") {
    out = out.replace(
      /Read each candidate's local transcript under the active workspace's `agent-transcripts\/` directory \(the system prompt names this path\)\. Do not glob across `~\/\.cursor\/projects\/\*\/`\./,
      "Read each candidate's local transcript at `${ANTIGRAVITY_APP_DATA_DIR:-~/.gemini/antigravity}/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (or `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` on CLI). Save each candidate's `conversationId` when launching it in step 4, or query `ListConversations` with `\"parentConversationId\": \"$ANTIGRAVITY_CONVERSATION_ID\"` and `\"projectId\": \"$ANTIGRAVITY_PROJECT_ID\"` (because `ListConversations` omits agent-started child conversations unless `parentConversationId` is set), confirm each candidate's `metadata.projectId` matches `$ANTIGRAVITY_PROJECT_ID` via `GetConversation` when needed, and map each transcript back to its sanitized candidate label. Do not read chats outside these project-verified candidate conversation IDs.",
    );
  }
  out = out.replace(
    /Don't glob across `~\/\.cursor\/projects\/\*\/`([.,])/g,
    "Don't read chats outside this project's `ListConversations` conversation IDs (filter by `projectId: \"$ANTIGRAVITY_PROJECT_ID\"`, and for agent-started child sessions pass both `parentConversationId` and `projectId: \"$ANTIGRAVITY_PROJECT_ID\"` and verify `metadata.projectId` matches `$ANTIGRAVITY_PROJECT_ID`)$1",
  );
  out = out.replace(
    /Do not glob across `~\/\.cursor\/projects\/\*\/`([.,])/g,
    "Do not read chats outside this project's `ListConversations` conversation IDs (filter by `projectId: \"$ANTIGRAVITY_PROJECT_ID\"`, and for agent-started child sessions pass both `parentConversationId` and `projectId: \"$ANTIGRAVITY_PROJECT_ID\"` and verify `metadata.projectId` matches `$ANTIGRAVITY_PROJECT_ID`)$1",
  );

  // 6. Code playbook default seat phrase (configurable for local profiles via --default-code-seat).
  out = out.replace(
    /\(default `claude-opus-5-5-xhigh-fast`\)/g,
    `(default ${OPTS.defaultCodeSeat})`,
  );

  // 7. Replace Cursor / Claude Code install & help sections with Antigravity hybrid equivalents.
  if (relPath === "docs/guide/01-setup.md") {
    out = out.replace(
      /## Install the plugin[\s\S]*?The \[Claude Code adapter\]\(\.\.\/harness\/claude-code\.md\) covers the other differences\./,
      [
        "## Install the plugin",
        "",
        "In a terminal, clone this Antigravity hybrid repository and install the plugin:",
        "",
        "```bash",
        "git clone https://github.com/chennhsu/pstack-agy.git",
        "cd pstack-agy",
        "./scripts/install-local.sh",
        "agy plugin list",
        "```",
        "",
        "Antigravity does not prefix plugin commands, so each command in this guide keeps its plain name (such as `/setup-pstack`, `/poteto-mode`, and `/thermos`, with `/swarm` renamed to `/pstack-swarm`). `/setup-pstack` writes your model choices and `session hook` preference to `~/.gemini/config/pstack-models.md` outside the plugin folder so updates preserve your settings. The [Antigravity adapter](../harness/antigravity.md) covers every Cursor-to-Antigravity mapping.",
      ].join("\n"),
    );
    out = out.replace(
      /The defaults are the same as the `large` budget\. Code, prose, and judgment run on Opus 5\.5 at `xhigh` reasoning, and the review panels and swarm workers run at `high`\. No role runs above `xhigh`\. Outside a review panel, Fable 5\.2 runs only when you name it for a task or after two Opus 5\.5 runs of the same brief fail their check\. `medium` lowers each role one level and `small` lowers it two, and both spend fewer tokens\./,
      "Out of the box, single-seat and panel roles default to `inherit-parent` and `arena cross-judge pool` defaults to `auto-other-vendor`, so the plugin works on any Antigravity account before you run `/setup-pstack`. When you pick models in `/setup-pstack`, the `large` budget keeps single-seat roles and Gemini panel seats at `xhigh` and `pstack-swarm workers` / non-Gemini panel seats at `high` (no role runs above `xhigh`). `medium` lowers each role one level and `small` lowers it two, and both spend fewer tokens.",
    );
    out = out.replace(
      /Setup also configures `swarm workers`, the default model for every `\/pstack-swarm` worker/,
      "Setup also configures `pstack-swarm workers`, the default model for every `/pstack-swarm` worker",
    );
    out = out.replace(
      /From here you can type normal follow-ups\. To keep `\/poteto-mode` on for the whole chat, pick it from the `\/` menu with Option\+Enter \(Mac\) or Alt\+Enter \(Windows\) instead of Enter\. That makes it a \[Custom Mode\]\(https:\/\/cursor\.com\/docs\/skills#using-a-skill-as-a-custom-mode\), which stays in context on every turn until you exit it\. Custom Modes are available in the Agents Window and the CLI\. Plain Enter attaches the skill to one message, and it fades as the chat moves on\./,
      "From here you can type normal follow-ups. In this Antigravity hybrid build, the `SessionStart` hook injects `/poteto-mode` routing automatically at the start of every new session for multi-file, design, and debugging tasks (disable anytime with `session hook: off` in `~/.gemini/config/pstack-models.md` or `PSTACK_SESSION_HOOK=off`). If the hook is off, start each new task with `/poteto-mode`.",
    );
  }
  if (relPath === "docs/guide/05-build-and-clean.md") {
    out = out.replace(
      /`\/deslop` ships in the `cursor-team-kit` plugin, not in pstack\./,
      "In this Antigravity hybrid build, [`/deslop`](../../skills/deslop/SKILL.md) is bundled directly in the plugin.",
    );
  }
  if (relPath === "skills/poteto-help/SKILL.md") {
    out = out.replace(
      /Read \[`poteto-mode`\]\(\.\.\/poteto-mode\/SKILL\.md\), do the work under it, and mention once that a Custom Mode keeps it on\./,
      "Read [`poteto-mode`](../poteto-mode/SKILL.md) and do the work under it (noting once that the `SessionStart` hook auto-routes non-trivial tasks unless disabled via `session hook: off`).",
    );
    out = out.replace(
      /so give the user the file's public copy: `https:\/\/github\.com\/cursor\/plugins\/blob\/main\/pstack\/` followed by its path\./,
      "so give the user the file's public copy: `https://github.com/chennhsu/pstack-agy/blob/main/pstack/` followed by its path (or `https://github.com/cursor/plugins/blob/main/pstack/` when they specifically ask for the upstream reference).",
    );
    out = out.replace(
      /1\. Install with `\/add-plugin pstack` in chat, or from Customize in the sidebar\./,
      "1. Clone `pstack-agy` and run `./scripts/install-local.sh` (or run `agy plugin install ./pstack`).",
    );
    out = out.replace(
      /Installing changes nothing until the user invokes a skill\. Only `\/setup-pstack` loads from the user's words\./,
      "In this Antigravity hybrid build, the `SessionStart` hook auto-routes non-trivial tasks into `/poteto-mode` (disable anytime with `session hook: off` in `~/.gemini/config/pstack-models.md` or `PSTACK_SESSION_HOOK=off`), and all {{VISIBLE_SKILL_COUNT}} workflow skills are model-discoverable while the {{HIDDEN_PRINCIPLE_SKILL_COUNT}} leaf `principle-*` skills stay hidden.",
    );
    out = out.replace(
      /pstack is built for Cursor, and it also installs in Claude Code[\s\S]*?skipped with a one-line note\./,
      "pstack is built for Cursor, and this hybrid copy is ported to Antigravity. Here each command keeps its plain name, such as `/poteto-mode`, `/pstack-swarm`, or `/thermos`. The [Antigravity adapter](../../docs/harness/antigravity.md) maps every remaining Cursor name, and any step that needs a Cursor-only feature (such as Bugbot or Cursor Automations) is skipped with a one-line note (`Skipped in Antigravity: <step>. <reason>.`).",
    );
    out = out.replace(
      /Other tools can read the skills, because they use the Agent Skills format\.[^\n]*/,
      "Other tools can read the skills, because they use the Agent Skills format. Workflow skills rely on Antigravity's built-in `swarm`, `invoke_subagent`, and `schedule` tools (or Cursor's equivalents upstream), so those parts may not work outside Antigravity or Cursor.",
    );
    out = out.replace(
      /Whether `\/poteto-mode` stays on depends on how the user starts it:[\s\S]*?spawn it with `subagent_type: "poteto-agent"`\./,
      [
        "In this Antigravity hybrid build, how `/poteto-mode` activates depends on the `SessionStart` hook:",
        "",
        "- With `session hook: on` (default), every new session automatically routes multi-file, design, and debugging tasks through `/poteto-mode`, while trivial single-file edits stay lightweight.",
        "- With `session hook: off` (or `PSTACK_SESSION_HOOK=off`), start each task explicitly with `/poteto-mode`.",
        "",
        "Mid-chat, \"new task\" makes the mode match a fresh playbook. `/poteto-mode` already uses `poteto-agent` for the subagents its playbook steps spawn. To get the same style from a subagent of your own, spawn it with `invoke_subagent(TypeName: \"poteto-agent\", ...)`.",
      ].join("\n"),
    );
    out = out.replace(
      /\| Run parallel checks over slices, or race workers, as cloud agents \| \[`\/pstack-swarm`\]\(\.\.\/pstack-swarm\/SKILL\.md\) \|/,
      "| Run parallel checks over slices, or race workers, using built-in `swarm` workers | [`/pstack-swarm`](../pstack-swarm/SKILL.md) |",
    );
    out = out.replace(
      /\| Find their way around pstack \| `\/poteto-help` \|/,
      [
        "| Shepherd an open PR to a green, mergeable state (standalone outside poteto-mode) | [`/babysit`](../babysit/SKILL.md) |",
        "| Strip AI-generated code slop from a branch diff | [`/deslop`](../deslop/SKILL.md) |",
        "| Diagnose failing PR checks and push focused fixes | [`/fix-ci`](../fix-ci/SKILL.md) |",
        "| Resolve git merge conflicts non-interactively and re-verify | [`/fix-merge-conflicts`](../fix-merge-conflicts/SKILL.md) |",
        "| Fetch and prioritize review comments from the active PR | [`/get-pr-comments`](../get-pr-comments/SKILL.md) |",
        "| Tidy commits, PR descriptions, and reviewer guidance without changing behavior | [`/make-pr-easy-to-review`](../make-pr-easy-to-review/SKILL.md) |",
        "| Run both thermo-nuclear security/bug and code-quality audits in parallel | [`/thermos`](../thermos/SKILL.md) |",
        "| Deep diff-scoped security, bug, breaking-change, and devex audit | [`/thermo-nuclear-review`](../thermo-nuclear-review/SKILL.md) |",
        "| Strict maintainability, abstraction, 1k-line, and code-judo audit | [`/thermo-nuclear-code-quality-review`](../thermo-nuclear-code-quality-review/SKILL.md) |",
        "| Summarize authored git commits over a time window into a concise update | [`/what-did-i-get-done`](../what-did-i-get-done/SKILL.md) |",
        "| Find their way around pstack | `/poteto-help` |",
      ].join("\n"),
    );
    out = out.replace(
      /Not in pstack:\n\n- `\/deslop`, `control-cli`, and `control-ui` ship in the `cursor-team-kit` plugin\.\n- .*?\n- pstack has no `\/orchestrate` skill\./,
      [
        "Not in pstack:",
        "",
        "- `control-cli` and `control-ui` are Cursor-only (`cursor-team-kit`); in Antigravity, use `run_command` for CLI verification and `invoke_subagent(TypeName: \"browser\", Model: \"flash\")` for UI verification. (`/deslop` and the other PR/thermo-nuclear skills are bundled directly in this hybrid plugin.)",
        "- The `schedule` tool, `agy-customizations`, and `automation` are Antigravity built-ins, not pstack skills.",
        "- pstack has no `/orchestrate` skill.",
      ].join("\n"),
    );
    out = out.replace(
      /Without `\/poteto-mode`, a phrase such as "babysit this pr" can start Cursor's own skill for the same job instead\./,
      "Without `/poteto-mode`, a phrase such as \"babysit this pr\" can invoke the bundled standalone [`/babysit`](../babysit/SKILL.md) skill directly.",
    );
    out = out.replace(
      /Cursor's Plan Mode works alongside it\./,
      "Antigravity's plan mode (`agy --mode plan`) works alongside it.",
    );
    out = out.replace(
      /\| The mode stopped applying after a few turns \| It was started with Enter\. Start it as a Custom Mode, or start each task with `\/poteto-mode`\. \|/,
      "| The mode stopped applying after a few turns | Re-anchor with `/poteto-mode`, or ensure `session hook: on` in `~/.gemini/config/pstack-models.md` so new sessions auto-route. |",
    );
    out = out.replace(
      /\| A skill didn't load on its own \| Only `\/setup-pstack` loads from the user's words\. The others load when the user types them or when `\/poteto-mode` runs them, and it doesn't run every skill\. \|/,
      "| A skill didn't load on its own | All {{VISIBLE_SKILL_COUNT}} workflow skills are model-discoverable and the `SessionStart` hook auto-routes non-trivial work into `/poteto-mode`; the {{HIDDEN_PRINCIPLE_SKILL_COUNT}} leaf `principle-*` skills stay hidden on purpose. Invoke any skill explicitly with `/<name>`, or check whether `session hook: off` or `PSTACK_SESSION_HOOK=off` disabled auto-routing. |",
    );
    out = out.replace(
      /\| Parallel agents overwrote each other \| Give each agent its own worktree, or run them as cloud agents, which each get their own machine\. \|/,
      "| Parallel agents overwrote each other | Give each agent its own worktree, or launch built-in `swarm` / `invoke_subagent` workers with `workspace: \"share\"` or `workspace: \"branch\"`. |",
    );
  }

  return out;
}

function resolveUpstreamRel(fromRel, href) {
  const target = href.replace(/[#?].*/, "");
  if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined;
  const normalizedFrom = fromRel.replace(/^skills\/pstack-swarm\//, "skills/swarm/");
  const resolved = posix.join(posix.dirname(normalizedFrom), target).replace(/\/$/, "");
  if (!resolved || resolved.startsWith("..")) return undefined;
  const candidate = resolve(UPSTREAM, ...resolved.split("/"));
  if (!isStrictlyInside(UPSTREAM, candidate)) return undefined;
  try {
    const st = lstatSync(candidate);
    if (st.isSymbolicLink()) return undefined;
    return { rel: resolved, isDir: st.isDirectory() };
  } catch {
    return undefined;
  }
}

function hasPath(files, rel) {
  return files.has(rel) || [...files.keys()].some((k) => k.startsWith(`${rel}/`));
}

function buildTree() {
  let upstreamStat;
  try {
    upstreamStat = lstatSync(UPSTREAM);
  } catch (err) {
    if (err?.code === "ENOENT") {
      throw new Error(`Missing upstream directory: ${UPSTREAM}`);
    }
    throw err;
  }
  if (upstreamStat.isSymbolicLink()) {
    throw new Error(`Refusing to follow symlink directory: ${UPSTREAM}`);
  }
  if (!upstreamStat.isDirectory()) {
    throw new Error(`Upstream path is not a directory: ${UPSTREAM}`);
  }

  const files = new Map();
  const overlayFiles = new Set();
  const extraOverlayFiles = new Set();

  // 1. Copy canonical upstream files, excluding Cursor-only directories and applying mechanical Antigravity rewrites.
  for (const full of walk(UPSTREAM)) {
    const rawRel = toPosix(relative(UPSTREAM, full));
    const top = rawRel.split("/")[0];
    if (EXCLUDED_TOP_LEVEL.has(top) || EXCLUDED_PATHS.has(rawRel)) continue;

    const rel = rawRel.startsWith("skills/swarm/")
      ? `skills/pstack-swarm/${rawRel.slice("skills/swarm/".length)}`
      : rawRel;

    const entry = readEntry(full);
    if (rel.endsWith(".md")) {
      const rewritten = applyMechanicalRewrites(rel, entry.bytes.toString("utf8"));
      entry.bytes = Buffer.from(rewritten, "utf8");
    }
    files.set(rel, entry);
  }

  // 2. Apply unified Antigravity hybrid overlay files on top.
  //    overlay/plugin.manifest.json maps to pstack/plugin.json so `overlay/` does not
  //    look like a second plugin to `agy plugin install <repo-url>`.
  for (const full of walk(OVERLAY)) {
    const rawRel = toPosix(relative(OVERLAY, full));
    if (rawRel === "plugin.json") {
      throw new Error("overlay/plugin.json must not exist; edit overlay/plugin.manifest.json instead");
    }
    const rel = rawRel === "plugin.manifest.json" ? "plugin.json" : rawRel;
    const entry = readEntry(full);
    if (rel.endsWith(".sh")) entry.executable = true;
    files.set(rel, entry);
    overlayFiles.add(rel);
  }

  // 3. Apply optional user/local --extra-overlay files on top.
  if (OPTS.extraOverlay) {
    let extraStat;
    try {
      extraStat = lstatSync(OPTS.extraOverlay);
    } catch (err) {
      if (err?.code === "ENOENT") {
        throw new Error(`Extra overlay directory does not exist: ${OPTS.extraOverlay}`);
      }
      throw err;
    }
    if (extraStat.isSymbolicLink()) {
      throw new Error(`Refusing to follow symlink directory: ${OPTS.extraOverlay}`);
    }
    if (!extraStat.isDirectory()) {
      throw new Error(`Extra overlay path is not a directory: ${OPTS.extraOverlay}`);
    }
    for (const full of walk(OPTS.extraOverlay)) {
      const rel = toPosix(relative(OPTS.extraOverlay, full));
      const entry = readEntry(full);
      if (rel.endsWith(".sh")) entry.executable = true;
      files.set(rel, entry);
      extraOverlayFiles.add(rel);
    }
  }

  // 3b. Hybrid skill visibility: keep principle-* leaves and unsupported Cursor-only skills hidden,
  //     expose all other upstream workflow skills so Antigravity can match or route them cleanly.
  //     Overlay-authored skills keep their own explicit frontmatter visibility.
  if (!OPTS.keepUpstreamVisibility) {
    for (const [path, entry] of files) {
      const m = path.match(/^skills\/([^/]+)\/SKILL\.md$/);
      if (!m || overlayFiles.has(path) || extraOverlayFiles.has(path)) continue;
      const skillName = m[1];
      const shouldHide = skillName.startsWith("principle-") || HIDDEN_SKILLS.has(skillName);
      const text = entry.bytes.toString("utf8");
      const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
      if (!fmMatch) continue;
      let [, fm, body] = fmMatch;
      if (shouldHide) {
        if (!/^disable-model-invocation:\s*true\s*$/m.test(fm)) {
          fm = `${fm}\ndisable-model-invocation: true`;
        }
      } else {
        fm = fm
          .split("\n")
          .filter((line) => !/^disable-model-invocation:\s*true\s*$/.test(line))
          .join("\n");
      }
      entry.bytes = Buffer.from(`---\n${fm}\n---\n${body}`, "utf8");
    }
  }

  // 3c. Fill dynamic skill visibility counts in generated poteto-help/SKILL.md after all overlays and visibility rules run.
  const potetoHelpPath = "skills/poteto-help/SKILL.md";
  if (files.has(potetoHelpPath) && !overlayFiles.has(potetoHelpPath) && !extraOverlayFiles.has(potetoHelpPath)) {
    let visibleSkillCount = 0;
    let hiddenPrincipleCount = 0;
    for (const [path, entry] of files) {
      const m = path.match(/^skills\/([^/]+)\/SKILL\.md$/);
      if (!m) continue;
      const fm = entry.bytes.toString("utf8").match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
      const isHidden = /^disable-model-invocation:\s*true\s*$/m.test(fm);
      if (!isHidden) {
        visibleSkillCount++;
      } else if (m[1].startsWith("principle-")) {
        hiddenPrincipleCount++;
      }
    }
    const text = files.get(potetoHelpPath).bytes.toString("utf8");
    files.get(potetoHelpPath).bytes = Buffer.from(
      text
        .replaceAll("{{VISIBLE_SKILL_COUNT}}", String(visibleSkillCount))
        .replaceAll("{{HIDDEN_PRINCIPLE_SKILL_COUNT}}", String(hiddenPrincipleCount)),
      "utf8",
    );
  }

  // 4. Inject Cursor-only warning in make-bot-ui/SKILL.md without duplicating upstream prose.
  const makeBotPath = "skills/make-bot-ui/SKILL.md";
  if (files.has(makeBotPath) && !extraOverlayFiles.has(makeBotPath)) {
    const note =
      "> **Not supported in Antigravity.** This skill depends on Cursor Cloud Automations (routines, `update_state`, `SendToUser`, `api2.cursor.sh` webhooks). For scheduled background jobs in Antigravity, use the built-in `automation` skill. The upstream text is kept below for reference.";
    const text = files.get(makeBotPath).bytes.toString("utf8");
    if (!text.includes("Not supported in Antigravity")) {
      files.get(makeBotPath).bytes = Buffer.from(
        text.replace(/^(# .*)\n+/m, `$1\n\n${note}\n\n`),
        "utf8",
      );
    }
  }

  // 5. Discover skills and validate Agent Skills naming + remaining Cursor term coverage against docs/harness/antigravity.md.
  const skillNames = [...new Set(
    [...files.keys()]
      .filter((k) => /^skills\/[^/]+\/SKILL\.md$/.test(k))
      .map((k) => k.split("/")[1]),
  )].sort();

  const problems = [];
  const termUsers = new Map();
  const wrapSkills = new Set();

  for (const skill of skillNames) {
    const skillMdPath = `skills/${skill}/SKILL.md`;
    const skillMdText = files.get(skillMdPath).bytes.toString("utf8");

    const frontmatter = skillMdText.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
    const fmName = frontmatter.match(/^name:(.*)$/m)?.[1].trim().replace(/^(["'])(.*)\1$/, "$2");
    if (fmName !== skill) {
      problems.push(`${skillMdPath} has frontmatter name ${JSON.stringify(fmName ?? "")}, expected ${skill}`);
    }
    if (!SKILL_NAME_RE.test(skill) || skill.length > 64) {
      problems.push(`skills/${skill} violates lowercase-hyphen <=64 char skill naming`);
    }

    if (ADAPTER_WRAP_EXEMPT.has(skill) || extraOverlayFiles.has(skillMdPath)) continue;

    const others = skillNames.filter((n) => n !== skill).join("|");
    const routeRe = new RegExp(`the \\*\\*(?<bold>${others})\\*\\* skill|\`/(?<command>${others})\``, "g");
    const linksToSkill = (line, name) => line.includes(`(../${name}/`);

    const used = new Set();
    for (const [path, entry] of files) {
      if (!path.startsWith(`skills/${skill}/`) || !path.endsWith(".md")) continue;
      if (extraOverlayFiles.has(path)) continue;
      const text = entry.bytes.toString("utf8");
      for (const term of TERMS) {
        if (term.re.test(text)) used.add(term.key);
      }
      for (const line of text.split("\n")) {
        if ([...line.matchAll(routeRe)].some(({ groups }) => !linksToSkill(line, groups.bold ?? groups.command))) {
          used.add(ROUTE_KEY);
          break;
        }
      }
    }

    if (used.size > 0) {
      if (!/^# /m.test(skillMdText)) {
        problems.push(`${skillMdPath} uses Cursor terms (${[...used].join(", ")}) but has no H1 heading`);
      } else {
        wrapSkills.add(skill);
      }
      for (const key of used) {
        termUsers.set(key, [...(termUsers.get(key) ?? []), skill]);
      }
    }
  }

  const adapterText = files.get(ADAPTER)?.bytes.toString("utf8") ?? "";
  if (!adapterText) problems.push(`Missing adapter file ${ADAPTER}`);
  if (!OPTS.extraOverlay) {
    for (const [key, users] of termUsers) {
      if (!adapterText.includes(key)) {
        problems.push(`Antigravity adapter (${ADAPTER}) is missing a row for ${key}, used by: ${users.join(", ")}`);
      }
    }
  }

  if (problems.length > 0) {
    for (const p of problems) console.error(`FAIL ${p}`);
    process.exit(1);
  }

  // 6. Inject Antigravity adapter line only into skills that still reference context-dependent Cursor terms.
  const adapterLine =
    `In Antigravity, read [the Antigravity adapter](../../${ADAPTER}) once per session before following this skill. ` +
    "It maps remaining Cursor tool names, paths, and model rules to Antigravity.";

  for (const skill of wrapSkills) {
    const path = `skills/${skill}/SKILL.md`;
    const text = files.get(path).bytes.toString("utf8");
    if (!text.includes(`../../${ADAPTER}`)) {
      files.get(path).bytes = Buffer.from(
        text.replace(/^(# .*)\n+/m, `$1\n\n${adapterLine}\n\n`),
        "utf8",
      );
    }
  }

  // 7. Rewrite relative links targeting excluded upstream paths (e.g. automations/benny) to upstream GitHub URLs.
  for (const [path, entry] of files) {
    if (!path.endsWith(".md")) continue;
    const text = entry.bytes.toString("utf8").replace(LINK_RE, (fullMatch, href) => {
      const target = href.replace(/[#?].*/, "");
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return fullMatch;
      const inTree = posix.join(posix.dirname(path), target).replace(/\/$/, "");
      if (inTree && !inTree.startsWith("..") && hasPath(files, inTree)) return fullMatch;
      const upstreamTarget = resolveUpstreamRel(path, href);
      if (!upstreamTarget) return fullMatch;
      const kind = upstreamTarget.isDir ? "tree" : "blob";
      const suffix = href.search(/[#?]/) >= 0 ? href.slice(href.search(/[#?]/)) : "";
      return `](${UPSTREAM_GITHUB}/${kind}/main/pstack/${upstreamTarget.rel}${suffix})`;
    });
    entry.bytes = Buffer.from(text, "utf8");
  }

  // 8. Verify no dangling relative links remain outside code fences.
  const dangling = [];
  for (const [path, entry] of files) {
    if (!path.endsWith(".md")) continue;
    const stripped = stripFencedCode(entry.bytes.toString("utf8"));
    for (const [, href] of stripped.matchAll(LINK_RE)) {
      const target = href.replace(/[#?].*/, "");
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#")) continue;
      if (target.startsWith("/")) continue;
      const resolved = posix.join(posix.dirname(path), target).replace(/\/$/, "");
      if (resolved.startsWith("..") || !hasPath(files, resolved)) {
        dangling.push(`${path} -> ${href} (resolved: ${resolved})`);
      }
    }
  }
  if (dangling.length > 0) {
    for (const d of dangling) console.error(`FAIL dangling link: ${d}`);
    process.exit(1);
  }

  return { files, skillCount: skillNames.length, wrappedCount: wrapSkills.size };
}

const { files, skillCount, wrappedCount } = buildTree();
const { outRoot, targets } = resolveOutputTargets(OPTS.outDir, files);

if (OPTS.check) {
  const onDisk = new Map(
    walk(OPTS.outDir).map((full) => [toPosix(relative(OPTS.outDir, full)), readEntry(full)]),
  );
  const allKeys = [...new Set([...files.keys(), ...onDisk.keys()])].sort();
  const drifted = allKeys.filter((k) => {
    const want = files.get(k);
    const have = onDisk.get(k);
    return !want || !have || !want.bytes.equals(have.bytes) || want.executable !== have.executable;
  });
  if (drifted.length > 0) {
    for (const d of drifted.slice(0, 30)) console.error(`DRIFT ${d}`);
    console.error(`Output directory is out of date (${drifted.length} files). Run \`${COMMAND}\` and commit.`);
    process.exit(1);
  }
  console.log(`OK ${OPTS.outDir} is up to date (${files.size} files, ${skillCount} skills, ${wrappedCount} with adapter pointer).`);
} else {
  const outParent = dirname(outRoot);
  const outName = basename(outRoot);
  mkdirSync(outParent, { recursive: true });
  const stageDir = mkdtempSync(join(outParent, `.${outName}.stage-`));
  let backupDir = null;
  let swapped = false;
  try {
    for (const { rel, segments, entry: { bytes, executable } } of targets) {
      const stageDest = resolve(stageDir, ...segments);
      if (!isStrictlyInside(stageDir, stageDest)) {
        throw new Error(`Refusing to write unsafe staged path outside ${stageDir}: ${rel}`);
      }
      mkdirSync(dirname(stageDest), { recursive: true });
      writeFileSync(stageDest, bytes);
      chmodSync(stageDest, executable ? 0o755 : 0o644);
    }
    let outExists = false;
    try {
      lstatSync(outRoot);
      outExists = true;
    } catch (err) {
      if (err?.code !== "ENOENT") throw err;
    }
    if (outExists) {
      backupDir = join(outParent, `.${outName}.backup-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);
      renameSync(outRoot, backupDir);
    }
    try {
      renameSync(stageDir, outRoot);
      swapped = true;
    } catch (swapErr) {
      if (backupDir) {
        try {
          renameSync(backupDir, outRoot);
        } catch {
          // Best-effort rollback; rethrow the original swap failure.
        }
      }
      throw swapErr;
    }
    if (backupDir) {
      rmSync(backupDir, { recursive: true, force: true });
    }
  } catch (err) {
    if (!swapped) {
      rmSync(stageDir, { recursive: true, force: true });
    }
    throw err;
  }
  console.log(`Built ${OPTS.outDir} (${files.size} files, ${skillCount} skills, ${wrappedCount} with adapter pointer).`);
}
