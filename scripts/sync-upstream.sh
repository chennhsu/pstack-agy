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

UP_VERSION="$(node -e '
  const fs = require("fs");
  const p = process.argv[1];
  const st = fs.lstatSync(p);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`Upstream manifest must be a regular file: ${p}`);
  }
  const ver = JSON.parse(fs.readFileSync(p, "utf8")).version;
  if (typeof ver !== "string" || !/^\d+\.\d+\.\d+$/.test(ver)) {
    throw new Error(`Invalid upstream version format: ${JSON.stringify(ver)}`);
  }
  process.stdout.write(ver);
' "$UP_PSTACK/plugin.json")"

if [[ ! "$UP_COMMIT" =~ ^([0-9a-f]{7,40}|unknown)$ ]]; then
  echo "error: invalid upstream commit format: ${UP_COMMIT}" >&2
  exit 1
fi

rm -rf "$ROOT/upstream/pstack"
cp -RP "$UP_PSTACK" "$ROOT/upstream/pstack"
find "$ROOT/upstream/pstack" -name '.DS_Store' -delete

node -e '
  const fs = require("fs");
  const [outPath, upVer, upCommit] = process.argv.slice(1);
  const meta = {
    repository: "https://github.com/cursor/plugins",
    subpath: "pstack",
    version: upVer,
    commit: upCommit,
    license: "MIT",
    author: "Lauren Tan",
  };
  fs.writeFileSync(outPath, JSON.stringify(meta, null, 2) + "\n");
' "$ROOT/upstream/UPSTREAM.json" "$UP_VERSION" "$UP_COMMIT"

echo "Synced upstream/pstack to ${UP_VERSION} (${UP_COMMIT}) on branch '${CURRENT_BRANCH}'."
echo "Next steps:"
echo "  1. Review changes: git status && git diff --stat -- upstream"
echo "  2. Bump version in overlay/plugin.manifest.json if needed (format: <upstream>+agy.hybrid.<rev>)"
echo "  3. Rebuild, validate, and install:"
echo "       node scripts/build-antigravity-pstack.mjs"
echo "       node scripts/lint-port.mjs --with-agy"
echo "       ./scripts/install-local.sh"
echo "  4. Commit: git add upstream overlay/plugin.manifest.json pstack && git commit -m 'chore(upstream): sync pstack ${UP_VERSION} (${UP_COMMIT})'"
