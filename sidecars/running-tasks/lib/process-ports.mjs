import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const COMMAND_TIMEOUT_MILLISECONDS = 4500;
const cachedCwdByPid = new Map();

const CLIENT_HOST_DEFINITIONS = [
  {
    clientId: 'antigravity',
    clientLabel: 'Antigravity',
    matchesHostCommand(commandText) {
      return commandText.includes('Antigravity.app/Contents/Resources/bin/language_server')
        || (commandText.includes('language_server') && commandText.includes('antigravity'));
    },
  },
  {
    clientId: 'codex',
    clientLabel: 'Codex',
    matchesHostCommand(commandText) {
      if (isInternalHelperCommand(commandText)) {
        return false;
      }
      return /(?:^|[\s/])codex(?:\s|$)/.test(commandText)
        || commandText.includes('@openai/codex')
        || commandText.includes('/codex-cli/');
    },
  },
  {
    clientId: 'gemini',
    clientLabel: 'Gemini CLI',
    matchesHostCommand(commandText) {
      if (commandText.includes('Gemini.app') || commandText.includes('GeminiAppLauncher') || isInternalHelperCommand(commandText)) {
        return false;
      }
      return commandText.includes('@google/gemini-cli')
        || /(?:^|[\s/])gemini(?:\s|$)/.test(commandText);
    },
  },
  {
    clientId: 'claude',
    clientLabel: 'Claude Code',
    matchesHostCommand(commandText) {
      if (commandText.includes('Claude.app') || isInternalHelperCommand(commandText)) {
        return false;
      }
      return commandText.includes('@anthropic-ai/claude-code')
        || /(?:^|[\s/])claude(?:\s|$)/.test(commandText);
    },
  },
  {
    clientId: 'cursor',
    clientLabel: 'Cursor',
    matchesHostCommand(commandText) {
      if (isInternalHelperCommand(commandText)) {
        return false;
      }
      return /(?:^|[\s/])cursor-agent(?:\s|$)/.test(commandText);
    },
  },
  {
    clientId: 'opencode',
    clientLabel: 'OpenCode',
    matchesHostCommand(commandText) {
      if (isInternalHelperCommand(commandText)) {
        return false;
      }
      return /(?:^|[\s/])opencode(?:\s|$)/.test(commandText);
    },
  },
];

const INTERNAL_HELPER_MARKERS = [
  'Antigravity Helper',
  'sidecar_sdk/register_loader.js',
  'crashpad_handler',
  'Aperitif Renderer',
  'Codex Helper',
  'SkyComputerUseClient',
  'codex-code-mode-host',
  'codex-security',
  'chrome-extension://',
  'pid-update-loop',
  'chrome-devtools-mcp',
  'runningTask/bin/cli.mjs',
  'runningTask/mcp/server.mjs',
];

function isInternalHelperCommand(commandText) {
  return INTERNAL_HELPER_MARKERS.some((marker) => commandText.includes(marker));
}

function classifyClientHost(commandText) {
  for (const definition of CLIENT_HOST_DEFINITIONS) {
    if (definition.matchesHostCommand(commandText)) {
      return {
        clientId: definition.clientId,
        clientLabel: definition.clientLabel,
      };
    }
  }
  return null;
}

function parseElapsedTimeToMilliseconds(elapsedText) {
  const trimmed = String(elapsedText || '').trim();
  if (!trimmed) {
    return 0;
  }
  let days = 0;
  let clockPart = trimmed;
  const daySplitIndex = trimmed.indexOf('-');
  if (daySplitIndex > 0) {
    days = Number.parseInt(trimmed.slice(0, daySplitIndex), 10) || 0;
    clockPart = trimmed.slice(daySplitIndex + 1);
  }
  const segments = clockPart.split(':').map((segment) => Number.parseInt(segment, 10) || 0);
  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  if (segments.length === 3) {
    [hours, minutes, seconds] = segments;
  } else if (segments.length === 2) {
    [minutes, seconds] = segments;
  } else if (segments.length === 1) {
    [seconds] = segments;
  }
  return ((((days * 24) + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

async function listProcessTable() {
  const { stdout } = await execFileAsync(
    'ps',
    ['-eo', 'pid=,ppid=,etime=,command='],
    { timeout: COMMAND_TIMEOUT_MILLISECONDS, maxBuffer: 6 * 1024 * 1024 }
  );

  const processesByPid = new Map();
  const childrenByParentPid = new Map();
  const clientHostByPid = new Map();

  for (const rawLine of stdout.split('\n')) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine) {
      continue;
    }
    const lineMatch = /^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(trimmedLine);
    if (!lineMatch) {
      continue;
    }
    const pid = Number.parseInt(lineMatch[1], 10);
    const parentPid = Number.parseInt(lineMatch[2], 10);
    const elapsedText = lineMatch[3];
    const command = lineMatch[4].trim();

    processesByPid.set(pid, {
      pid,
      parentPid,
      elapsedText,
      elapsedMilliseconds: parseElapsedTimeToMilliseconds(elapsedText),
      command,
    });

    if (!childrenByParentPid.has(parentPid)) {
      childrenByParentPid.set(parentPid, []);
    }
    childrenByParentPid.get(parentPid).push(pid);

    const matchedHost = classifyClientHost(command);
    if (matchedHost) {
      clientHostByPid.set(pid, matchedHost);
    }
  }

  return { processesByPid, childrenByParentPid, clientHostByPid };
}

function collectDescendantPids(rootPid, childrenByParentPid, clientHostByPid) {
  const visitedPids = new Set();
  const pendingStack = [rootPid];

  while (pendingStack.length > 0) {
    const currentPid = pendingStack.pop();
    if (visitedPids.has(currentPid)) {
      continue;
    }
    // Stop walking if we encounter a nested AI client host so its own services are attributed to it.
    if (currentPid !== rootPid && clientHostByPid.has(currentPid)) {
      continue;
    }
    visitedPids.add(currentPid);
    const directChildren = childrenByParentPid.get(currentPid) || [];
    for (const childPid of directChildren) {
      pendingStack.push(childPid);
    }
  }

  return visitedPids;
}

function buildBrowserUrl(hostText, portNumber) {
  const normalizedHost = (!hostText || hostText === '*' || hostText === '0.0.0.0' || hostText === '[::]' || hostText === '::')
    ? '127.0.0.1'
    : hostText.replace(/^\[|\]$/g, '');
  return `http://${normalizedHost}:${portNumber}`;
}

async function listListeningTcpPortsViaLsof(targetPids) {
  const portsByPid = new Map();
  if (!targetPids || targetPids.length === 0) {
    return portsByPid;
  }
  let stdout = '';
  try {
    // Scope lsof to only the AI clients' child PIDs instead of scanning every OS process.
    const result = await execFileAsync(
      'lsof',
      ['-nP', '-a', '-p', targetPids.join(','), '-iTCP', '-sTCP:LISTEN'],
      { timeout: COMMAND_TIMEOUT_MILLISECONDS, maxBuffer: 4 * 1024 * 1024 }
    );
    stdout = result.stdout || '';
  } catch (exception) {
    // lsof exits with status 1 when none of the targeted PIDs currently hold a LISTEN socket.
    stdout = typeof exception?.stdout === 'string' ? exception.stdout : '';
    if (!stdout && exception?.code === 'ENOENT') {
      return null;
    }
    if (!stdout) {
      return portsByPid;
    }
  }

  const lines = stdout.split('\n');
  for (let lineIndex = 1; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex].trim();
    if (!line) {
      continue;
    }
    const columns = line.split(/\s+/);
    if (columns.length < 9) {
      continue;
    }
    const pid = Number.parseInt(columns[1], 10);
    if (!Number.isFinite(pid)) {
      continue;
    }
    const endpointField = columns[8];
    const portMatch = /^(.*):(\d+)$/.exec(endpointField);
    if (!portMatch) {
      continue;
    }
    const bindHost = portMatch[1] || '*';
    const portNumber = Number.parseInt(portMatch[2], 10);
    if (!Number.isFinite(portNumber) || portNumber <= 0) {
      continue;
    }

    if (!portsByPid.has(pid)) {
      portsByPid.set(pid, []);
    }
    portsByPid.get(pid).push({
      port: portNumber,
      bindHost,
      address: endpointField,
      pid,
      url: buildBrowserUrl(bindHost, portNumber),
    });
  }

  return portsByPid;
}

async function listListeningTcpPortsViaSs() {
  const portsByPid = new Map();
  let stdout = '';
  try {
    const result = await execFileAsync(
      'ss',
      ['-ltnpH'],
      { timeout: COMMAND_TIMEOUT_MILLISECONDS, maxBuffer: 4 * 1024 * 1024 }
    );
    stdout = result.stdout || '';
  } catch (exception) {
    return portsByPid;
  }

  for (const rawLine of stdout.split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const columns = line.split(/\s+/);
    if (columns.length < 5) {
      continue;
    }
    const localAddress = columns[3];
    const portMatch = /^(.*):(\d+)$/.exec(localAddress);
    if (!portMatch) {
      continue;
    }
    const bindHost = portMatch[1] || '*';
    const portNumber = Number.parseInt(portMatch[2], 10);
    const pidPattern = /pid=(\d+)/g;
    let pidMatch = pidPattern.exec(line);
    while (pidMatch) {
      const pid = Number.parseInt(pidMatch[1], 10);
      if (Number.isFinite(pid)) {
        if (!portsByPid.has(pid)) {
          portsByPid.set(pid, []);
        }
        portsByPid.get(pid).push({
          port: portNumber,
          bindHost,
          address: localAddress,
          pid,
          url: buildBrowserUrl(bindHost, portNumber),
        });
      }
      pidMatch = pidPattern.exec(line);
    }
  }

  return portsByPid;
}

async function listListeningTcpPortsByPid(targetPids) {
  const lsofResult = await listListeningTcpPortsViaLsof(targetPids);
  if (lsofResult !== null) {
    return lsofResult;
  }
  return listListeningTcpPortsViaSs();
}

async function listWorkingDirectoriesByPid(targetPids) {
  const cwdByPid = new Map();
  if (!targetPids || targetPids.length === 0) {
    cachedCwdByPid.clear();
    return cwdByPid;
  }

  const activePidSet = new Set(targetPids);
  for (const cachedPid of cachedCwdByPid.keys()) {
    if (!activePidSet.has(cachedPid)) {
      cachedCwdByPid.delete(cachedPid);
    }
  }

  const uncachedPids = [];
  for (const targetPid of targetPids) {
    if (cachedCwdByPid.has(targetPid)) {
      cwdByPid.set(targetPid, cachedCwdByPid.get(targetPid));
    } else {
      uncachedPids.push(targetPid);
    }
  }

  if (uncachedPids.length === 0) {
    return cwdByPid;
  }

  let stdout = '';
  try {
    const result = await execFileAsync(
      'lsof',
      ['-a', '-d', 'cwd', '-Fn', '-p', uncachedPids.join(',')],
      { timeout: COMMAND_TIMEOUT_MILLISECONDS, maxBuffer: 2 * 1024 * 1024 }
    );
    stdout = result.stdout || '';
  } catch (exception) {
    stdout = typeof exception?.stdout === 'string' ? exception.stdout : '';
    if (!stdout) {
      return cwdByPid;
    }
  }

  let currentPid = 0;
  for (const rawLine of stdout.split('\n')) {
    if (rawLine.startsWith('p')) {
      currentPid = Number.parseInt(rawLine.slice(1), 10) || 0;
    } else if (rawLine.startsWith('n') && currentPid > 0) {
      const directoryPath = rawLine.slice(1).trim();
      if (directoryPath && !cwdByPid.has(currentPid)) {
        cwdByPid.set(currentPid, directoryPath);
        cachedCwdByPid.set(currentPid, directoryPath);
      }
    }
  }

  return cwdByPid;
}

function deduplicatePortEntries(rawPortEntries) {
  const seenPorts = new Map();
  for (const entry of rawPortEntries) {
    const existing = seenPorts.get(entry.port);
    // Prefer IPv4 / loopback addresses over wildcard IPv6 duplicates on the same port.
    if (!existing || (existing.bindHost === '[::]' && entry.bindHost !== '[::]')) {
      seenPorts.set(entry.port, entry);
    }
  }
  return Array.from(seenPorts.values()).sort((leftEntry, rightEntry) => leftEntry.port - rightEntry.port);
}

/**
 * Discovers live child processes spawned by supported AI coding clients
 * (Antigravity, Codex, Gemini CLI, Claude Code, Cursor, OpenCode) along with
 * their real TCP listening ports and working directories.
 */
export async function inspectAiClientChildProcesses() {
  const { processesByPid, childrenByParentPid, clientHostByPid } = await listProcessTable();
  if (clientHostByPid.size === 0) {
    return [];
  }

  const candidateRoots = [];
  const seenRootPids = new Set();

  for (const [hostPid, clientInfo] of clientHostByPid.entries()) {
    const directChildren = childrenByParentPid.get(hostPid) || [];
    for (const childPid of directChildren) {
      if (seenRootPids.has(childPid) || clientHostByPid.has(childPid)) {
        continue;
      }
      const processInfo = processesByPid.get(childPid);
      if (!processInfo || isInternalHelperCommand(processInfo.command)) {
        continue;
      }
      seenRootPids.add(childPid);
      candidateRoots.push({
        ...processInfo,
        clientId: clientInfo.clientId,
        clientLabel: clientInfo.clientLabel,
      });
    }
  }

  if (candidateRoots.length === 0) {
    cachedCwdByPid.clear();
    return [];
  }

  const descendantsByRootPid = new Map();
  const allCandidatePids = new Set();
  for (const rootProcess of candidateRoots) {
    const descendantPids = collectDescendantPids(rootProcess.pid, childrenByParentPid, clientHostByPid);
    descendantsByRootPid.set(rootProcess.pid, descendantPids);
    for (const pid of descendantPids) {
      allCandidatePids.add(pid);
    }
  }

  const [portsByPid, cwdByPid] = await Promise.all([
    listListeningTcpPortsByPid(Array.from(allCandidatePids)),
    listWorkingDirectoriesByPid(candidateRoots.map((processInfo) => processInfo.pid)),
  ]);

  const currentTimeMilliseconds = Date.now();
  const inspectedProcesses = [];

  for (const rootProcess of candidateRoots) {
    const descendantPids = descendantsByRootPid.get(rootProcess.pid) || new Set([rootProcess.pid]);
    const collectedPorts = [];
    const descendantCommands = [];

    for (const descendantPid of descendantPids) {
      const descendantInfo = processesByPid.get(descendantPid);
      if (descendantInfo) {
        descendantCommands.push(descendantInfo.command);
      }
      const pidPorts = portsByPid.get(descendantPid);
      if (pidPorts) {
        for (const portEntry of pidPorts) {
          collectedPorts.push(portEntry);
        }
      }
    }

    const listeningPorts = deduplicatePortEntries(collectedPorts);
    const workingDirectory = cwdByPid.get(rootProcess.pid) || '';
    const estimatedStartedMilliseconds = rootProcess.elapsedMilliseconds > 0
      ? currentTimeMilliseconds - rootProcess.elapsedMilliseconds
      : 0;

    inspectedProcesses.push({
      rootPid: rootProcess.pid,
      parentPid: rootProcess.parentPid,
      clientId: rootProcess.clientId,
      clientLabel: rootProcess.clientLabel,
      command: rootProcess.command,
      descendantPids: Array.from(descendantPids),
      descendantCommands,
      workingDirectory,
      listeningPorts,
      elapsedMilliseconds: rootProcess.elapsedMilliseconds,
      estimatedStartedMilliseconds,
    });
  }

  return inspectedProcesses;
}

/**
 * Safely sends SIGTERM to a verified non-helper child service owned by a supported
 * AI coding client, identified by either rootPid or listening port number.
 */
export async function stopAiServiceProcess({ rootPid, port }) {
  const numericPid = rootPid !== undefined && rootPid !== null ? Number.parseInt(String(rootPid), 10) : 0;
  const numericPort = port !== undefined && port !== null ? Number.parseInt(String(port), 10) : 0;

  if ((!Number.isFinite(numericPid) || numericPid <= 1) && (!Number.isFinite(numericPort) || numericPort <= 0)) {
    throw new Error('Provide a valid rootPid or listening port.');
  }

  const liveServices = await inspectAiClientChildProcesses();
  const matchedService = liveServices.find((service) => {
    if (numericPid > 1 && service.rootPid === numericPid) {
      return true;
    }
    if (numericPort > 0 && service.listeningPorts.some((portItem) => portItem.port === numericPort)) {
      return true;
    }
    return false;
  });

  if (!matchedService) {
    const targetDescriptor = numericPid > 1 ? `PID ${numericPid}` : `port ${numericPort}`;
    throw new Error(`${targetDescriptor} is not an active service owned by a supported AI client.`);
  }

  const terminatedPids = [];
  // Signal descendant listeners first so wrapper processes (npm exec, go run) release ports cleanly.
  const orderedPids = [
    ...matchedService.descendantPids.filter((pid) => pid !== matchedService.rootPid),
    matchedService.rootPid,
  ];

  for (const pid of orderedPids) {
    try {
      process.kill(pid, 'SIGTERM');
      terminatedPids.push(pid);
    } catch (exception) {
      if (exception.code !== 'ESRCH') {
        console.warn('[running-tasks] Failed to send SIGTERM to pid:', pid, exception.message);
      }
    }
  }

  return {
    ok: true,
    rootPid: matchedService.rootPid,
    clientId: matchedService.clientId,
    clientLabel: matchedService.clientLabel,
    ports: matchedService.listeningPorts.map((portItem) => portItem.port),
    terminatedPids,
  };
}
