<EXTREMELY_IMPORTANT>
You have pstack (Antigravity Hybrid).

Read `{{PLUGIN_ROOT}}/skills/poteto-mode/SKILL.md` in full with `read_file` and follow its instructions when a task meets any of these:

- it touches more than one file, or changes a signature other files call
- it involves a design or architecture choice
- it is a bug whose cause is not yet known, or a performance issue

It routes to the right pstack skill from there. For smaller tasks, such as a contained change to one file with an obvious test, a question, or a one-line edit, work directly and verify on the real artifact.

When the intent is already specific, enter that skill directly: `tdd`, `architect`, `how`, `why`, `arena`, `interrogate`, `pstack-swarm`, `thermos`, `babysit`.

Resolve remaining Cursor tool names, paths, and model rules through `{{PLUGIN_ROOT}}/docs/harness/antigravity.md`, and read `{{PLUGIN_ROOT}}/rules/pstack-models.md` plus `~/.gemini/config/pstack-models.md` (when present) before spawning role-model workers.

User instructions (`GEMINI.md`, `AGENTS.md`, direct requests) take precedence. Other session-start mandates still apply. Their skill checks run as before, and when a task meets the criteria above they route implementation through poteto-mode.
</EXTREMELY_IMPORTANT>
