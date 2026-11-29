---
name: setup-pstack
description: Configure which models pstack uses per role, the reasoning budget, and whether the SessionStart auto-routing hook is on or off. Detects your available Antigravity models and writes your user drop-in override file at ~/.gemini/config/pstack-models.md. Use for /setup-pstack, "configure pstack models", "pstack budget", or turning the SessionStart hook on or off.
---

# Setup pstack

Write `~/.gemini/config/pstack-models.md`, a user-owned drop-in override file outside the plugin directory that overrides the plugin's default role lines in `rules/pstack-models.md` and controls the `SessionStart` routing hook. Keeping user choices outside `~/.gemini/config/plugins/pstack/` prevents plugin reinstalls or updates from overwriting your configuration.

## Steps

### 1. Detect available models

1. Call `swarm{action:"models", all:true}` to enumerate every model slug that built-in `swarm` workers accept in this session. That is the dependable source.
2. Optionally run `agy models` via `run_command` to cross-check entitled models.
3. If neither returns slugs, ask the user to paste the model slugs available in their account.

Never write a real slug you have not confirmed is available. The aliases `inherit-parent` and `auto` (parent session model; never act as an `arena` cross-vendor judge) are always valid for any role, and `auto-other-vendor` is valid specifically for `arena cross-judge pool`.

### 2. Load current state and propose defaults

Check whether `~/.gemini/config/pstack-models.md` already exists.

- **If it exists:** Read its `# budget` line, role lines, and `session hook` line as the current choices. Preserve each role's chosen model **family**, list structure, or alias (`inherit-parent`, `auto`, `auto-other-vendor`), not the previously saved effort level (step 3(b) recomputes effort from each role's stable baseline). Drop retired role names not listed in step 5 (such as `hardest tasks`, `architect runners`, `reflect tooling`, or `why investigators`), and migrate any `swarm workers` line to `pstack-swarm workers`. Note any dropped or migrated lines.
- **If it does not exist:** Build initial proposals from the detected models in step 1:
  - Identify the strongest available model family (at or below `xhigh`) per vendor family in the detected set (for example, Gemini such as `gemini-4-neon-*`, Claude such as `claude-opus-5-5-*`, and GPT if present).
  - For single-seat roles (`design and plan`, `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `pstack-swarm workers`, `thermos reviewers`), propose either the top detected coding family or `inherit-parent`.
  - For `judgment and prose`, propose `inherit-parent`.
  - For panel roles (`arena runners`, `interrogate reviewers`), propose one top detected family per available vendor family (at least 2 entries; repeat or include `inherit-parent` if only one vendor is entitled).
  - For `arena cross-judge pool`, propose detected families from each available vendor family ordered by capability when 2+ vendor families are entitled. If only one vendor family is entitled, propose `auto-other-vendor` (Phase C skips cross-judging until a second vendor is entitled).
  - Default `session hook` to `on`.

### 3. Budget, map, hook preference, and confirm

**(a) Ask for a budget.** Use `ask_question` with these exact options, naming the current budget if `~/.gemini/config/pstack-models.md` already records one (or noting that `large` matches the skill defaults):

- `large — xhigh reasoning`
- `medium — high reasoning`
- `small — medium reasoning`

**(b) Apply the budget (idempotently from stable role baselines).** Keep any role the user explicitly customized by model **family**, list structure, or alias (`inherit-parent`, `auto`, `auto-other-vendor`) on re-runs, discarding any previously saved effort token from real slugs before computing targets. Every seat has a fixed baseline effort (matching `large`):

- `xhigh` baseline: `design and plan (architect, multi-phase-plan)`, `judgment and prose`, `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `thermos reviewers`, and `gemini-*` seats in panel roles (`arena runners`, `interrogate reviewers`, `arena cross-judge pool`).
- `high` baseline: `pstack-swarm workers`, and non-Gemini seats (such as `claude-*` or `gpt-*`) in panel roles (`arena runners`, `interrogate reviewers`, `arena cross-judge pool`).

Compute each real slug's target effort by shifting its **stable baseline effort** (never the effort token previously saved in `~/.gemini/config/pstack-models.md`) on the ladder `xhigh` > `high` > `medium` > `low` (capped at `xhigh`, floored at `low`): `large` shifts 0 steps, `medium` lowers 1 step, and `small` lowers 2 steps. Pick the highest detected slug in that seat's chosen model family at or below the computed target effort, or mark the role as needing a choice. Never append `-fast` unless that exact slug appears in the detected set. Aliases (`inherit-parent`, `auto`, `auto-other-vendor`) do not change. Running `/setup-pstack` twice with the same budget and family choices (for example, when re-running only to toggle `session hook`) must produce identical model lines.

**(c) Show the roles and confirm.** Show every role with its proposed model, mark any unavailable slug as needing a choice, and list any lines dropped or migrated in step 2. Ask via `ask_question` whether to accept as-is or adjust specific roles, offering the detected slugs (at `xhigh` or below) plus `inherit-parent` and `auto` (and `auto-other-vendor` for `arena cross-judge pool`). Note that panel roles spawn one `swarm` worker per listed entry, while `arena cross-judge pool` picks the first real slug from a vendor different from the parent session (`inherit-parent` and `auto` mean the parent model and never act as a cross-vendor judge; `auto-other-vendor` dynamically selects another entitled vendor at runtime and skips Phase C if only one vendor is available).

**(d) Choose whether the `SessionStart` hook auto-routes tasks.** The plugin's `SessionStart` hook (`hooks/session-start.sh`) injects the `poteto-mode` routing mandate at the start of every new Antigravity session. Ask whether to keep it `on` (default) or turn it `off`. Write the answer as `session hook: on` or `session hook: off`. Note that setting `PSTACK_SESSION_HOOK=off` in the environment overrides the sheet and keeps the hook off.

### 4. Validate

Every real slug written must appear in the step 1 detected set and sit at `xhigh` or below. `inherit-parent` and `auto` always pass; `auto-other-vendor` passes only for `arena cross-judge pool`. `session hook` must be `on` or `off`. If any choice is invalid, stop and ask again.

### 5. Write the user override file

Write `~/.gemini/config/pstack-models.md` (creating `~/.gemini/config/` if needed). Overwrite the entire file so re-runs are idempotent. Do not modify `<pstack>/rules/pstack-models.md`.

Shape:

```markdown
# pstack user model overrides (Antigravity Hybrid)
# Lives outside ~/.gemini/config/plugins/pstack/ so plugin updates keep your choices.
# Delete a line to fall back to the plugin default in rules/pstack-models.md.
# `inherit-parent` or `auto`: runs on the parent session model (omit `model` on `swarm`; never acts as an `arena` cross-vendor judge).
# `auto-other-vendor` (valid on `arena cross-judge pool` only): auto-picks the highest-effort detected slug (<= xhigh) from another vendor, or skips Phase C if only one vendor is entitled.
# `session hook: off` disables the SessionStart auto-routing hook (PSTACK_SESSION_HOOK=off also disables it).
# defaults: 3
# budget: large (xhigh)
design and plan (architect, multi-phase-plan): <slug-or-inherit-parent>
judgment and prose: inherit-parent
feature, refactoring: <slug-or-inherit-parent>
bug-fix: <slug-or-inherit-parent>
perf-issue: <slug-or-inherit-parent>
hillclimb: <slug-or-inherit-parent>
pstack-swarm workers: <slug-or-inherit-parent>
arena runners: <slug-1>, <slug-2>
interrogate reviewers: <slug-1>, <slug-2>
arena cross-judge pool: <slug-1>, <slug-2>
thermos reviewers: <slug-or-inherit-parent>
session hook: on
```

### 6. Confirm

Tell the user that `~/.gemini/config/pstack-models.md` was written, whether `session hook` is `on` or `off` (mentioning if `PSTACK_SESSION_HOOK=off` is currently set in the environment), and that model changes apply on the next pstack skill invocation while hook changes take effect on the next new session. Re-running `/setup-pstack` updates it.

### 7. Offer a verification skill (optional)

Check whether the active project already has a `verify-*` skill or verification harness. If not, offer once: "Want a project-local verification skill so agents can drive the app like a user and prove changes work? I can generate one with `/create-verification-skill`." On yes, read `../create-verification-skill/SKILL.md` relative to this skill and follow it. On no, move on.

### 8. Offer a formal verification skill (optional)

Check whether the active project already has a formal verification skill. If not, offer once: "Want a formal verification skill so agents can prove a key property holds across all cases in scope? I can generate one with `/create-formal-verification-skill`." On yes, read `../create-formal-verification-skill/SKILL.md` relative to this skill and follow it. On no, move on.
