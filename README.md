<div align="center">

<img src="assets/logo.svg" width="76" alt="Agent Ports logo">

# Agent Ports (`agent-ports`)

**See every open TCP port and persistent dev server started by your AI coding agents — and which chat owns it.**<br>
A zero-dependency, 100% local, zero-idle-CPU monitor for **Antigravity**, **Codex**, **Gemini CLI**, **Claude Code**, **Cursor**, and **OpenCode**.

**English** · [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933)
![0% Idle CPU](https://img.shields.io/badge/idle%20CPU-0%25-blue)

</div>

---

## Why Agent Ports?

When running parallel AI coding sessions, agents constantly spin up persistent background servers — Vite, Next.js, Spring Boot, Go APIs, Uvicorn/FastAPI, local MCP servers — and leave them running long after a conversation goes idle.

Later you hit `EADDRINUSE` or ask *"what is listening on `:9889` or `:3000`, and which AI conversation started it?"*

**Agent Ports** answers that instantly without spending a single LLM token:

- **Real TCP port detection**: Pairs the live OS process tree (`ps`) with PID-scoped `lsof` (and `ss` fallback on Linux) to find actual bound ports — even when the command line omits `--port` (e.g., `go run ./cmd/server`, `python3 server.py`).
- **Origin conversation & project mapping**: Links every Antigravity daemon process back to its **project** and **originating conversation** (even after the chat becomes `IDLE`), with one-click jump right into that chat.
- **Persistent services only**: Filters out one-shot builds, tests, and timers — focuses strictly on persistent daemons and open TCP listeners (including orphaned AI child processes).
- **Zero idle CPU**: Defaults to on-demand refresh (refreshes automatically on panel focus, manual click, or service stop; optional 60s auto-refresh toggle), uses kernel `fs.watch` for incremental SQLite reads, and has zero continuous GPU animations.
- **Live logs & safe stop**: Click any `:PORT` badge to open `http://127.0.0.1:<port>`, expand live service logs inline, or safely `SIGTERM` a verified AI-owned child service with two-click confirmation.
- **Multi-client ready**: Ships as an **Antigravity Sidecar Plugin**, a **standalone Web Dashboard**, a **CLI**, an **Agent Skill**, and a **stdio MCP Server** — all in one zero-dependency repository.

---

## Supported AI Clients

| Client | Native Sidecar Panel | Process & Port Detection | Origin Chat & Logs | Agent Skill | MCP Server | Standalone Web UI |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Antigravity Desktop (2.0)** | ✅ Aux side pane | ✅ | ✅ Exact chat + jump + logs | ✅ | ✅ | ✅ |
| **OpenAI Codex (CLI / App)** | — | ✅ | Project + PID + command | ✅ | ✅ | ✅ `agent-ports serve` |
| **Gemini CLI** | — | ✅ | Project + PID + command | ✅ | ✅ | ✅ `agent-ports serve` |
| **Claude Code** | — | ✅ | Project + PID + command | ✅ | ✅ | ✅ `agent-ports serve` |
| **Cursor / OpenCode** | — | ✅ | Project + PID + command | ✅ | ✅ | ✅ `agent-ports serve` |

---

## One-Line Install

### macOS / Linux (Recommended)

```bash
curl -fsSL https://raw.githubusercontent.com/suu1923/agent-ports/main/scripts/install.sh | bash
```

What the installer configures automatically:
1. Clones `agent-ports` into `~/.local/share/agent-ports` (or updates an existing install).
2. Links the CLI binary to `~/.local/bin/agent-ports`.
3. If Antigravity is detected (`~/.gemini/config` or `~/.gemini/antigravity`), links the native plugin to `~/.gemini/config/plugins/agent-ports`.
4. Links the cross-client `agent-ports` Agent Skill into `~/.agents/skills/` and any detected `~/.codex/skills/`, `~/.claude/skills/`, and `~/.gemini/skills/`.

> **Antigravity activation**: Open **Plugins → Installed**, enable **Agent Ports**, and restart Antigravity once so the sidecar launches in the right-hand auxiliary pane.

### Try Without Installing (`npx`)

```bash
npx github:suu1923/agent-ports
npx github:suu1923/agent-ports --json
npx github:suu1923/agent-ports serve --open
```

### Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/suu1923/agent-ports/main/scripts/install.sh | bash -s -- --uninstall
```

---

## Usage

### 1. Antigravity Sidecar Panel

Open **Agent Ports** in the right-hand auxiliary pane of any Antigravity conversation:
- **`:PORT` badge**: Click to open `http://127.0.0.1:<port>` in your browser.
- **Started by `<Conversation>` ↗**: Click to jump directly to the conversation that launched the service.
- **Log icon**: Expand trailing service logs inline or open the full `.log` file in Antigravity.
- **Stop icon**: Click twice (`Confirm?`) to send `SIGTERM` cleanly to that verified AI-owned process.
- **Controls**: Search by port, service name, origin chat, or project; toggle **Group by project** / **Sort by port**, optional **60s auto-refresh** (off by default for 0% idle CPU), and **EN / 中**.

### 2. Terminal CLI (Codex / Gemini CLI / Claude Code / Any Shell)

```bash
# Pretty table of all running AI services & open ports
agent-ports

# Machine-readable JSON (ideal for scripts & AI agents)
agent-ports --json

# Filter by AI client or port number
agent-ports --client antigravity
agent-ports --client codex
agent-ports --port 9889

# Read trailing log lines of an Antigravity service
agent-ports log <conversationId> <stepIndex>

# Safely stop a verified AI-owned service by port or PID
agent-ports stop :9889
agent-ports stop 11887
```

### 3. Standalone Web Dashboard (For Codex, Gemini CLI & Claude Code)

Launch the exact same live dashboard in your browser when working outside Antigravity Desktop:

```bash
agent-ports serve --open
# Custom port:
agent-ports serve --port 4791 --open
```

### 4. MCP Server Setup (Optional)

Expose `list_agent_ports`, `read_service_log`, and `stop_service` directly as native MCP tools to any MCP-compatible AI client:

**Codex CLI**
```bash
codex mcp add agent-ports -- node "$HOME/.local/share/agent-ports/mcp/server.mjs"
```

**Claude Code**
```bash
claude mcp add agent-ports -- node "$HOME/.local/share/agent-ports/mcp/server.mjs"
```

**Gemini CLI**
```bash
gemini mcp add agent-ports node "$HOME/.local/share/agent-ports/mcp/server.mjs"
```

**Cursor / Generic `mcp.json`**
```json
{
  "mcpServers": {
    "agent-ports": {
      "command": "node",
      "args": ["/Users/<you>/.local/share/agent-ports/mcp/server.mjs"]
    }
  }
}
```

---

## Architecture & Privacy

```text
agent-ports/
├── plugin.json                            # Antigravity plugin manifest
├── package.json                           # Zero dependencies, exposes `agent-ports` CLI
├── assets/logo.svg                        # Plugin icon
├── bin/cli.mjs                            # Universal CLI (ls, serve, stop, log, mcp)
├── mcp/server.mjs                         # Zero-dependency stdio MCP server
├── scripts/install.sh                     # One-line cross-client installer
├── skills/agent-ports/SKILL.md            # Cross-client Agent Skill
└── sidecars/agent-ports/
    ├── sidecar.json                       # Antigravity AUX_PANE sidecar manifest
    ├── main.mjs                           # Dual-mode HTTP server (Antigravity Sidecar + Standalone)
    ├── lib/
    │   ├── process-ports.mjs              # Multi-client process tree (ps) & PID-scoped ports (lsof / ss)
    │   ├── background-tasks.mjs           # Read-only Antigravity SQLite scanner (fs.watch + node:sqlite / sqlite3)
    │   ├── conversation-client.mjs        # Local Antigravity ConversationService fallback client
    │   ├── project-resolver.mjs           # Project ID & working-directory resolver
    │   └── task-monitor.mjs               # Correlates live ports, PIDs, projects, and origin chats
    └── web/
        ├── index.html
        ├── styles.css
        └── app.js                         # English-default UI with EN/ZH toggle & auto light/dark theme
```

### Privacy & Safety Boundaries

- **100% local, zero telemetry, zero LLM tokens**: Never sends data off your machine and never calls any model API.
- **Read-only inspection**: Antigravity conversation SQLite databases are always opened read-only and watched incrementally via `fs.watch`.
- **Scoped process termination**: `stop_service` / `POST /api/services/stop` requires a session token and strictly refuses to signal any PID that is not a verified non-helper child process of a supported AI client.

---

## Requirements

- **macOS or Linux** (`ps` + `lsof` or `ss`)
- **Node.js 20+** for CLI / MCP / Standalone mode (Node 22.5+ uses built-in `node:sqlite`; Node 20/21 automatically falls back to async `sqlite3` CLI). Antigravity Desktop bundles Node 24 automatically.

## License

[MIT](LICENSE)
