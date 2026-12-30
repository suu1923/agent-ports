#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBackgroundTaskLogTail } from '../sidecars/running-tasks/lib/background-tasks.mjs';
import { stopAiServiceProcess } from '../sidecars/running-tasks/lib/process-ports.mjs';
import { getServicesSnapshot } from '../sidecars/running-tasks/lib/task-monitor.mjs';
import { startStandaloneServer } from '../sidecars/running-tasks/main.mjs';

const CURRENT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const PACKAGE_JSON_PATH = join(CURRENT_DIRECTORY, '..', 'package.json');
const DEFAULT_WEB_PORT = 4791;

function readPackageVersion() {
  try {
    const manifest = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'));
    return manifest.version || '1.0.0';
  } catch (exception) {
    return '1.0.0';
  }
}

function formatDuration(durationMilliseconds) {
  const totalSeconds = Math.max(0, Math.floor((durationMilliseconds || 0) / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  if (totalMinutes < 60) {
    return `${totalMinutes}m ${String(remainingSeconds).padStart(2, '0')}s`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return `${totalHours}h ${String(remainingMinutes).padStart(2, '0')}m`;
  }
  const totalDays = Math.floor(totalHours / 24);
  const remainingHours = totalHours % 24;
  return `${totalDays}d ${remainingHours}h`;
}

function parseCliArguments(rawArguments) {
  const parsedOptions = {
    command: 'ls',
    positionals: [],
    json: false,
    client: '',
    portFilter: 0,
    servePort: DEFAULT_WEB_PORT,
    openBrowser: false,
    help: false,
    version: false,
  };

  let argumentIndex = 0;
  const knownCommands = new Set(['ls', 'list', 'serve', 'stop', 'log', 'mcp', 'help']);
  if (rawArguments.length > 0 && !rawArguments[0].startsWith('-') && knownCommands.has(rawArguments[0])) {
    parsedOptions.command = rawArguments[0] === 'list' ? 'ls' : rawArguments[0];
    argumentIndex = 1;
  }

  while (argumentIndex < rawArguments.length) {
    const currentArgument = rawArguments[argumentIndex];
    if (currentArgument === '--json') {
      parsedOptions.json = true;
    } else if (currentArgument === '--open') {
      parsedOptions.openBrowser = true;
    } else if (currentArgument === '-h' || currentArgument === '--help') {
      parsedOptions.help = true;
    } else if (currentArgument === '-v' || currentArgument === '--version') {
      parsedOptions.version = true;
    } else if (currentArgument === '--client' && argumentIndex + 1 < rawArguments.length) {
      argumentIndex += 1;
      parsedOptions.client = String(rawArguments[argumentIndex] || '').trim().toLowerCase();
    } else if (currentArgument === '--port' && argumentIndex + 1 < rawArguments.length) {
      argumentIndex += 1;
      const parsedPort = Number.parseInt(rawArguments[argumentIndex], 10) || 0;
      if (parsedOptions.command === 'serve') {
        parsedOptions.servePort = parsedPort || DEFAULT_WEB_PORT;
      } else {
        parsedOptions.portFilter = parsedPort;
      }
    } else if (!currentArgument.startsWith('-')) {
      parsedOptions.positionals.push(currentArgument);
    }
    argumentIndex += 1;
  }

  return parsedOptions;
}

function printHelpMessage() {
  const version = readPackageVersion();
  console.log(`running-task v${version} — Live monitor for persistent services & open ports started by AI coding clients

Usage:
  running-task [ls] [options]          List running AI services & open TCP ports
  running-task serve [--port N] [--open]
                                       Start the local Web Dashboard (default port 4791)
  running-task stop <pid|port>         Safely send SIGTERM to a verified AI-owned service
  running-task log <conversationId> <stepIndex>
                                       Print the tail of an Antigravity service log
  running-task mcp                     Start the stdio MCP server (for Codex / Gemini / Claude / Cursor)

Options:
  --json                               Output machine-readable JSON
  --client <name>                      Filter by client (antigravity, codex, gemini, claude, cursor, opencode)
  --port <number>                      Filter by listening port (or bind port for \`serve\`)
  --open                               Open the dashboard in the default browser (with \`serve\`)
  -v, --version                        Print version
  -h, --help                           Show this help message
`);
}

function padCell(text, width) {
  const rawString = String(text ?? '');
  if (rawString.length >= width) {
    return `${rawString.slice(0, Math.max(1, width - 1))}…`;
  }
  return rawString.padEnd(width, ' ');
}

function printServicesTable(snapshot, services) {
  if (services.length === 0) {
    console.log('No persistent AI services or open ports detected.');
    return;
  }

  const useColor = Boolean(process.stdout.isTTY);
  const green = (text) => (useColor ? `\x1b[32m${text}\x1b[0m` : text);
  const cyan = (text) => (useColor ? `\x1b[36m${text}\x1b[0m` : text);
  const dim = (text) => (useColor ? `\x1b[2m${text}\x1b[0m` : text);
  const bold = (text) => (useColor ? `\x1b[1m${text}\x1b[0m` : text);

  console.log(
    bold(`Active AI Services: ${services.length}`)
    + dim(`  |  Open Ports: ${snapshot.summary.openPortCount}  |  Checked: ${new Date(snapshot.fetchedAt).toLocaleTimeString()}`)
  );
  console.log('');

  const headerLine = [
    padCell('PORT', 9),
    padCell('CLIENT', 12),
    padCell('PROJECT', 16),
    padCell('PID', 8),
    padCell('UPTIME', 10),
    'SERVICE / ORIGIN CONVERSATION',
  ].join(' ');
  console.log(dim(headerLine));
  console.log(dim('-'.repeat(92)));

  const currentTimeMilliseconds = Date.now();
  for (const service of services) {
    const portLabel = service.ports.length > 0
      ? service.ports.map((portItem) => `:${portItem.port}`).join(',')
      : '-';
    const uptimeLabel = service.startedTimestampMilliseconds > 0
      ? formatDuration(currentTimeMilliseconds - service.startedTimestampMilliseconds)
      : '-';
    const pidLabel = service.rootPid > 0 ? String(service.rootPid) : '-';
    const projectLabel = service.projectName || 'unassigned';
    const originSuffix = service.conversationTitle
      ? `  ${dim('<-')} ${cyan(service.conversationTitle)}`
      : (service.sourceType === 'orphan_process' ? `  ${dim('(unlinked process)')}` : '');

    console.log(
      `${green(padCell(portLabel, 9))} `
      + `${padCell(service.clientLabel, 12)} `
      + `${padCell(projectLabel, 16)} `
      + `${padCell(pidLabel, 8)} `
      + `${padCell(uptimeLabel, 10)} `
      + `${service.title}${originSuffix}`
    );
  }
}

function openUrlInBrowser(targetUrl) {
  const openerCommand = process.platform === 'darwin'
    ? 'open'
    : (process.platform === 'win32' ? 'cmd' : 'xdg-open');
  const openerArgs = process.platform === 'win32' ? ['/c', 'start', '', targetUrl] : [targetUrl];
  execFile(openerCommand, openerArgs, (exception) => {
    if (exception) {
      console.warn(`Could not auto-open browser: ${exception.message}`);
    }
  });
}

async function runCli() {
  const options = parseCliArguments(process.argv.slice(2));

  if (options.version) {
    console.log(readPackageVersion());
    return;
  }

  if (options.help || options.command === 'help') {
    printHelpMessage();
    return;
  }

  if (options.command === 'mcp') {
    await import('../mcp/server.mjs');
    return;
  }

  if (options.command === 'serve') {
    const serverInfo = await startStandaloneServer({ port: options.servePort });
    const dashboardUrl = `http://${serverInfo.host}:${serverInfo.port}`;
    console.log(`Services & Ports dashboard running at ${dashboardUrl}`);
    console.log('Press Ctrl+C to stop.');
    if (options.openBrowser) {
      openUrlInBrowser(dashboardUrl);
    }
    return;
  }

  if (options.command === 'log') {
    const [conversationId, stepIndex] = options.positionals;
    if (!conversationId || !stepIndex) {
      console.error('Usage: running-task log <conversationId> <stepIndex>');
      process.exit(1);
    }
    const logResult = readBackgroundTaskLogTail(conversationId, stepIndex);
    if (options.json) {
      console.log(JSON.stringify(logResult, null, 2));
      return;
    }
    if (!logResult.exists) {
      console.error(`Log file not found: ${logResult.logUri}`);
      process.exit(1);
    }
    process.stdout.write(logResult.content);
    return;
  }

  if (options.command === 'stop') {
    const rawTarget = options.positionals[0] || (options.portFilter ? String(options.portFilter) : '');
    if (!rawTarget) {
      console.error('Usage: running-task stop <pid|port>');
      process.exit(1);
    }
    const normalizedTarget = rawTarget.replace(/^:/, '');
    const numericTarget = Number.parseInt(normalizedTarget, 10);
    if (!Number.isFinite(numericTarget) || numericTarget <= 0) {
      console.error(`Invalid PID or port: ${rawTarget}`);
      process.exit(1);
    }

    const snapshot = await getServicesSnapshot({ forceRefresh: true });
    const matchedByPort = snapshot.services.find((service) =>
      service.ports.some((portItem) => portItem.port === numericTarget)
    );
    const stopParams = rawTarget.startsWith(':') || matchedByPort
      ? { port: numericTarget }
      : { rootPid: numericTarget };

    const stopResult = await stopAiServiceProcess(stopParams);
    if (options.json) {
      console.log(JSON.stringify(stopResult, null, 2));
      return;
    }
    console.log(
      `Stopped ${stopResult.clientLabel} service PID ${stopResult.rootPid}`
      + (stopResult.ports.length > 0 ? ` (ports: ${stopResult.ports.map((portNumber) => `:${portNumber}`).join(', ')})` : '')
    );
    return;
  }

  const snapshot = await getServicesSnapshot({ forceRefresh: true });
  let filteredServices = snapshot.services;

  if (options.client) {
    filteredServices = filteredServices.filter(
      (service) => service.clientId.toLowerCase() === options.client
    );
  }
  if (options.portFilter > 0) {
    filteredServices = filteredServices.filter((service) =>
      service.ports.some((portItem) => portItem.port === options.portFilter)
    );
  }

  if (options.json) {
    console.log(JSON.stringify({
      ...snapshot,
      services: filteredServices,
    }, null, 2));
    return;
  }

  printServicesTable(snapshot, filteredServices);
}

runCli().catch((exception) => {
  console.error(`Error: ${exception instanceof Error ? exception.message : String(exception)}`);
  process.exit(1);
});
