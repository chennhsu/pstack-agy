---
name: thermos
description: "Launch both thermo-nuclear review subagents in parallel, then synthesize their findings. Use for thermos, double thermo review, or combined bug/security and code-quality branch audits."
---

# Thermos

Run the two thermo-nuclear review passes asynchronously in parallel, then synthesize their results.

## Workflow

1. Determine the review scope from the user request, PR, current branch, or relevant changed files.
2. Gather the diff matching that scope and the full contents of changed files so neither reviewer has to guess:
   - **Local / uncommitted changes** (when the user asks to review local edits, or when `HEAD` is on the base branch or the working tree has uncommitted edits): collect staged changes (`git diff --cached`), unstaged changes (`git diff`), and relevant untracked files (`git ls-files --others --exclude-standard`), plus branch commits (`git diff <base>...HEAD`) when on a feature branch.
   - **PR or committed branch review**: resolve the PR's actual base branch (`gh pr view --json baseRefName -q .baseRefName`, falling back to the repository's default branch such as `main`), then gather `git diff <base>...HEAD`.
   - If the scoped diff is empty, stop and report that there are no changes to review instead of launching empty audits.
3. Check the `thermos reviewers` line in `~/.gemini/config/pstack-models.md` (falling back to `inherit-parent` in `rules/pstack-models.md`).
4. Launch both reviewers in parallel in the same response:
   - **Default (`inherit-parent`, `auto`, or an `invoke_subagent` tier `pro`/`flash`/`flash_lite`)**: call `invoke_subagent` twice in one turn:
     - `invoke_subagent(TypeName: "thermo-nuclear-review-subagent", Role: "Security and bug reviewer", Prompt: ...)` for bugs, breakages, security, devex regressions, feature-flag leaks, and other branch-audit risks.
     - `invoke_subagent(TypeName: "thermo-nuclear-code-quality-review-subagent", Role: "Code quality reviewer", Prompt: ...)` for maintainability, structure, file-size growth, spaghetti, abstractions, and codebase-health risks.
     Omit `Model` for `inherit-parent` / `auto`, or pass `Model` if configured to `pro`/`flash`/`flash_lite`.
   - **Model-pinned slug** (e.g. a specific Gemini/Claude/GPT slug from `swarm{action:"models", all:true}`): spawn two built-in `swarm` workers pinned to that `model` in isolated workspaces (`workspace: "share"`, or `workspace: "branch"` if verification commands must read uncommitted working-tree changes), instructing them not to edit files and to post their final findings on the board addressing `@coordinator`. Tell the first to read `<pstack>/skills/thermo-nuclear-review/SKILL.md` and the second to read `<pstack>/skills/thermo-nuclear-code-quality-review/SKILL.md`.
5. Pass both reviewers the same scoped `### Git / diff output` and `### Changed file contents` sections, and ask for prioritized findings with `file:line` evidence.
   - For `invoke_subagent` (default): stop calling tools and wait for both completion notifications.
   - For built-in `swarm` workers: loop with `read_board` (`{since}` and `{status: true}`) and `swarm{action:"status"}`, calling `swarm_wait` only while at least one unreported reviewer is still `working`. Classify each seat as completed (posted its final `@coordinator` report), recoverable (`stopped`, or `waiting` without a final post; re-ping `@<worker>` once or switch model via `swarm{action:"model"}` if out of quota), or dropped (`killed`, or still unresponsive after one retry). Once no unreported seat is `working` or recoverable, stop waiting and remove all remaining isolated workspaces with `swarm{action:"kill"}` (even if one seat dropped).
6. After collection ends, synthesize the results with findings first, deduplicated across reviewers. Weight overlapping findings more heavily, resolve disagreements with your own judgment, and keep summaries brief. Because Thermos requires both independent passes, if either reviewer dropped without reporting, explicitly mark the audit as **partial** (delivering the surviving reviewer's findings and naming the missing pass) or **failed** (if neither reported or a full dual audit is required).

If individual background summaries are already visible to the user, do not restate them wholesale. Surface the unified verdict, the highest-signal findings, and any remaining uncertainty.
