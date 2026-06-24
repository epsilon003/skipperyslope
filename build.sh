#!/usr/bin/env bash
# build.sh — packages the extension for Chrome and Firefox.
#
# Each browser needs its own manifest.json at the package root, so this
# script copies shared source files into a temp dir per-target, renames the
# right manifest into place, and zips it up under dist/ (if zip is available).
#
# Usage:
#   chmod +x build.sh   # only needed once, e.g. after unzipping/cloning
#   ./build.sh
# or simply:
#   bash build.sh        # works even without execute permission

set -euo pipefail

if ! command -v zip >/dev/null 2>&1; then
  echo "Note: 'zip' not found — will still produce unpacked dist/ folders," >&2
  echo "      but won't create .zip archives. Install zip if you want those." >&2
  echo "  Debian/Ubuntu: sudo apt-get install zip" >&2
  echo "  macOS:         zip ships with the OS by default" >&2
  echo "  Windows (Git Bash): pacman -S zip   (run inside Git Bash/MSYS2)" >&2
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="$ROOT_DIR/dist"

SHARED_FILES=("src" "icons" "LICENSE")

build_target() {
  local target="$1"            # "chrome" | "firefox"
  local manifest_src="$ROOT_DIR/manifest.${target}.json"
  local work_dir="$DIST_DIR/${target}-unpacked"

  echo "==> Building ${target} package"
  rm -rf "$work_dir"
  mkdir -p "$work_dir"

  for f in "${SHARED_FILES[@]}"; do
    cp -r "$ROOT_DIR/$f" "$work_dir/"
  done
  cp "$manifest_src" "$work_dir/manifest.json"

  local zip_path="$DIST_DIR/yt-autoskip-${target}.zip"
  if command -v zip >/dev/null 2>&1; then
    rm -f "$zip_path"
    (cd "$work_dir" && zip -rq "$zip_path" .)
    echo "    -> $work_dir  (and $zip_path)"
  else
    echo "    -> $work_dir  ('zip' not found, skipped creating ${zip_path})"
  fi
}

mkdir -p "$DIST_DIR"
build_target "chrome"
build_target "firefox"

echo "Done. Unpacked dirs are in dist/ — load dist/chrome-unpacked or dist/firefox-unpacked via your browser's 'Load unpacked' option."