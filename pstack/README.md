# pstack (Antigravity Hybrid)

> **Unofficial community hybrid build.** Built on upstream [pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, [Lauren Tan / poteto](https://x.com/poteto); synced upstream version in [`plugin.json`](./plugin.json)) and maintained at [chennhsu/pstack-agy](https://github.com/chennhsu/pstack-agy), combining `paul-0320/pstack-antigravity`'s native Antigravity integration with `michael-denyer/pstack-claude`'s `SessionStart` routing hook and bundled PR / thermo-nuclear review workflows.

## What this plugin ships

- **70 skills**:
  - **45 model-discoverable workflow skills**: `/poteto-mode`, `/architect`, `/arena`, `/interrogate`, `/pstack-swarm`, `/setup-pstack`, `/reframe`, `/sharpen`, `/how`, `/why`, `/unslop`, `/no-comments`, `/no-prose`, plus the 10 bundled PR & audit skills (`/babysit`, `/deslop`, `/fix-ci`, `/fix-merge-conflicts`, `/get-pr-comments`, `/make-pr-easy-to-review`, `/thermos`, `/thermo-nuclear-review`, `/thermo-nuclear-code-quality-review`, `/what-did-i-get-done`) and more.
  - **24 hidden leaf `principle-*` skills** (`disable-model-invocation: true`, loaded on demand by `poteto-mode` without cluttering the `<skills>` catalog).
  - **1 hidden reference skill** (`make-bot-ui`, Cursor Automations-only, kept hidden and labeled unsupported in Antigravity).
- **4 subagents**: [`poteto-agent`](./agents/poteto-agent.md), [`comment-sicko`](./agents/comment-sicko.md), [`thermo-nuclear-review-subagent`](./agents/thermo-nuclear-review-subagent.md), and [`thermo-nuclear-code-quality-review-subagent`](./agents/thermo-nuclear-code-quality-review-subagent.md), each with explicit Antigravity `tools:` frontmatter.
- **1 on-demand model rule**: [`rules/pstack-models.md`](./rules/pstack-models.md) (`trigger: model_decision`).
- **1 `SessionStart` routing hook**: [`hooks.json`](./hooks.json) → [`hooks/session-start.sh`](./hooks/session-start.sh) (disable anytime via `session hook: off` in `~/.gemini/config/pstack-models.md` or `PSTACK_SESSION_HOOK=off`).
- **1 Antigravity adapter** ([`docs/harness/antigravity.md`](./docs/harness/antigravity.md)) and the full [pstack guide](./docs/guide/README.md).

## Quick start

1. Install directly with `agy plugin install https://github.com/chennhsu/pstack-agy` (or clone [chennhsu/pstack-agy](https://github.com/chennhsu/pstack-agy) and run `./scripts/install-local.sh`).
2. Run [`/setup-pstack`](./skills/setup-pstack/SKILL.md) to detect entitled models (`swarm{action:"models", all:true}` / `agy models`), pick a reasoning budget (`large`, `medium`, `small`), and set `session hook: on|off` in `~/.gemini/config/pstack-models.md`.
3. Start any multi-file, design, or debugging task — the `SessionStart` hook routes automatically into `/poteto-mode`, or invoke any workflow skill directly (`/thermos`, `/babysit`, `/arena`, `/interrogate`, `/pstack-swarm`).

## License

MIT — Upstream `pstack` © 2026 Lauren Tan; `cursor-team-kit` skills © 2026 Cursor; Antigravity port automation, hybrid overlay, and maintenance © 2026 paul-0320, michael-denyer, and Allen (chennhsu). See [`LICENSE`](./LICENSE).
