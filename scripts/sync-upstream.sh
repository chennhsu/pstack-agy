#!/usr/bin/env bash
# Sync upstream/pstack from cursor/plugins (default: GitHub main) on the current branch.
# Usage: ./scripts/sync-upstream.sh [local-cursor-plugins-dir-or-git-url]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${1:-https://github.com/cursor/plugins.git}"

cd "$ROOT"

if [ -n "$(git status --porcelain)" ]; then
  echo "error: working tree is dirty; commit or stash changes before syncing upstream." >&2
  exit 1
fi

CURRENT_BRANCH="$(git symbolic-ref --short HEAD 2>/dev/null || echo detached)"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [ -d "$SRC/pstack" ]; then
  UP_PSTACK="$SRC/pstack"
  UP_COMMIT="$(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo unknown)"
else
  git clone --depth 1 --filter=blob:none --sparse "$SRC" "$TMP/repo"
  git -C "$TMP/repo" sparse-checkout set pstack
  UP_PSTACK="$TMP/repo/pstack"
  UP_COMMIT="$(git -C "$TMP/repo" rev-parse --short HEAD)"
fi

UP_VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).version)" "$UP_PSTACK/plugin.json")"

rm -rf "$ROOT/upstream/pstack"
cp -R "$UP_PSTACK" "$ROOT/upstream/pstack"
find "$ROOT/upstream/pstack" -name '.DS_Store' -delete

cat > "$ROOT/upstream/UPSTREAM.json" <<EOF
{
  "repository": "https://github.com/cursor/plugins",
  "subpath": "pstack",
  "version": "${UP_VERSION}",
  "commit": "${UP_COMMIT}",
  "license": "MIT",
  "author": "Lauren Tan"
}
EOF

echo "Synced upstream/pstack to ${UP_VERSION} (${UP_COMMIT}) on branch '${CURRENT_BRANCH}'."
echo "Next steps:"
echo "  1. Review changes: git status && git diff --stat -- upstream"
echo "  2. Bump version in overlay/plugin.json if needed (format: <upstream>+agy.hybrid.<rev>)"
echo "  3. Rebuild, validate, and install:"
echo "       node scripts/build-antigravity-pstack.mjs"
echo "       node scripts/lint-port.mjs --with-agy"
echo "       ./scripts/install-local.sh"
echo "  4. Commit: git add upstream overlay/plugin.json pstack && git commit -m 'chore(upstream): sync pstack ${UP_VERSION} (${UP_COMMIT})'"
