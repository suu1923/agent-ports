<div align="center">

<img src="assets/logo.svg" width="76" alt="runningTask logo">

# runningTask — AI 客户端常驻服务与端口监控

**再也不会忘记是哪个 AI 对话开了 `:9889` 或 `:3000` 端口。**<br>
零外部依赖、纯本地运行，实时追踪 **Antigravity**、**Codex**、**Gemini CLI**、**Claude Code**、**Cursor**、**OpenCode** 启动的常驻服务与监听端口——精确标出真实端口、来源对话与项目，支持实时日志预览与一键安全停止。

[English](README.md) · **简体中文**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-339933)

</div>

---

## 解决什么痛点？

同时开着十几个 AI 对话开发时，AI 经常会在后台拉起各种常驻服务（Vite 前端、Spring Boot / Go 后端、Uvicorn / FastAPI、MCP 服务等）。过一会儿你看到某个端口被占用，往往想不起来：**这个端口是什么服务？是哪个对话开的？怎么去停掉？**

**runningTask** 把这些常驻服务和开放端口集中到一个清爽面板里：

- **真实端口探测**：结合系统进程树（`ps`）与实时监听端口（`lsof` / Linux `ss`），即使启动命令里没写 `--port`（如 `go run ./cmd/server`、`python3 server.py`）也能准确识别出监听端口。
- **溯源到具体对话与项目**：在 Antigravity 中即使来源对话已经进入 `IDLE`，也能准确标出**所属项目**和**来源对话标题**，点击卡片上的「进入对话」直接跳转过去。
- **屏蔽临时任务噪音**：自动忽略普通构建、单次脚本和定时器，只聚焦常驻服务和监听端口的进程（包含未关联会话的残留进程）。
- **一站式操作**：点击 `:端口` 直接打开浏览器访问，点击日志按钮原地展开实时日志，点击停止按钮（二次确认）安全终止该 AI 子服务进程。
- **多 AI 客户端适配**：一个仓库同时提供 **Antigravity 原生侧边栏插件**、**浏览器独立面板**、**终端 CLI**、**跨客户端 Agent Skill** 和 **stdio MCP Server**。

---

## 一句话安装

```bash
curl -fsSL https://raw.githubusercontent.com/suu1923/runningTask/main/scripts/install.sh | bash
```

安装脚本会自动完成：
1. 克隆（或更新）源码到 `~/.local/share/runningTask`
2. 安装全局命令行工具 `~/.local/bin/running-task`
3. 检测到 Antigravity 时，自动挂载侧边栏插件到 `~/.gemini/config/plugins/agy-running-tasks`
4. 自动把 `running-services` Agent Skill 挂载到 `~/.agents/skills/` 以及本机已安装的 `~/.codex/skills/`、`~/.claude/skills/`、`~/.gemini/skills/`

> **Antigravity 启用方式**：在 Antigravity 左侧 **Plugins → Installed** 中开启 **Services & Ports**，重启一次桌面端即可在右侧辅助面板看到。

### 免安装直接体验

```bash
npx github:suu1923/runningTask
npx github:suu1923/runningTask serve --open
```

### 卸载

```bash
curl -fsSL https://raw.githubusercontent.com/suu1923/runningTask/main/scripts/install.sh | bash -s -- --uninstall
```

---

## 常用方式

### 1. 终端 CLI（适用于 Codex / Gemini CLI / Claude Code / 任意终端）

```bash
running-task                     # 表格展示所有运行中的 AI 常驻服务与端口
running-task --json              # 输出 JSON，方便脚本或 Agent 解析
running-task --port 9889         # 按端口号筛选
running-task --client codex      # 按 AI 客户端筛选
running-task stop :9889          # 按端口或 PID 安全停止 AI 子服务
running-task serve --open        # 在浏览器打开同款实时 Web 监控面板
```

### 2. 注册为 MCP Server（可选）

一条命令接入 Codex / Claude Code / Gemini CLI，让 AI 自己查端口、看日志、停服务：

```bash
# Codex
codex mcp add running-task -- node "$HOME/.local/share/runningTask/mcp/server.mjs"

# Claude Code
claude mcp add running-task -- node "$HOME/.local/share/runningTask/mcp/server.mjs"

# Gemini CLI
gemini mcp add running-task node "$HOME/.local/share/runningTask/mcp/server.mjs"
```

---

## 安全与隐私说明

- **100% 纯本地运行、零 Token 消耗**：不调用大模型，不上传任何本地会话或进程信息。
- **只读数据库访问**：所有 Antigravity 会话数据库均以只读模式打开，并按文件修改时间增量缓存。
- **受限停止范围**：停止接口仅允许向受支持 AI 客户端下属的非辅助子服务进程发送 `SIGTERM`，不会误杀无关系统进程。

## 开源协议

[MIT](LICENSE)
