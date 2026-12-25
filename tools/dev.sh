#!/bin/sh
# Start a throwaway server on port $1 with a fresh world: tools/dev.sh 4001 &
exec env PORT="${1:-4001}" DATA_DIR="$(mktemp -d)" node "$(dirname "$0")/../server.js"
