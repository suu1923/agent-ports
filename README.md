<div align="center">

<img src="assets/logo.svg" width="76" alt="runningTask logo">

# runningTask — Services & Ports Monitor for AI Coding Clients

**Never forget which AI chat opened port `:9889` or `:3000`.**<br>
A zero-dependency, 100% local monitor that tracks persistent services and open TCP ports started across **Antigravity**, **Codex**, **Gemini CLI**, **Claude Code**, **Cursor**, and **OpenCode** — with real OS port detection, originating conversation lookup, live log tail, and safe one-click stop.

**English** · [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933)

</div>

---

## Why runningTask?

When you work across dozens of parallel AI conversations, agents routinely spin up persistent background services — Vite dev servers, Spring Boot / Go APIs, Uvicorn / FastAPI servers, MCP servers, or helper tools — and leave them running long after a chat turns idle.

Later you hit `EADDRINUSE` or wonder *"what is listening on `:18765` and which conversation started it?"*

**runningTask** solves this in one quiet, zero-token instrument:

- **Real TCP port detection**: Combines the live OS process tree (`ps`) with `lsof` (and `ss` fallback on Linux) to detect actual bound ports — even when the launch command never specifies `--port` (e.g. `go run ./cmd/server`, `python3 server.py`).
- **Source conversation attribution**: Maps each Antigravity daemon process back to its exact **project** and **originating conversation** (even if the conversation is now `IDLE`), with one-click jump right into that chat.
- **No noisy ephemeral tasks**: Ignores one-shot builds, tests, and timers — focuses strictly on persistent daemons and processes holding open TCP ports (including orphaned listeners).
- **Live log tail & safe stop**: Expand trailing service logs inline, click any `:PORT` pill to open `http://127.0.0.1:<port>`, or safely `SIGTERM` a verified AI-owned child process with two-step confirmation.
- **Works across AI clients**: Ships as an **Antigravity Sidecar UI Plugin**, a **standalone Web Dashboard**, a **CLI**, an **Agent Skill**, and a **stdio MCP Server** — all in one zero-dependency repository.

---

## Supported AI Clients

| Client | Sidecar UI Panel | Process & Port Detection | Origin Conversation & Logs | Agent Skill | MCP Server | Standalone Web UI |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Antigravity Desktop (2.0)** | ✅ Native aux pane | ✅ | ✅ Exact chat + jump + logs | ✅ | ✅ | ✅ |
| **OpenAI Codex (CLI / App)** | — | ✅ | Project + PID + command | ✅ | ✅ | ✅ `running-task serve` |
| **Gemini CLI** | — | ✅ | Project + PID + command | ✅ | ✅ | ✅ `running-task serve` |
| **Claude Code** | — | ✅ | Project + PID + command | ✅ | ✅ | ✅ `running-task serve` |
| **Cursor / OpenCode** | — | ✅ | Project + PID + command | ✅ | ✅ | ✅ `running-task serve` |

---

## One-Line Install

### macOS / Linux (Recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/suu1923/runningTask/main/scripts/install.sh | bash
```

What the installer sets up automatically:
1. Clones `runningTask` into `~/.local/share/runningTask` (or fast-forward updates an existing install).
2. Links the CLI binary to `~/.local/bin/running-task`.
3. If Antigravity is present (`~/.gemini/config` or `~/.gemini/antigravity`), links the native plugin at `~/.gemini/config/plugins/agy-running-tasks`.
4. Links the cross-client `running-services` Agent Skill into `~/.agents/skills/` and any detected `~/.codex/skills/`, `~/.claude/skills/`, and `~/.gemini/skills/`.

> **Antigravity activation**: Open **Plugins → Installed**, enable **Services & Ports**, and restart Antigravity once so the sidecar launches in the right-hand auxiliary pane.

### Try Without Installing (`npx`)

```bash
npx github:suu1923/runningTask
npx github:suu1923/runningTask --json
npx github:suu1923/runningTask serve --open
```

### Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/suu1923/runningTask/main/scripts/install.sh | bash -s -- --uninstall
```

---

## Usage

### 1. Antigravity Sidecar Panel

Open **Services & Ports** in the right-hand auxiliary pane of any Antigravity conversation:
- **`:PORT` badge**: Click to open `http://127.0.0.1:<port>` in your browser.
- **Started by `<Conversation>` ↗**: Click to jump directly to the conversation that launched the service.
- **Log icon**: Expand live tail output inline or open the full `.log` file in Antigravity.
- **Stop icon**: Click twice (`Confirm?`) to send `SIGTERM` cleanly to that verified service process.
- **Filters**: Search by port number, service name, conversation title, or project; switch between **Group by project** and **Sort by port**, and toggle **EN / 中**.

### 2. Terminal CLI (Codex / Gemini CLI / Claude Code / Any Shell)

```bash
# Pretty table of all running AI services & open ports
running-task

# Machine-readable JSON (ideal for scripts & agents)
running-task --json

# Filter by AI client or port number
running-task --client antigravity
running-task --client codex
running-task --port 9889

# Read trailing log lines of an Antigravity service
running-task log <conversationId> <stepIndex>

# Safely stop a verified AI-owned service by port or PID
running-task stop :9889
running-task stop 11887
```

### 3. Standalone Web Dashboard (For Codex, Gemini CLI & Claude Code)

If you use Codex, Gemini CLI, or Claude Code outside Antigravity Desktop, launch the exact same live dashboard in your browser:

```bash
running-task serve --open
# Custom port:
running-task serve --port 4791 --open
```

### 4. MCP Server Setup (Optional)

Expose `list_running_services`, `read_service_log`, and `stop_service` directly as native MCP tools to any MCP-compatible AI client:

**Codex CLI**
```bash
codex mcp add running-task -- node "$HOME/.local/share/runningTask/mcp/server.mjs"
```

**Claude Code**
```bash
claude mcp add running-task -- node "$HOME/.local/share/runningTask/mcp/server.mjs"
```

**Gemini CLI**
```bash
gemini mcp add running-task node "$HOME/.local/share/runningTask/mcp/server.mjs"
```

**Cursor / Generic `mcp.json`**
```json
{
  "mcpServers": {
    "running-task": {
      "command": "node",
      "args": ["/Users/<you>/.local/share/runningTask/mcp/server.mjs"]
    }
  }
}
```

---

## Architecture & Privacy

```text
runningTask/
├── plugin.json                            # Antigravity plugin manifest
├── package.json                           # Zero dependencies, exposes `running-task` CLI
├── assets/logo.svg                        # Plugin icon
├── bin/cli.mjs                            # Universal CLI (ls, serve, stop, log, mcp)
├── mcp/server.mjs                         # Zero-dependency stdio MCP server
├── scripts/install.sh                     # One-line cross-client installer
├── skills/running-services/SKILL.md       # Cross-client Agent Skill
└── sidecars/running-tasks/
    ├── sidecar.json                       # Antigravity AUX_PANE sidecar manifest
    ├── main.mjs                           # Dual-mode HTTP server (Antigravity Sidecar + Standalone)
    ├── lib/
    │   ├── process-ports.mjs              # Multi-client process tree (ps) & live TCP ports (lsof / ss)
    │   ├── background-tasks.mjs           # Read-only Antigravity SQLite scanner (node:sqlite + sqlite3 fallback)
    │   ├── conversation-client.mjs        # Local Antigravity ConversationService client
    │   ├── project-resolver.mjs           # Project ID & working-directory resolver
    │   └── task-monitor.mjs               # Correlates live ports, PIDs, projects, and origin chats
    └── web/
        ├── index.html
        ├── styles.css
        └── app.js                         # English-default UI with EN/ZH toggle & auto light/dark theme
```

### Privacy & Safety Boundaries

- **100% local, zero telemetry, zero LLM tokens**: Never sends data off your machine and never calls any model API.
- **Read-only inspection**: Antigravity conversation SQLite files are always opened read-only and cached by `(mtime, size, wal)` stamp so polling overhead is negligible.
- **Scoped process termination**: `stop_service` / `POST /api/services/stop` requires a session token and strictly refuses to signal any PID that is not a verified non-helper child process of a supported AI client.

---

## Requirements

- **macOS or Linux** (`ps` + `lsof` or `ss`)
- **Node.js 20+** for CLI / MCP / Standalone mode (Node 22.5+ uses built-in `node:sqlite`; Node 20/21 automatically falls back to `sqlite3` CLI). Antigravity Desktop bundles Node 24 automatically.

## License

[MIT](LICENSE)
