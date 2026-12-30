#!/usr/bin/env node
/**
 * Zero-dependency stdio MCP server exposing running AI services & open TCP ports
 * to Codex, Gemini CLI, Claude Code, Cursor, Antigravity, and any MCP client.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBackgroundTaskLogTail } from '../sidecars/agent-ports/lib/background-tasks.mjs';
import { stopAiServiceProcess } from '../sidecars/agent-ports/lib/process-ports.mjs';
import { getServicesSnapshot, invalidateServicesSnapshotCache } from '../sidecars/agent-ports/lib/task-monitor.mjs';

const CURRENT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const PACKAGE_JSON_PATH = join(CURRENT_DIRECTORY, '..', 'package.json');
const MCP_PROTOCOL_VERSION = '2024-11-05';

function readServerVersion() {
  try {
    const manifest = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    return manifest.version || '1.0.0';
  } catch (exception) {
    return '1.0.0';
  }
}

const TOOL_DEFINITIONS = [
  {
    name: 'list_agent_ports',
    description: 'List persistent daemon services and open TCP listening ports started by AI coding clients (Antigravity, Codex, Gemini CLI, Claude Code), including PID, project, and originating conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        client: {
          type: 'string',
          description: 'Optional client filter: antigravity, codex, gemini, claude, cursor, or opencode.',
        },
        port: {
          type: 'integer',
          description: 'Optional TCP port number to filter by (e.g. 9889 or 3000).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'read_service_log',
    description: 'Read the trailing lines of an Antigravity background service log file.',
    inputSchema: {
      type: 'object',
      required: ['conversationId', 'stepIndex'],
      properties: {
        conversationId: {
          type: 'string',
          description: 'UUID of the Antigravity conversation that started the service.',
        },
        stepIndex: {
          type: 'integer',
          description: 'Step index of the background service task.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stop_service',
    description: 'Safely send SIGTERM to a verified persistent service process owned by a supported AI client, identified by rootPid or listening port.',
    inputSchema: {
      type: 'object',
      properties: {
        rootPid: {
          type: 'integer',
          description: 'Root PID of the AI-owned service to stop.',
        },
        port: {
          type: 'integer',
          description: 'Listening TCP port of the AI-owned service to stop.',
        },
      },
      additionalProperties: false,
    },
  },
];

function writeJsonRpcMessage(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function writeJsonRpcResult(requestId, result) {
  writeJsonRpcMessage({
    jsonrpc: '2.0',
    id: requestId,
    result,
  });
}

function writeJsonRpcError(requestId, code, message) {
  writeJsonRpcMessage({
    jsonrpc: '2.0',
    id: requestId,
    error: { code, message },
  });
}

async function executeToolCall(toolName, toolArguments) {
  if (toolName === 'list_agent_ports' || toolName === 'list_running_services') {
    const snapshot = await getServicesSnapshot({ forceRefresh: true });
    let services = snapshot.services;
    const requestedClient = typeof toolArguments?.client === 'string'
      ? toolArguments.client.trim().toLowerCase()
      : '';
    const requestedPort = Number.parseInt(String(toolArguments?.port || 0), 10) || 0;

    if (requestedClient) {
      services = services.filter((service) => service.clientId === requestedClient);
    }
    if (requestedPort > 0) {
      services = services.filter((service) =>
        service.ports.some((portItem) => portItem.port === requestedPort)
      );
    }

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            fetchedAt: snapshot.fetchedAt,
            summary: snapshot.summary,
            services,
          }, null, 2),
        },
      ],
    };
  }

  if (toolName === 'read_service_log') {
    const logResult = readBackgroundTaskLogTail(toolArguments?.conversationId, toolArguments?.stepIndex);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(logResult, null, 2),
        },
      ],
    };
  }

  if (toolName === 'stop_service') {
    const stopResult = await stopAiServiceProcess({
      rootPid: toolArguments?.rootPid,
      port: toolArguments?.port,
    });
    invalidateServicesSnapshotCache();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(stopResult, null, 2),
        },
      ],
    };
  }

  throw new Error(`Unknown tool: ${toolName}`);
}

async function handleJsonRpcMessage(message) {
  if (!message || typeof message !== 'object' || !message.method) {
    return;
  }

  const requestId = message.id;
  const isNotification = requestId === undefined || requestId === null;

  if (message.method === 'notifications/initialized') {
    return;
  }

  if (message.method === 'initialize') {
    if (!isNotification) {
      writeJsonRpcResult(requestId, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: 'agent-ports',
          version: readServerVersion(),
        },
      });
    }
    return;
  }

  if (message.method === 'ping') {
    if (!isNotification) {
      writeJsonRpcResult(requestId, {});
    }
    return;
  }

  if (message.method === 'tools/list') {
    if (!isNotification) {
      writeJsonRpcResult(requestId, { tools: TOOL_DEFINITIONS });
    }
    return;
  }

  if (message.method === 'tools/call') {
    const toolName = message.params?.name;
    const toolArguments = message.params?.arguments || {};
    try {
      const toolResult = await executeToolCall(toolName, toolArguments);
      if (!isNotification) {
        writeJsonRpcResult(requestId, toolResult);
      }
    } catch (exception) {
      if (!isNotification) {
        writeJsonRpcResult(requestId, {
          isError: true,
          content: [
            {
              type: 'text',
              text: exception instanceof Error ? exception.message : String(exception),
            },
          ],
        });
      }
    }
    return;
  }

  if (!isNotification) {
    writeJsonRpcError(requestId, -32601, `Method not found: ${message.method}`);
  }
}

let inputBuffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  inputBuffer += chunk;
  while (true) {
    const newlineIndex = inputBuffer.indexOf('\n');
    if (newlineIndex === -1) {
      break;
    }
    const rawLine = inputBuffer.slice(0, newlineIndex).trim();
    inputBuffer = inputBuffer.slice(newlineIndex + 1);
    if (!rawLine) {
      continue;
    }
    try {
      const parsedMessage = JSON.parse(rawLine);
      handleJsonRpcMessage(parsedMessage).catch((exception) => {
        console.error('[agent-ports-mcp] Unhandled handler error:', exception.message);
      });
    } catch (exception) {
      writeJsonRpcError(null, -32700, `Parse error: ${exception.message}`);
    }
  }
});
