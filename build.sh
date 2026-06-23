#!/usr/bin/env bash
# build.sh — packages the extension for Chrome and Firefox.
#
# Each browser needs its own manifest.json at the package root, so this
# script copies shared source files into a temp dir per-target, renames the
# right manifest into place, and zips it up under dist/.
#
# Usage: ./build.sh

set -euo pipefail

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
  rm -f "$zip_path"
  (cd "$work_dir" && zip -rq "$zip_path" .)
  echo "    -> $zip_path"
}

mkdir -p "$DIST_DIR"
build_target "chrome"
build_target "firefox"

echo "Done. Unpacked dirs and zips are in dist/"
