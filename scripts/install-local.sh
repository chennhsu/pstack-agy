#!/usr/bin/env bash
# Rebuild, strictly validate, back up existing ~/.gemini/config/plugins/pstack,
# and install the generated pstack-hybrid plugin.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/pstack"
BACKUP_ROOT="${HOME}/.gemini/config/plugins-backup"

cd "${ROOT_DIR}"

echo "==> Building hybrid pstack plugin..."
node scripts/build-antigravity-pstack.mjs
node scripts/build-antigravity-pstack.mjs --check

echo "==> Running hybrid linter + agy strict validation..."
node scripts/lint-port.mjs --with-agy

if [[ -e "${TARGET_DIR}" ]]; then
  TS="$(date '+%Y%m%d-%H%M%S')"
  mkdir -p "${BACKUP_ROOT}"
  BACKUP_DIR="${BACKUP_ROOT}/pstack-${TS}"
  echo "==> Backing up existing plugin to ${BACKUP_DIR}..."
  cp -R "${TARGET_DIR}" "${BACKUP_DIR}"
fi

echo "==> Installing hybrid plugin to ${TARGET_DIR}..."
mkdir -p "$(dirname "${TARGET_DIR}")"
rm -rf "${TARGET_DIR}"
cp -R "${ROOT_DIR}/pstack" "${TARGET_DIR}"

echo "==> Verifying installed plugin with agy plugin validate --strict..."
agy plugin validate "${TARGET_DIR}" --strict
echo "Done. Installed pstack-hybrid to ${TARGET_DIR}."
