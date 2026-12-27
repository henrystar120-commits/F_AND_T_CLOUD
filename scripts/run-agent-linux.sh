#!/usr/bin/env bash
set -euo pipefail
: "${FNT_CONTROLLER_URL:?Set FNT_CONTROLLER_URL}"
: "${FNT_AGENT_ID:?Set FNT_AGENT_ID}"
: "${FNT_AGENT_SECRET:?Set FNT_AGENT_SECRET}"
command -v node >/dev/null || { echo "Node.js 20+ requis"; exit 1; }
node "$(dirname "$0")/../src/agent/agent.js"
