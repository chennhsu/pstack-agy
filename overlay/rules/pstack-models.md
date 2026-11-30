---
trigger: model_decision
description: "Read ONLY when a pstack skill (/poteto-mode, /arena, /interrogate, /pstack-swarm, /thermos, /architect, /setup-pstack, etc.) is active in this conversation. Defines pstack per-role models, SessionStart hook toggle, and Antigravity worker execution rules."
---

# pstack Model and Worker Rules (Antigravity Hybrid)

**Scope.** This file uses `trigger: model_decision` so Antigravity loads it only when a pstack skill is active. Do not apply it to unrelated chats.

## Configuration lookup order (drop-in override)

1. **User override (highest priority):** Read `~/.gemini/config/pstack-models.md` if it exists. `/setup-pstack` writes your personal model choices and `session hook` preference there — outside the plugin directory — so reinstalling or updating this plugin never overwrites your configuration.
2. **Plugin defaults (fallback):** For any role without a line in `~/.gemini/config/pstack-models.md`, use the default role lines below.

Never edit this plugin file directly to save personal model preferences; run `/setup-pstack` or edit `~/.gemini/config/pstack-models.md` instead.

## Default role lines

Format: `<role>: <model-slug>[, <model-slug>...]`. `inherit-parent` and `auto` run the role on the current Antigravity session model (omit `model` on a `swarm` worker; never acts as an `arena` cross-vendor judge). `auto-other-vendor` is valid only for `arena cross-judge pool`. Tool and path mappings live in `docs/harness/antigravity.md` inside this plugin.

```
# pstack default model configuration (pure Antigravity hybrid baseline).
# Run /setup-pstack to detect your entitled models (`swarm{action:"models", all:true}` / `agy models`)
# and write personalized multi-vendor lines to ~/.gemini/config/pstack-models.md.
# defaults: 3
# budget: large (xhigh)
design and plan (architect, multi-phase-plan): inherit-parent
judgment and prose: inherit-parent
feature, refactoring: inherit-parent
bug-fix: inherit-parent
perf-issue: inherit-parent
hillclimb: inherit-parent
pstack-swarm workers: inherit-parent
arena runners: inherit-parent, inherit-parent
interrogate reviewers: inherit-parent, inherit-parent
arena cross-judge pool: auto-other-vendor
thermos reviewers: inherit-parent
session hook: on
```

- **Zero-config baseline.** Out of the box, single-seat and panel roles use `inherit-parent` and `arena cross-judge pool` uses `auto-other-vendor`, so the plugin works on any Antigravity account regardless of model entitlements. Run `/setup-pstack` to pin specific Gemini, Claude, or GPT slugs available in your account for multi-vendor panels (`arena`, `interrogate`, `thermos`, and cross-vendor judging).
- **SessionStart hook toggle.** `session hook: off` in `~/.gemini/config/pstack-models.md` (or `PSTACK_SESSION_HOOK=off` in the environment) stops `hooks/session-start.sh` from injecting the `poteto-mode` routing mandate at session start. Any other value, or no line, leaves it `on`.
- **Effort ceiling.** No role runs above `xhigh`.
- **Cross-judge selection.** For `arena cross-judge pool`, pick the first detected real slug from a vendor family different from the parent session's model (`inherit-parent` and `auto` mean the parent model and never judge). If the value is `auto-other-vendor`, query `swarm{action:"models", all:true}` and pick the highest-effort detected slug from another vendor family (at or below `xhigh`). If only one vendor family is available in the account (or no non-parent-vendor slug is configured or entitled), skip Phase C and report `Phase C skipped: only one vendor family available` (matching upstream `/arena`) rather than running a same-vendor judge.
- **Invalid or unentitled slugs.** Never invent a slug. If `swarm` rejects a configured slug, fall back to the closest detected slug in the same family from `swarm{action:"models", all:true}`, or omit `model` (`inherit-parent`), and state the fallback.

## Running workers in Antigravity

### Built-in `swarm` (model-pinned workers, isolated workspaces, and panels)

Use Antigravity's built-in `swarm` tool whenever a role needs a specific model slug, parallel fan-out (`/pstack-swarm`, `/arena`, `/interrogate`, or model-pinned `/thermos`), or an isolated workspace. Built-in `swarm` workers do not automatically load `agents/poteto-agent.md`, so include the plugin's `poteto-mode` file paths in the first line of the brief:

```text
swarm{action:"title", title:"<task title>"}
swarm{action:"add", name:"<worker-name>", model:"<slug-or-omit-for-inherit-parent>", workspace:"share"|"branch"|"inherit", brief:"Read <pstack>/skills/poteto-mode/worker.md, <pstack>/skills/poteto-mode/SKILL.md, and <pstack>/docs/harness/antigravity.md in full before any other work, and read <pstack>/skills/principle-<name>/SKILL.md whenever you apply a principle.\n<goal and task>\nWhen finished, post your final result on the board starting with `@coordinator [done]`."}
# If `swarm_monitor` is in your skill list, add the host stall monitor in the same creation turn (omit `model`; do not load `swarm_monitor` yourself):
swarm{action:"add", name:"monitor", brief:"You are this swarm's stall monitor. Load the swarm_monitor skill and follow it. Post only to break a stall."}
```

- Use `workspace:"share"` for code-writing workers that need an isolated working copy sharing the repository, or `workspace:"branch"` for full clone isolation (such as competing `arena` or `interrogate` candidates, or model-pinned read-only reviewers and verifiers that run commands or inspect uncommitted changes).
- Prefer `invoke_subagent(TypeName: "research")` for read-only inspection that does not need a pinned cross-vendor model. When a read-only reviewer or verifier must pin a model via `swarm`, use `workspace:"branch"` (or `workspace:"share"`) and discard it with `swarm{action:"kill"}` afterward so no edits or `.gitignore`d build artifacts can touch the user's workspace; reserve `workspace:"inherit"` strictly for non-executing static reads whose brief forbids file writes and mutating shell commands (verify with `git status --ignored` afterward).
- Always pair `swarm` waits with a wakeup path independent of worker final posts (`swarm_wait` only wakes on subsequent board posts, so a silent exit such as quota exhaustion on the last `working` worker would otherwise hang forever):
  - When `swarm_monitor` is in your skill list, add `monitor` in the swarm creation turn (omit `model`; never load `swarm_monitor` yourself). When all task workers go quiet, `monitor` posts `@coordinator [stall]` on the board to wake `swarm_wait`. Ignore `monitor` (and `narrator`) when counting task seats, never reply to `monitor` on the board, and post a plain `[done] <summary>` line (no `@`) when the swarm finishes so `monitor` goes quiet.
  - When `swarm_monitor` is unavailable in the active host, do not block in an unbounded `swarm_wait`: schedule a one-shot watchdog timer with `schedule` (`DurationSeconds`, `TimerCondition: "any"`, `Prompt: "Check swarm status and board for stalled or silently exited workers"`) and end your turn so either a board message or the timer wakes you.
- Collect `swarm` results explicitly via the board: `post_message`, `read_board`, and `swarm_wait` arrive one turn after the first `swarm{action:"add"}`, so add all workers (and `monitor` when available) on the creation turn and end the turn. Require every task worker to start its final post with `@coordinator [done]`, and on every wakeup (worker post, `@coordinator [stall]`, or watchdog timer) call `read_board{since: <last-seq>}` and `swarm{action:"status"}` (ignoring `monitor` and `narrator`). Classify every task seat as **completed** (posted its final `@coordinator` report), **recoverable** (`stopped`, or `waiting` without a final post — e.g. silent quota exhaustion; switch its model with `swarm{action:"model"}` on quota/capacity errors or re-ping `@<worker>` once), or **dropped** (`killed`, or still unresponsive after one recovery attempt). Re-enter `swarm_wait{since: <last-seq>}` (with `monitor` active, or a fresh `schedule` watchdog + end turn if no `monitor`) only while at least one unreported task seat is still `working` or awaiting its single recovery attempt. Once no unreported task seat is `working` or recoverable: for `/arena`, `/pstack-swarm`, and `/interrogate`, synthesize the remaining `N-1` completed results and note every dropped seat and gap; for dual-pass `/thermos`, report partial completion or failure. Land any surviving worker's changes before calling `swarm{action:"kill", name:"<worker-name>"}` on surviving task workspaces (even when another seat dropped), leave `monitor`/`narrator` alone unless asked, and post `[done] <summary>` (no `@`) if `monitor` was spawned.

### Helper subagents (`invoke_subagent`)

| Purpose | Call |
| --- | --- |
| Playbook delegate following `poteto-mode` | `invoke_subagent(TypeName: "poteto-agent", Role: "<2-5 word role>", Prompt: "Read <pstack>/skills/poteto-mode/worker.md and <pstack>/docs/harness/antigravity.md before anything else.\n...", Workspace: "inherit"\|"share"\|"branch")` (use `TypeName: "self"` if the delegate needs MCP tools) |
| Comment removal (`/no-comments`) | `invoke_subagent(TypeName: "comment-sicko", ...)` |
| Deep bug/security branch audit (`/thermos`) | `invoke_subagent(TypeName: "thermo-nuclear-review-subagent", ...)` |
| Deep code-quality branch audit (`/thermos`) | `invoke_subagent(TypeName: "thermo-nuclear-code-quality-review-subagent", ...)` |
| Lightweight read-only research | `invoke_subagent(TypeName: "research", ...)` |
| Browser verification (`/visual-parity`, UI proof) | `invoke_subagent(TypeName: "browser", Model: "flash", ...)` |
| Diagram or image generation (`/teach`) | `invoke_subagent(TypeName: "image-generator", ...)` |

After calling `invoke_subagent`, stop calling tools and wait for the completion notification. Continue an active subagent with `send_message`, or stop one with `manage_subagents(Action: "kill", ConversationIds: [...])`.
