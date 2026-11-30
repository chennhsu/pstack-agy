# pstack-agy

Unofficial Antigravity hybrid port of upstream [pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, [Lauren Tan / poteto](https://x.com/poteto); synced upstream version tracked in [`upstream/UPSTREAM.json`](./upstream/UPSTREAM.json)).

Combines two community approaches into a single reproducible Antigravity plugin:

- **Antigravity native port (based on `paul-0320/pstack-antigravity` over upstream `cursor/plugins/pstack`)**:
  - Native built-in `swarm` multi-vendor model panels (`swarm{action:"models", all:true}` + model-pinned seats + stall monitor/watchdog recovery)
  - `/swarm` renamed to `/pstack-swarm` (zero collision with Antigravity's built-in `/swarm`)
  - Explicit `tools: [...]` frontmatter on custom agents (`poteto-agent`, `comment-sicko`)
  - `rules/pstack-models.md` (`trigger: model_decision`) + update-safe `~/.gemini/config/pstack-models.md` drop-in override
  - Antigravity-adapted `worktree-audit.sh`
- **Hybrid workflow additions (`overlay/`, adapted from `michael-denyer/pstack-claude`)**:
  - Native `SessionStart` auto-routing hook (`hooks.json` → `hooks/session-start.sh`, disabled anytime via `session hook: off` or `PSTACK_SESSION_HOOK=off`)
  - 10 bundled PR & audit skills (`/babysit`, `/deslop`, `/fix-ci`, `/fix-merge-conflicts`, `/get-pr-comments`, `/make-pr-easy-to-review`, `/thermos`, `/thermo-nuclear-review`, `/thermo-nuclear-code-quality-review`, `/what-did-i-get-done`)
  - 2 thermo-nuclear review subagents (`thermo-nuclear-review-subagent`, `thermo-nuclear-code-quality-review-subagent`) with explicit `tools: [read_file, run_command]`
  - Selective skill visibility: 44 workflow skills are model-discoverable while 24 leaf `principle-*` skills and Cursor-only `make-bot-ui` stay `disable-model-invocation: true`

## Quick start

### Prerequisites

- Antigravity with the `agy` CLI available on `PATH`
- GitHub CLI (`gh`, optional, used by PR workflows such as `/babysit`, `/get-pr-comments`, and `/thermos`)
- Node.js 22+ (only needed for local development, rebuilding, and running the port linter)

### Install

Install directly from GitHub without cloning the repository:

```bash
agy plugin install https://github.com/chennhsu/pstack-agy
agy plugin list
```

You can also target the generated plugin directory explicitly:

```bash
agy plugin install https://github.com/chennhsu/pstack-agy/tree/main/pstack
```

Re-run either command to update the plugin. Personal model settings in `~/.gemini/config/pstack-models.md` are stored outside the plugin directory and remain intact across updates.

To build and install from a local clone with strict validation and a timestamped backup under `~/.gemini/config/plugins-backup/`:

```bash
git clone https://github.com/chennhsu/pstack-agy.git
cd pstack-agy
./scripts/install-local.sh
agy plugin list
```

### Configure and use

1. In Antigravity, run `/setup-pstack` to detect entitled models (`swarm{action:"models", all:true}` / `agy models`), pick a reasoning budget (`large`, `medium`, `small`), and configure `session hook: on|off`. Your choices are saved outside the plugin directory at `~/.gemini/config/pstack-models.md`, so future updates preserve them.
2. Start a multi-file, design, or debugging task — the `SessionStart` hook routes automatically into `/poteto-mode`, or invoke any skill directly (`/thermos`, `/babysit`, `/arena`, `/interrogate`, `/pstack-swarm`, `/poteto-help`).
3. To disable automatic session routing without uninstalling the plugin, set `session hook: off` in `~/.gemini/config/pstack-models.md` or export `PSTACK_SESSION_HOOK=off`.

See the generated plugin docs for full usage details:
- Plugin overview: [`pstack/README.md`](./pstack/README.md)
- Cursor-to-Antigravity mapping: [`pstack/docs/harness/antigravity.md`](./pstack/docs/harness/antigravity.md)
- User guide: [`pstack/docs/guide/README.md`](./pstack/docs/guide/README.md)

## Repository layout

```text
.
├── .github/workflows/
│   ├── ci.yml                     # Verifies generated tree, linter, and shell syntax on push/PR
│   └── sync-upstream.yml          # Daily (03:00 UTC) upstream sync with read-only build + PR publish
├── upstream/                      # Unmodified cursor/plugins/pstack (version in upstream/UPSTREAM.json)
├── overlay/                       # Unified Antigravity hybrid overlay (adapter, hook, 10 skills, 4 agents)
├── scripts/
│   ├── build-antigravity-pstack.mjs
│   ├── lint-port.mjs
│   ├── sync-upstream.sh
│   └── install-local.sh           # Rebuild + validate + backup + atomic install
└── pstack/                        # Generated Antigravity plugin (passes agy plugin validate --strict)
```

## Development and validation

Edit source files under `overlay/` or `scripts/` (never hand-edit generated files in `pstack/`), then rebuild and verify:

```bash
node scripts/build-antigravity-pstack.mjs
node scripts/build-antigravity-pstack.mjs --check
node scripts/lint-port.mjs --with-agy
```

## Syncing upstream

Upstream `cursor/plugins/pstack` is checked daily by [`.github/workflows/sync-upstream.yml`](./.github/workflows/sync-upstream.yml) (and can also be triggered manually via `workflow_dispatch`). To sync locally:

```bash
./scripts/sync-upstream.sh
# Review diff in upstream/pstack, update overlay/plugin.manifest.json version (<upstream>+agy.hybrid.<rev>), then:
./scripts/install-local.sh
```

## Credits and license

MIT — see [`LICENSE`](./LICENSE).

- Upstream `pstack`: [Lauren Tan / poteto](https://x.com/poteto) (`cursor/plugins/pstack`)
- `cursor-team-kit` workflow skills: Cursor
- Antigravity port overlay & build scripts: `paul-0320`
- `SessionStart` hook & bundled skill adaptations: `michael-denyer`
- `pstack-agy` hybrid integration & maintenance: Allen (`chennhsu`)
