#!/usr/bin/env bash
# Standalone example origin: no account or personal report is needed.
set -euo pipefail
DEMO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export CHRONA_EXAMPLE_DEMO=1
export CHRONA_PLATFORM_PORT="${CHRONA_EXAMPLE_PORT:-8944}"
exec "$DEMO_ROOT/start_platform.sh"
