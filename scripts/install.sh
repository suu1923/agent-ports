#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${RUNNING_TASK_REPO_URL:-https://github.com/suu1923/runningTask.git}"
INSTALL_DIR="${RUNNING_TASK_HOME:-$HOME/.local/share/runningTask}"
BIN_DIR="${RUNNING_TASK_BIN_DIR:-$HOME/.local/bin}"
ANTIGRAVITY_PLUGIN_DIR="$HOME/.gemini/config/plugins/agy-running-tasks"
SKILL_NAME="running-services"

INSTALL_CLI=1
INSTALL_ANTIGRAVITY=1
INSTALL_SKILLS=1
UNINSTALL_MODE=0

for argument in "$@"; do
  case "$argument" in
    --uninstall)
      UNINSTALL_MODE=1
      ;;
    --no-cli)
      INSTALL_CLI=0
      ;;
    --no-antigravity)
      INSTALL_ANTIGRAVITY=0
      ;;
    --no-skills)
      INSTALL_SKILLS=0
      ;;
    -h|--help)
      cat <<'EOF'
runningTask one-line installer (Antigravity, Codex, Gemini CLI, Claude Code)

Usage:
  curl -fsSL https://raw.githubusercontent.com/suu1923/runningTask/main/scripts/install.sh | bash
  bash scripts/install.sh [--no-cli] [--no-antigravity] [--no-skills] [--uninstall]
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $argument" >&2
      exit 1
      ;;
  esac
done

link_target() {
  local source_path="$1"
  local destination_path="$2"
  mkdir -p "$(dirname "$destination_path")"
  if [ -L "$destination_path" ]; then
    rm -f "$destination_path"
  elif [ -e "$destination_path" ]; then
    local backup_path="${destination_path}.bak.$(date +%s)"
    mv "$destination_path" "$backup_path"
    echo "Backed up existing path to $backup_path"
  fi
  ln -s "$source_path" "$destination_path"
}

if [ "$UNINSTALL_MODE" -eq 1 ]; then
  echo "Uninstalling runningTask..."
  rm -f "$BIN_DIR/running-task"
  if [ -L "$ANTIGRAVITY_PLUGIN_DIR" ]; then
    rm -f "$ANTIGRAVITY_PLUGIN_DIR"
  fi
  for skill_root in "$HOME/.agents/skills" "$HOME/.codex/skills" "$HOME/.claude/skills" "$HOME/.gemini/skills"; do
    if [ -L "$skill_root/$SKILL_NAME" ]; then
      rm -f "$skill_root/$SKILL_NAME"
    fi
  done
  if [ -d "$INSTALL_DIR" ]; then
    rm -rf "$INSTALL_DIR"
  fi
  echo "Done. Removed symlinks and $INSTALL_DIR."
  exit 0
fi

if ! command -v git >/dev/null 2>&1; then
  echo "Error: git is required to install runningTask." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Warning: node was not found on PATH. Node.js 20+ is required for CLI/MCP usage (Antigravity bundles its own Node 24)."
fi

mkdir -p "$(dirname "$INSTALL_DIR")"
if [ -d "$INSTALL_DIR/.git" ]; then
  echo "Updating runningTask in $INSTALL_DIR..."
  git -C "$INSTALL_DIR" pull --ff-only
else
  if [ -e "$INSTALL_DIR" ]; then
    rm -rf "$INSTALL_DIR"
  fi
  echo "Cloning runningTask into $INSTALL_DIR..."
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

chmod +x "$INSTALL_DIR/bin/cli.mjs" "$INSTALL_DIR/mcp/server.mjs" "$INSTALL_DIR/scripts/install.sh"

INSTALLED_ITEMS=()

if [ "$INSTALL_CLI" -eq 1 ]; then
  link_target "$INSTALL_DIR/bin/cli.mjs" "$BIN_DIR/running-task"
  INSTALLED_ITEMS+=("CLI: $BIN_DIR/running-task")
fi

if [ "$INSTALL_ANTIGRAVITY" -eq 1 ]; then
  if [ -d "$HOME/.gemini/config" ] || [ -d "$HOME/.gemini/antigravity" ]; then
    link_target "$INSTALL_DIR" "$ANTIGRAVITY_PLUGIN_DIR"
    INSTALLED_ITEMS+=("Antigravity Plugin: $ANTIGRAVITY_PLUGIN_DIR")
  fi
fi

if [ "$INSTALL_SKILLS" -eq 1 ]; then
  link_target "$INSTALL_DIR/skills/$SKILL_NAME" "$HOME/.agents/skills/$SKILL_NAME"
  INSTALLED_ITEMS+=("Shared Agent Skill: $HOME/.agents/skills/$SKILL_NAME")

  if [ -d "$HOME/.codex" ]; then
    link_target "$INSTALL_DIR/skills/$SKILL_NAME" "$HOME/.codex/skills/$SKILL_NAME"
    INSTALLED_ITEMS+=("Codex Skill: $HOME/.codex/skills/$SKILL_NAME")
  fi

  if [ -d "$HOME/.claude" ]; then
    link_target "$INSTALL_DIR/skills/$SKILL_NAME" "$HOME/.claude/skills/$SKILL_NAME"
    INSTALLED_ITEMS+=("Claude Code Skill: $HOME/.claude/skills/$SKILL_NAME")
  fi

  if [ -d "$HOME/.gemini" ]; then
    link_target "$INSTALL_DIR/skills/$SKILL_NAME" "$HOME/.gemini/skills/$SKILL_NAME"
    INSTALLED_ITEMS+=("Gemini CLI Skill: $HOME/.gemini/skills/$SKILL_NAME")
  fi
fi

echo ""
echo "runningTask installed successfully:"
for item in "${INSTALLED_ITEMS[@]}"; do
  echo "  - $item"
done

case ":${PATH:-}:" in
  *":$BIN_DIR:"*) ;;
  *)
    echo ""
    echo "Tip: add $BIN_DIR to your PATH:"
    echo "  export PATH=\"$BIN_DIR:\$PATH\""
    ;;
esac

cat <<EOF

Next steps:
  1. CLI:         running-task                  (or: running-task --json)
  2. Web UI:      running-task serve --open     (works alongside Codex / Gemini CLI / Claude Code)
  3. Antigravity: enable "Services & Ports" under Plugins -> Installed, then restart Antigravity once.

Optional MCP registration (one line per client):
  Codex:       codex mcp add running-task -- node "$INSTALL_DIR/mcp/server.mjs"
  Claude Code: claude mcp add running-task -- node "$INSTALL_DIR/mcp/server.mjs"
  Gemini CLI:  gemini mcp add running-task node "$INSTALL_DIR/mcp/server.mjs"
EOF
