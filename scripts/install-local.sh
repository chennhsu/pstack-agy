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
TARGET_PARENT="$(dirname "${TARGET_DIR}")"
mkdir -p "${TARGET_PARENT}"
STAGING_DIR="$(mktemp -d "${TARGET_PARENT}/.pstack-staging.XXXXXX")"
chmod 0755 "${STAGING_DIR}"
trap 'rm -rf "${STAGING_DIR}"' EXIT
cp -R "${ROOT_DIR}/pstack/." "${STAGING_DIR}/"

if [[ -e "${TARGET_DIR}" ]]; then
  OLD_DIR="${TARGET_PARENT}/.pstack-old.$$"
  mv "${TARGET_DIR}" "${OLD_DIR}"
  if mv "${STAGING_DIR}" "${TARGET_DIR}"; then
    rm -rf "${OLD_DIR}"
  else
    mv "${OLD_DIR}" "${TARGET_DIR}"
    exit 1
  fi
else
  mv "${STAGING_DIR}" "${TARGET_DIR}"
fi

echo "==> Verifying installed plugin with agy plugin validate --strict..."
agy plugin validate "${TARGET_DIR}" --strict
echo "Done. Installed pstack-hybrid to ${TARGET_DIR}."
