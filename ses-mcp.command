#!/bin/bash
set -eu
root="$(cd -- "$(dirname -- "$0")" && pwd -P)"
node="$root/.ses-runtime/node"
if [ ! -x "$node" ]; then
  export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
  node=node
fi
exec "$node" "$root/scripts/ses-mcp.cjs"
