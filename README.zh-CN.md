<div align="center">

<img src="assets/logo.svg" width="76" alt="Agent Ports logo">

# Agent Ports (`agent-ports`)

**一眼看清所有 AI 编程客户端开了哪些本地端口与常驻服务，以及分别是哪个对话启动的。**<br>
零外部依赖、纯本地运行、空闲 0% CPU，全面支持 **Antigravity**、**Codex**、**Gemini CLI**、**Claude Code**、**Cursor** 和 **OpenCode**。

[English](README.md) · **简体中文**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933)
![0% Idle CPU](https://img.shields.io/badge/idle%20CPU-0%25-blue)

</div>

---

## 解决什么痛点？

同时开着十几个 AI 对话开发时，Agent 经常会在后台拉起各种常驻服务（Vite 前端、Spring Boot / Go 后端、Uvicorn / FastAPI、本地 MCP 服务等）。过一会儿遇到 `EADDRINUSE` 端口冲突时，往往记不清：**这个端口是什么服务？是哪个对话开的？怎么去停掉？**

**Agent Ports** 专门解决这个问题：

- **真实端口探测**：结合系统进程树（`ps`）与限定子进程 PID 的 `lsof`（Linux 回退 `ss`），即使启动命令没写 `--port`（如 `go run ./cmd/server`、`python3 server.py`）也能准确识别监听端口。
- **溯源到具体对话与项目**：在 Antigravity 中即使来源对话已经进入 `IDLE`，依然能准确标出**所属项目**和**来源对话标题**，点击卡片上的「进入对话」直接跳转。
- **过滤临时任务噪音**：忽略一次性构建、测试和定时器，只聚焦常驻服务和监听端口的进程（包括未关联会话的残留进程）。
- **空闲 0% CPU**：默认采用纯按需刷新（切回面板、点击刷新或停止服务时刷新，也可点击右上角时钟图标开启 60s 低频自动刷新），后端采用 `fs.watch` 增量扫描且无任何持续 GPU 动画。
- **一站式操作**：点击 `:端口` 直接打开浏览器访问，点击日志按钮原地展开实时日志，二次确认安全停止 AI 子服务进程。
- **多客户端通用**：一个仓库同时提供 **Antigravity 原生侧边栏插件**、**浏览器独立面板**、**终端 CLI**、**跨客户端 Agent Skill** 和 **stdio MCP Server**。

---

## 一句话安装

```bash
curl -fsSL https://raw.githubusercontent.com/suu1923/agent-ports/main/scripts/install.sh | bash
```

安装脚本会自动完成：
1. 克隆（或更新）源码到 `~/.local/share/agent-ports`
2. 安装全局命令行 `~/.local/bin/agent-ports`
3. 检测到 Antigravity 时，自动挂载插件到 `~/.gemini/config/plugins/agent-ports`
4. 自动把 `agent-ports` Agent Skill 挂载到 `~/.agents/skills/` 以及本机已安装的 `~/.codex/skills/`、`~/.claude/skills/`、`~/.gemini/skills/`

> **Antigravity 启用方式**：打开 **Plugins → Installed** 开启 **Agent Ports**，重启一次桌面端即可在右侧辅助面板看到。

### 免安装直接体验

```bash
npx github:suu1923/agent-ports
npx github:suu1923/agent-ports serve --open
```

### 卸载

```bash
curl -fsSL https://raw.githubusercontent.com/suu1923/agent-ports/main/scripts/install.sh | bash -s -- --uninstall
```

---

## 常用命令

```bash
agent-ports                     # 表格展示所有运行中的 AI 常驻服务与端口
agent-ports --json              # 输出 JSON，方便脚本或 Agent 解析
agent-ports --port 9889         # 按端口号筛选
agent-ports --client codex      # 按 AI 客户端筛选
agent-ports stop :9889          # 按端口或 PID 安全停止 AI 子服务
agent-ports serve --open        # 在浏览器打开同款实时 Web 监控面板
```

### 注册为 MCP Server（可选）

```bash
# Codex
codex mcp add agent-ports -- node "$HOME/.local/share/agent-ports/mcp/server.mjs"

# Claude Code
claude mcp add agent-ports -- node "$HOME/.local/share/agent-ports/mcp/server.mjs"

# Gemini CLI
gemini mcp add agent-ports node "$HOME/.local/share/agent-ports/mcp/server.mjs"
```

## 开源协议

[MIT](LICENSE)
