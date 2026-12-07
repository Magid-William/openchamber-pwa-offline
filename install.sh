#!/usr/bin/env sh
set -eu

repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
source_file="$repo_dir/openchamber-pwa-offline"
target_dir="${HOME}/.local/bin"
target_file="$target_dir/openchamber-pwa-offline"

if [ ! -f "$source_file" ]; then
  echo "openchamber-pwa-offline: missing $source_file" >&2
  exit 1
fi

mkdir -p "$target_dir"
install -m 0755 "$source_file" "$target_file"
echo "Installed $target_file"
echo "Next: openchamber-pwa-offline"
