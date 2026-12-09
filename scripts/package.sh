#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
PORTAL_REPO_DIR="$(cd "${REPO_DIR}/.." && pwd)/public"

if [ ! -d "${PORTAL_REPO_DIR}" ]; then
  echo "❌ Portal repository not found: ${PORTAL_REPO_DIR}"
  exit 1
fi

package_one() {
  local EXT_NAME="$1"
  local EXT_DIR="${REPO_DIR}/${EXT_NAME}"
  local MANIFEST="${EXT_DIR}/manifest.json"
  local PORTAL_SLUG=""
  local ZIP_PREFIX=""

  case "${EXT_NAME}" in
    pliw-scroll)
      PORTAL_SLUG="pliw-scroll"
      ZIP_PREFIX="pliw-scroll"
      ;;
    pliw-geo)
      PORTAL_SLUG="pliw-geo"
      ZIP_PREFIX="pliw-geo"
      ;;
    pliw-loader)
      PORTAL_SLUG="pliw-loader-ext"
      ZIP_PREFIX="pliw-loader-ext"
      ;;
    *)
      echo "❌ Unknown extension: ${EXT_NAME} (expected: pliw-scroll | pliw-geo | pliw-loader | all)"
      exit 1
      ;;
  esac

  if [ ! -f "${MANIFEST}" ]; then
    echo "❌ Manifest not found: ${MANIFEST}"
    exit 1
  fi

  local VERSION
  VERSION=$(python3 -c "import json; print(json.load(open('${MANIFEST}'))['version'])")
  if [ -z "${VERSION}" ]; then
    echo "❌ Failed to read version from ${MANIFEST}"
    exit 1
  fi

  local OUT_DIR="${PORTAL_REPO_DIR}/public/${PORTAL_SLUG}"
  local ZIP_NAME="${ZIP_PREFIX}-v${VERSION}.zip"
  local ZIP_PATH="${OUT_DIR}/${ZIP_NAME}"

  mkdir -p "${OUT_DIR}/assets"
  rm -f "${OUT_DIR}/${ZIP_PREFIX}"-v*.zip

  echo "🗜️ Packaging ${EXT_NAME} v${VERSION} -> ${ZIP_PATH}..."
  (
    cd "${REPO_DIR}"
    zip -r "${ZIP_PATH}" "${EXT_NAME}" \
      -x "*.DS_Store" "*__MACOSX*" "*/.git/*"
  )

  if [ -d "${EXT_DIR}/icons" ]; then
    echo "🎨 Syncing icons to ${OUT_DIR}/assets..."
    cp -f "${EXT_DIR}/icons"/icon*.png "${OUT_DIR}/assets/" 2>/dev/null || true
  fi

  echo "✅ Packaged: ${ZIP_PATH}"
  ls -lh "${ZIP_PATH}"
}

TARGET="${1:-all}"
if [ "${TARGET}" = "all" ]; then
  package_one "pliw-scroll"
  package_one "pliw-geo"
  package_one "pliw-loader"
else
  package_one "${TARGET}"
fi
