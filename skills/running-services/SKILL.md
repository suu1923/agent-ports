---
name: running-services
description: >-
  Inspect persistent services and open TCP ports started by AI coding clients
  (Antigravity, Codex, Gemini CLI, Claude Code), identify which conversation or
  project owns a port, inspect logs, or safely stop a forgotten dev server. Use
  whenever the user asks which ports or services are running, hits EADDRINUSE /
  port-in-use conflicts, or wants to find or stop a background server started
  in another chat.
---

# Running Services & Ports (`running-task`)

Use the local `running-task` CLI (or the `running-task` MCP server if registered) to inspect persistent services and listening TCP ports across Antigravity, Codex, Gemini CLI, Claude Code, Cursor, and OpenCode.

## Quick Commands

List all running AI-owned persistent services and open ports:

```bash
running-task
```

Machine-readable JSON output (recommended for parsing ports, PIDs, projects, and Antigravity origin conversations):

```bash
running-task --json
```

Filter by a specific port or AI client:

```bash
running-task --port 9889 --json
running-task --client antigravity --json
running-task --client codex --json
```

Read the trailing log lines of an Antigravity background service:

```bash
running-task log <conversationId> <stepIndex>
```

Safely stop a verified AI-owned service by port or PID (only sends `SIGTERM` to verified child services of supported AI clients):

```bash
running-task stop :9889
running-task stop <pid>
```

Launch the local Web Dashboard in a browser (for Codex, Gemini CLI, Claude Code, or terminal workflows):

```bash
running-task serve --open
```

## When to Use

- Before starting a dev server (Vite, Next.js, Spring Boot, Uvicorn, Go API, MCP server), run `running-task --json` to check whether another AI conversation already started that service on the same port.
- When diagnosing `EADDRINUSE` / "port already in use" errors, run `running-task --port <PORT>` to pinpoint the exact PID, project, and originating conversation.
- Never kill arbitrary system processes; only stop verified AI-owned services after confirming intent with the user.
