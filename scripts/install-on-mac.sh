#!/bin/bash
# Relay Console — macOS one-shot installer
# Installs the host app deps, builds it, and writes Trae/Codex/Gemini MCP entries.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

log() { printf '\n\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*" >&2; }
fail() { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

INSTALL_CLIS=0
for arg in "$@"; do
  case "$arg" in
    --install-clis) INSTALL_CLIS=1 ;;
    -h|--help)
      echo "Usage: $0 [--install-clis]"
      echo "  --install-clis   Also run 'npm install -g' for missing Codex / Gemini CLIs."
      exit 0 ;;
    *) fail "Unknown argument: $arg" ;;
  esac
done

[[ "$(uname)" == "Darwin" ]] || warn "This script is intended for macOS; continuing anyway."

command -v node >/dev/null 2>&1 || fail "Node.js is required. Install it first (https://nodejs.org)."
NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
[[ "$NODE_MAJOR" -ge 20 ]] || fail "Node.js >= 20 required (found $NODE_MAJOR)."

log "Project: $PROJECT_DIR"
log "Node $(node -v), npm $(npm -v)"

log "Installing dependencies (this downloads Electron)…"
if ! npm install; then
  warn "Full install failed (likely Electron binary download)."
  warn "Falling back to dependency-only install; Electron binary may be missing."
  npm install --ignore-scripts
fi

log "Building the renderer…"
npm run build

log "Writing Trae / Codex / Gemini MCP entries…"
node scripts/configure-providers.cjs || warn "Some MCP entries could not be written."

if [[ "$INSTALL_CLIS" -eq 1 ]]; then
  log "Installing missing AI CLIs globally…"
  command -v codex >/dev/null 2>&1 || npm install -g @openai/codex || warn "Codex install failed."
  command -v gemini >/dev/null 2>&1 || npm install -g @google/gemini-cli || warn "Gemini install failed."
fi

log "Verifying final entry status…"
node scripts/configure-providers.cjs --check || true

cat <<'EOF'

============================================================
 Relay Console — install complete
============================================================
1) Launch the host app (dev mode):
     cd <this project>
     npm run dev

2) Reload the MCP server in each tool:
   - Trae:   open this project, MCP panel → reload "relay-host"
   - Codex:  restart `codex`, or run `codex mcp list`
   - Gemini: restart `gemini`, or run `gemini mcp list`

3) In the app, open "本机控制 / Host control":
   - Codex / Gemini show "未安装" if missing CLI
   - install with the shown command, then click "配置入口"
   - select one as the current AI entry

If a CLI is still missing, install it:
     npm install -g @openai/codex
     npm install -g @google/gemini-cli
then re-run:  node scripts/configure-providers.cjs

Note: Cisco 7945 is not powered yet; notifications stay queued and are
never reported as delivered to the physical phone.
============================================================
EOF
