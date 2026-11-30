# pstack in Antigravity (Hybrid)

This plugin is an Antigravity hybrid port of [upstream pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, Lauren Tan), combining `paul-0320/pstack-antigravity`'s native Antigravity integration (`swarm` multi-vendor panels, `/pstack-swarm`, explicit agent tool permissions) with `michael-denyer/pstack-claude`'s `SessionStart` routing hook and bundled PR/thermo-nuclear review workflows.

Most upstream skills keep Cursor terminology so updates stay traceable and easy to regenerate. Read this file once per session, then map every remaining Cursor name in a skill using the tables below.

`<pstack>` means the installed plugin directory (by default `~/.gemini/config/plugins/pstack`). Resolve bundled skills and guides relative to `<pstack>` and never assume a hardcoded home path. If a Cursor field has no row below, drop it and note that you dropped it. Never pass a field or value that an Antigravity tool schema rejects.

## Tools

| Upstream Cursor | Antigravity |
| --- | --- |
| `Task` | Use Antigravity's built-in `swarm` tool (`swarm{action:"add", name, model, workspace:"share"\|"branch"\|"inherit", brief}`) for isolated parallel workers and model-pinned seats, or `invoke_subagent` (`poteto-agent`, `comment-sicko`, `thermo-nuclear-review-subagent`, `thermo-nuclear-code-quality-review-subagent`, `research`, `browser`, `image-generator`) for helper delegates. |
| `AskQuestion` | `ask_question`. Set `is_multi_select: true` where multiple choices are allowed. In headless `agy -p` runs, ask in plain text. |
| Open a todolist, or copy steps into the todolist tool (`todolist`) | Use `update_steps` when available, or write a task-list markdown artifact in the conversation's artifact directory (`~/.gemini/antigravity/brain/<conversation-id>/`) or `scratch/` with `write_file` and update it with `edit_file`. |
| Run another pstack skill (`/name` or "the **name** skill") | `read_file` `<pstack>/skills/<name>/SKILL.md` and follow it. Antigravity does not prefix plugin commands, so tell the user `/<name>`. Note that upstream `/swarm` is renamed to `/pstack-swarm` (`skills/pstack-swarm/SKILL.md`) to avoid colliding with Antigravity's built-in `/swarm`. |
| `Grep`, `Glob` | `run_command` with `grep -rn` or `find` (`rg` / `fd` optional). |
| `Read`, `Edit`, `Write`, `Bash`, web lookups | `read_file`, `edit_file`, `write_file`, `run_command` (manage long-running tasks with `manage_task`), `search_web`. |
| `/loop` | `schedule` tool (`DurationSeconds` for a one-shot timer or `CronExpression` for a recurring cron, never both). For a recurring background job that starts a fresh conversation each run, use Antigravity's built-in `automation` skill. |

## Subagent fields

| Upstream Cursor | Antigravity |
| --- | --- |
| `subagent_type: generalPurpose` | `invoke_subagent(TypeName: "poteto-agent")` for playbook delegates, `invoke_subagent(TypeName: "self")` when MCP tools are required, or a built-in `swarm` worker (`swarm{action:"add", ...}`). |
| `poteto-agent`, `comment-sicko` | `invoke_subagent(TypeName: "poteto-agent")`, `invoke_subagent(TypeName: "comment-sicko")`. Also bundled: `thermo-nuclear-review-subagent` and `thermo-nuclear-code-quality-review-subagent` in `<pstack>/agents/`. |
| The `model:` line in `poteto-agent` | `agents/poteto-agent.md` sets `model: inherit`. To pin a specific model slug (for example in `arena`, `interrogate`, `pstack-swarm`, or `thermos`), use a built-in `swarm` worker with `model: "<slug>"`. |
| `readonly: true` | Prefer `invoke_subagent(TypeName: "research")` when no cross-vendor model pin is required (runs in an enforced read-only sandbox; no network or MCP access). When a specific model slug must be pinned (such as `/arena` Phase C or model-pinned `/thermos`), `swarm` has no `readonly` tool flag: use an isolated copy (`swarm{action:"add", workspace:"branch", ...}` when uncommitted edits or verification commands are needed, or `workspace:"share"` for repo-HEAD review) so no edits or `.gitignore`d build artifacts can touch the user's workspace, then `swarm{action:"kill"}` after collecting the report. Reserve `workspace:"inherit"` strictly for non-executing static text/diff reads whose brief forbids both file edits and mutating shell commands (verify with `git status --ignored` afterward). |
| `readonly: false` | `swarm{action:"add", workspace:"share", ...}` or `invoke_subagent(TypeName: "poteto-agent", Workspace: "share")` (use `TypeName: "self"` if the delegate also needs MCP tools). |
| `environment: "cloud"` | An isolated workspace: `swarm` or `invoke_subagent` with `workspace:"branch"` (a full clone including uncommitted changes). Name the branch or commit the worker should check out. |
| `environment: "local"` | `workspace:"inherit"`. |
| `cloud_base_branch: <b>` | Instruct the worker in its brief to check out `<b>` first. |
| `run_in_background: true` | Omit; background execution is the default, but result collection differs by mechanism. For `invoke_subagent`, stop calling tools and wait for the completion notification. For built-in `swarm` workers (`/arena`, `/pstack-swarm`, `/interrogate`, model-pinned `/thermos`), results arrive on the shared message board, and `swarm_wait` only wakes on subsequent board posts — so always provide a wakeup path independent of worker final reports. When `swarm_monitor` is in your skill list, spawn the host stall monitor in the same creation turn (`swarm{action:"add", name:"monitor", brief:"You are this swarm's stall monitor. Load the swarm_monitor skill and follow it. Post only to break a stall."}`, omitting `model`, never loading `swarm_monitor` yourself): if the last `working` worker silently exits (e.g. quota exhaustion without posting), `monitor` posts `@coordinator [stall]` on the board to wake `swarm_wait`; ignore `monitor`/`narrator` when counting task seats, never reply to `monitor`, and post `[done] <summary>` (no `@`) when finished so it goes quiet. If `swarm_monitor` is unavailable in the active host, schedule a one-shot watchdog timer via `schedule` (`DurationSeconds`, `TimerCondition: "any"`) and end your turn instead of blocking indefinitely in `swarm_wait`. Require every task worker to start its final post with `@coordinator [done]`, and on every wakeup (worker post, `@coordinator [stall]`, or watchdog timer) call `read_board{since: <last-seq>}` and `swarm{action:"status"}`. Classify unreported task seats: `stopped` or parked `waiting` without a final post is recoverable once (switch model with `swarm{action:"model"}` on quota exhaustion, or re-ping `@<worker>` once); `killed` or still unresponsive after one retry is dropped. Only re-enter `swarm_wait{since: <last-seq>}` (or set a fresh fallback watchdog timer) while at least one unreported task seat is still `working` or awaiting its single retry. Never block forever on dropped seats: deliver the remaining `N-1` completed results with explicit dropout notes for `/arena`, `/pstack-swarm`, and `/interrogate`; for dual-pass `/thermos`, clean up surviving task workspaces with `swarm{action:"kill"}` and report partial completion or failure. |
| `resume` | Spawn a fresh worker with the prior result pasted into its brief. To continue a live worker, use `send_message` (subagent) or `post_message` (swarm). |
| `file_attachments` | List the file paths in the brief. For the `browser` subagent, stage files under `<artifact-dir>/browser_sandbox/references/`. |
| Project worker (Cursor Projects) | A built-in `swarm` worker. |

## Models

Antigravity natively exposes multiple model families (such as Gemini, Claude, and GPT models depending on account entitlement) through built-in `swarm`. Discover available slugs with `swarm{action:"models", all:true}` or `agy models`. Never pass a slug that is not in the detected set.

| Upstream Cursor | Antigravity |
| --- | --- |
| `pstack-models.mdc` (`~/.cursor/rules/pstack-models.mdc`) | Read user overrides from `~/.gemini/config/pstack-models.md` first (written by `/setup-pstack`, outside the plugin folder so plugin updates never overwrite user choices). Fall back to `<pstack>/rules/pstack-models.md` (`trigger: model_decision`) for any role without a user override line. |
| `claude-` slugs (such as `claude-opus-5-5-xhigh-fast`, `claude-opus-5-5-high-fast`, `claude-fable-5-2-high`) | Use the role's configured model from `~/.gemini/config/pstack-models.md` or `<pstack>/rules/pstack-models.md`. When mapping directly to Antigravity models, drop `-fast` and pick the highest available matching family slug at or below `xhigh` from `swarm{action:"models", all:true}`. If unavailable, fall back to another detected slug or omit `model` (`inherit-parent`) and say so. |
| `gemini-`, `grok-`, `gpt-` slugs | Pass the matching detected Antigravity slug to `swarm{action:"add", model:"<slug>"}`. If a family is not entitled in `swarm{action:"models", all:true}`, substitute another detected vendor family or drop the seat (keeping at least two runners in `arena` / `interrogate`) and note the substitution. |
| `auto` or `inherit-parent` | Run the role on the parent session model directly, or omit `model` on a `swarm` worker so it inherits the parent session model. Never acts as an `arena` cross-vendor judge. |
| `auto-other-vendor` (in `arena cross-judge pool`) | Query `swarm{action:"models", all:true}` and pick the highest-effort detected slug (at or below `xhigh`) from a vendor family different from the parent session's model. If only one vendor family is available in the account, skip the Phase C cross-judge and report `Phase C skipped: only one vendor family available` (matching upstream `/arena`). |
| `swarm workers` role line | Read the `pstack-swarm workers` line (and also honor a legacy `swarm workers` line if present in a user override). |

## SessionStart routing hook

This hybrid plugin ships a native `SessionStart` hook (`hooks.json` → `./hooks/session-start.sh`) that injects the `poteto-mode` routing mandate at session start. To disable automatic routing without disabling the plugin, set `session hook: off` in `~/.gemini/config/pstack-models.md` (via `/setup-pstack`) or export `PSTACK_SESSION_HOOK=off` in the environment.

## Paths

| Upstream Cursor | Antigravity |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/` (workspace), `~/.gemini/config/skills/` (global). |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.gemini/config/plugins/`, `plugin.json` at the plugin root. |
| `.cursor/rules/*.mdc`, always-applied rules | `AGENTS.md` or `GEMINI.md`, or plugin `rules/` files with valid frontmatter (`trigger: model_decision` or `always_on`). |
| `agent-transcripts` (`~/.cursor/projects/<slug>/agent-transcripts/`) | `${ANTIGRAVITY_APP_DATA_DIR:-~/.gemini/antigravity}/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (and `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` for CLI sessions). Antigravity stores one folder per conversation with no workspace header inside `transcript.jsonl`, so **never** discover chats by grepping global `brain/` bodies (substring matches pull in prefix-colliding workspaces and unrelated chats that merely mention this path). Filter conversation IDs by project metadata first via `ConversationService/ListConversations` (`product.v1.ConversationService` on Desktop, `jetski.product.v1.ConversationService` on Antigravity CLI; verify non-empty `ANTIGRAVITY_PROJECT_ID`, `ANTIGRAVITY_LS_ADDRESS`, and `ANTIGRAVITY_CSRF_TOKEN` before sending, use `curl --noproxy '*' -fsS`, page via `nextPageToken`, and rerun only that call outside the sandbox if the localhost port is blocked; see Antigravity's built-in `conversations` skill). Because `ListConversations` omits agent-started child conversations by default, for child runs such as `/eval` candidates save each returned `conversationId` when launching or query `ListConversations` with both `"parentConversationId": "$ANTIGRAVITY_CONVERSATION_ID"` and `"projectId": "$ANTIGRAVITY_PROJECT_ID"` — never query `parentConversationId` without `projectId: "$ANTIGRAVITY_PROJECT_ID"`, and always confirm each child's `metadata.projectId` matches `$ANTIGRAVITY_PROJECT_ID` (via `GetConversation` when needed). If `ANTIGRAVITY_PROJECT_ID` or `ConversationService` is unavailable, tell the user project-metadata filtering could not run and ask before reading transcripts outside the current session. |
| `.cursor/worktrees/` | `~/.gemini/antigravity/worktrees/` and `git worktree list`. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists locally. Read the local copy and do not fetch it. Give the user the upstream URL when they ask for an upstream reference. |

## Cursor-only features

Antigravity has no Cursor Automations webhooks, Bugbot service, Cursor cloud agents, Cursor Custom Mode, or Agents Window. Ten `cursor-team-kit` workflows (`/deslop`, `/babysit`, `/fix-ci`, `/fix-merge-conflicts`, `/get-pr-comments`, `/make-pr-easy-to-review`, `/thermos`, `/thermo-nuclear-review`, `/thermo-nuclear-code-quality-review`, `/what-did-i-get-done`) are bundled natively in this hybrid plugin. When a step needs a Cursor-only feature with no mapping below, add one line to your reply — `Skipped in Antigravity: <step>. <reason>.` — and continue to the next step. Do not stop, ask, or retry. If a later step needs what the skipped step produced, leave a placeholder and name it in that line.

| Upstream Cursor | Antigravity |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, `SendToUser` secret requests | Not supported. Use the built-in `automation` skill for recurring background jobs, or the `schedule` tool for an in-conversation wake. |
| Bugbot | Treat existing Bugbot PR comments as ordinary GitHub review threads via `gh`. Skip any step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | Use an isolated `workspace:"branch"` worker. Skip steps that require the Cursor cloud dashboard itself. |
| `cursor-team-kit` `/deslop` | Bundled natively as `<pstack>/skills/deslop/SKILL.md` (`/deslop`). |
| `cursor-team-kit` `control-ui` | Use `invoke_subagent(TypeName: "browser", Model: "flash")` to drive the app in a browser and record evidence. |
| `cursor-team-kit` `control-cli` | Not supported. Drive the CLI with `run_command` and record the exact command, stdout, stderr, and exit code. |
| Cursor built-in `create-skill` | Use Antigravity's built-in `agy-customizations` skill (and `plugin` skill when authoring a plugin). |
| Cursor Custom Mode, Plan Mode | A custom main agent (`mainAgent: true` agent file started with `agy --agent <name>`), and `agy --mode plan`. |
| Built-in PR tool | Use the forge CLI named by the step, such as `gh pr create` (not a skip; write no skip line). |
