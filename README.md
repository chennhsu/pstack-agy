# pstack-hybrid (Antigravity)

Personal hybrid Antigravity build combining:

- **Base (`paul-0320/pstack-antigravity` on upstream `cursor/plugins/pstack`, version tracked in [`upstream/UPSTREAM.json`](./upstream/UPSTREAM.json))**:
  - Native built-in `swarm` multi-vendor model panels (`swarm{action:"models", all:true}` + model-pinned seats)
  - `/swarm` renamed to `/pstack-swarm` (zero collision with Antigravity built-in `/swarm`)
  - Explicit `tools: [...]` frontmatter on custom agents (`poteto-agent`, `comment-sicko`)
  - `rules/pstack-models.md` (`trigger: model_decision`) + update-safe `~/.gemini/config/pstack-models.md` drop-in override
  - Antigravity-adapted `worktree-audit.sh`
- **Hybrid additions (`overlay/`, adapted from `michael-denyer/pstack-claude`)**:
  - Native Antigravity-only `SessionStart` auto-routing hook (`hooks.json` → `hooks/session-start.sh`, disabled via `session hook: off` or `PSTACK_SESSION_HOOK=off`)
  - 10 bundled PR & audit skills (`/babysit`, `/deslop`, `/fix-ci`, `/fix-merge-conflicts`, `/get-pr-comments`, `/make-pr-easy-to-review`, `/thermos`, `/thermo-nuclear-review`, `/thermo-nuclear-code-quality-review`, `/what-did-i-get-done`)
  - 2 thermo-nuclear review subagents (`thermo-nuclear-review-subagent`, `thermo-nuclear-code-quality-review-subagent`) with `tools: [read_file, run_command]`
  - Selective skill visibility: 24 leaf `principle-*` skills + unsupported `make-bot-ui` stay `disable-model-invocation: true`; all 44 workflow skills are model-discoverable

## Layout

```text
.
├── upstream/               # Unmodified cursor/plugins/pstack (version in upstream/UPSTREAM.json)
├── overlay/                # Unified Antigravity hybrid overlay (base port + SessionStart hook, 10 skills, 4 agents)
├── scripts/
│   ├── build-antigravity-pstack.mjs
│   ├── lint-port.mjs
│   ├── sync-upstream.sh
│   └── install-local.sh    # Rebuild + validate + backup + atomic install into ~/.gemini/config/plugins/pstack
└── pstack/                 # Generated Antigravity plugin (passes agy plugin validate --strict)
```

## Build, validate, and install

```bash
node scripts/build-antigravity-pstack.mjs
node scripts/lint-port.mjs --with-agy
./scripts/install-local.sh
```

## Sync upstream

```bash
./scripts/sync-upstream.sh
# Review diff in upstream/pstack, update overlay/plugin.json version if needed, then:
./scripts/install-local.sh
```
