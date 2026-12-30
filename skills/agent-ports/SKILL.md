---
name: agent-ports
description: >-
  Inspect open TCP ports and persistent dev services started by AI coding agents
  (Antigravity, Codex, Gemini CLI, Claude Code, Cursor, OpenCode), identify
  which conversation or project owns a port, read service logs, or safely stop
  a forgotten dev server. Use whenever the user asks which ports or services
  are running, hits EADDRINUSE / port-in-use conflicts, or wants to find or
  stop a background server started in another AI chat.
---

# Agent Ports (`agent-ports`)

Use the local `agent-ports` CLI (or the `agent-ports` MCP server if registered) to inspect open TCP ports and persistent services across Antigravity, Codex, Gemini CLI, Claude Code, Cursor, and OpenCode.

## Quick Commands

List all running AI-owned persistent services and open ports:

```bash
agent-ports
```

Machine-readable JSON output (recommended for parsing ports, PIDs, projects, and Antigravity origin conversations):

```bash
agent-ports --json
```

Filter by a specific port or AI client:

```bash
agent-ports --port 9889 --json
agent-ports --client antigravity --json
agent-ports --client codex --json
```

Read the trailing log lines of an Antigravity background service:

```bash
agent-ports log <conversationId> <stepIndex>
```

Safely stop a verified AI-owned service by port or PID (only sends `SIGTERM` to verified child services of supported AI clients):

```bash
agent-ports stop :9889
agent-ports stop <pid>
```

Launch the local Web Dashboard in a browser (for Codex, Gemini CLI, Claude Code, or terminal workflows):

```bash
agent-ports serve --open
```

## When to Use

- Before starting a dev server (Vite, Next.js, Spring Boot, Uvicorn, Go API, MCP server), run `agent-ports --json` to check whether another AI conversation already started that service on the same port.
- When diagnosing `EADDRINUSE` / "port already in use" errors, run `agent-ports --port <PORT>` to pinpoint the exact PID, project, and originating conversation.
- Never kill arbitrary system processes; only stop verified AI-owned services after confirming intent with the user.
