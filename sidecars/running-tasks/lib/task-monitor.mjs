import { scanRunningBackgroundTasks } from './background-tasks.mjs';
import { getConversationById, hasLanguageServerEnvironment } from './conversation-client.mjs';
import { inspectAiClientChildProcesses } from './process-ports.mjs';
import {
  loadProjectDirectory,
  resolveProjectByWorkingDirectory,
  resolveProjectMetadata,
} from './project-resolver.mjs';

const SNAPSHOT_CACHE_TTL_MILLISECONDS = 15000;
const MINIMUM_MATCH_SCORE = 20;
const PORT_FALLBACK_PATTERNS = [
  /--(?:server\.)?port(?:=|\s+)(\d{2,5})\b/gi,
  /(?:^|\s)-p\s+(\d{2,5})\b/gi,
  /\b(?:VITE_PORT|PORT|SERVER_PORT)=(\d{2,5})\b/g,
  /https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0):(\d{2,5})\b/gi,
];

let cachedSnapshot = null;
let cachedSnapshotAt = 0;
let snapshotInFlightPromise = null;

function extractTokens(commandText) {
  return String(commandText || '')
    .toLowerCase()
    .split(/[\s"'`;&|]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !['cd', 'export', 'and', '&&', '||', 'true', 'false'].includes(token));
}

function extractDeclaredPorts(commandText, logPreviewText) {
  const portNumbers = new Set();
  const combinedText = `${commandText || ''}\n${logPreviewText || ''}`;

  for (const pattern of PORT_FALLBACK_PATTERNS) {
    pattern.lastIndex = 0;
    let match = pattern.exec(combinedText);
    while (match) {
      const parsedPort = Number.parseInt(match[1], 10);
      if (parsedPort >= 80 && parsedPort <= 65535) {
        portNumbers.add(parsedPort);
      }
      match = pattern.exec(combinedText);
    }
  }

  return Array.from(portNumbers).sort((leftPort, rightPort) => leftPort - rightPort);
}

function scoreTaskProcessMatch(backgroundTask, processRecord) {
  const taskCommand = String(backgroundTask.commandLine || '');
  const processCommand = String(processRecord.command || '');
  const combinedProcessCommands = [processCommand, ...(processRecord.descendantCommands || [])].join(' ');
  const loweredTaskCommand = taskCommand.toLowerCase();
  const loweredProcessCommands = combinedProcessCommands.toLowerCase();

  let score = 0;

  // Exact PID mentioned in the task's embedded log output (e.g., "Started server process [11887]").
  if (backgroundTask.logPreview) {
    for (const descendantPid of processRecord.descendantPids) {
      if (backgroundTask.logPreview.includes(`[${descendantPid}]`) || backgroundTask.logPreview.includes(`pid ${descendantPid}`)) {
        score += 100;
        break;
      }
    }
  }

  // Exact listening port matches a port explicitly declared in the task command or summary.
  const taskDeclaredPorts = new Set(extractDeclaredPorts(`${taskCommand} ${backgroundTask.title || ''}`, backgroundTask.logPreview));
  for (const portEntry of processRecord.listeningPorts) {
    if (taskDeclaredPorts.has(portEntry.port)) {
      score += 60;
    }
  }

  if (processRecord.workingDirectory && loweredTaskCommand.includes(processRecord.workingDirectory.toLowerCase())) {
    score += 35;
  }

  const taskTokens = extractTokens(taskCommand);
  const processTokens = new Set(extractTokens(combinedProcessCommands));
  let matchedTokenWeight = 0;
  for (const token of taskTokens) {
    if (processTokens.has(token)) {
      matchedTokenWeight += token.includes('/') || token.includes('.') ? 12 : 5;
      continue;
    }
    if (token.length >= 6 && loweredProcessCommands.includes(token)) {
      matchedTokenWeight += 8;
    }
  }
  score += Math.min(matchedTokenWeight, 70);

  if (backgroundTask.startedTimestampMilliseconds > 0 && processRecord.estimatedStartedMilliseconds > 0) {
    const startDeltaMilliseconds = Math.abs(
      backgroundTask.startedTimestampMilliseconds - processRecord.estimatedStartedMilliseconds
    );
    if (startDeltaMilliseconds <= 15000) {
      score += 20;
    } else if (startDeltaMilliseconds <= 90000) {
      score += 10;
    }
  }

  return score;
}

function pairBackgroundTasksWithProcesses(backgroundTasks, antigravityProcesses) {
  const scoredPairs = [];
  for (let taskIndex = 0; taskIndex < backgroundTasks.length; taskIndex += 1) {
    for (let processIndex = 0; processIndex < antigravityProcesses.length; processIndex += 1) {
      const matchScore = scoreTaskProcessMatch(backgroundTasks[taskIndex], antigravityProcesses[processIndex]);
      if (matchScore >= MINIMUM_MATCH_SCORE) {
        scoredPairs.push({ taskIndex, processIndex, matchScore });
      }
    }
  }

  scoredPairs.sort((leftPair, rightPair) => rightPair.matchScore - leftPair.matchScore);

  const matchedProcessByTaskIndex = new Map();
  const matchedTaskIndexByProcessIndex = new Map();

  for (const candidatePair of scoredPairs) {
    if (
      matchedProcessByTaskIndex.has(candidatePair.taskIndex)
      || matchedTaskIndexByProcessIndex.has(candidatePair.processIndex)
    ) {
      continue;
    }
    matchedProcessByTaskIndex.set(candidatePair.taskIndex, antigravityProcesses[candidatePair.processIndex]);
    matchedTaskIndexByProcessIndex.set(candidatePair.processIndex, candidatePair.taskIndex);
  }

  return { matchedProcessByTaskIndex, matchedTaskIndexByProcessIndex };
}

function inferServiceTitleFromProcess(processRecord) {
  const command = String(processRecord.command || '').trim();
  if (!command) {
    return `PID ${processRecord.rootPid}`;
  }
  if (command.includes('vite')) {
    return 'Vite Dev Server';
  }
  if (command.includes('next dev') || command.includes('next-server')) {
    return 'Next.js Dev Server';
  }
  if (command.includes('uvicorn')) {
    return 'Uvicorn Server';
  }
  if (command.includes('java') && command.includes('.jar')) {
    const jarMatch = /([^\s/]+\.jar)\b/.exec(command);
    return jarMatch ? `Java Service (${jarMatch[1]})` : 'Java Service';
  }
  if (command.startsWith('go run')) {
    return `Go Service (${command.slice(0, 48)})`;
  }
  return command.length > 72 ? `${command.slice(0, 71)}…` : command;
}

function normalizeConversationTitle(conversation) {
  const annotationTitle = typeof conversation?.annotations?.title === 'string'
    ? conversation.annotations.title.trim()
    : '';
  if (annotationTitle) {
    return annotationTitle;
  }
  const stateSummary = typeof conversation?.state?.summary === 'string'
    ? conversation.state.summary.trim().replace(/\s+/g, ' ')
    : '';
  return stateSummary;
}

function buildServicePorts(matchedProcess, commandLine, title, logPreview) {
  if (matchedProcess && matchedProcess.listeningPorts.length > 0) {
    return matchedProcess.listeningPorts.map((portEntry) => ({
      ...portEntry,
      verifiedLive: true,
    }));
  }

  const inferredPorts = extractDeclaredPorts(`${commandLine || ''} ${title || ''}`, logPreview);
  return inferredPorts.map((portNumber) => ({
    port: portNumber,
    bindHost: '127.0.0.1',
    address: `127.0.0.1:${portNumber}`,
    pid: matchedProcess ? matchedProcess.rootPid : 0,
    url: `http://127.0.0.1:${portNumber}`,
    verifiedLive: false,
  }));
}

function sortServices(serviceRecords) {
  return [...serviceRecords].sort((leftService, rightService) => {
    const leftHasLivePort = leftService.ports.some((portItem) => portItem.verifiedLive);
    const rightHasLivePort = rightService.ports.some((portItem) => portItem.verifiedLive);
    if (leftHasLivePort !== rightHasLivePort) {
      return leftHasLivePort ? -1 : 1;
    }
    const leftPrimaryPort = leftService.ports[0]?.port || Number.MAX_SAFE_INTEGER;
    const rightPrimaryPort = rightService.ports[0]?.port || Number.MAX_SAFE_INTEGER;
    if (leftPrimaryPort !== rightPrimaryPort) {
      return leftPrimaryPort - rightPrimaryPort;
    }
    return rightService.startedTimestampMilliseconds - leftService.startedTimestampMilliseconds;
  });
}

function buildClientSummaries(serviceRecords) {
  const clientMap = new Map();

  for (const service of serviceRecords) {
    if (!clientMap.has(service.clientId)) {
      clientMap.set(service.clientId, {
        clientId: service.clientId,
        clientLabel: service.clientLabel,
        serviceCount: 0,
        portCount: 0,
      });
    }
    const bucket = clientMap.get(service.clientId);
    bucket.serviceCount += 1;
    bucket.portCount += service.ports.length;
  }

  return Array.from(clientMap.values()).sort(
    (leftClient, rightClient) => rightClient.serviceCount - leftClient.serviceCount
  );
}

function buildProjectSummaries(serviceRecords) {
  const projectMap = new Map();

  for (const service of serviceRecords) {
    if (!projectMap.has(service.projectId)) {
      projectMap.set(service.projectId, {
        projectId: service.projectId,
        projectName: service.projectName,
        folderPath: service.folderPath,
        isUnassignedProject: service.isUnassignedProject,
        serviceCount: 0,
        portCount: 0,
      });
    }
    const bucket = projectMap.get(service.projectId);
    bucket.serviceCount += 1;
    bucket.portCount += service.ports.length;
  }

  return Array.from(projectMap.values()).sort((leftProject, rightProject) => {
    if (leftProject.serviceCount !== rightProject.serviceCount) {
      return rightProject.serviceCount - leftProject.serviceCount;
    }
    if (leftProject.isUnassignedProject !== rightProject.isUnassignedProject) {
      return leftProject.isUnassignedProject ? 1 : -1;
    }
    return leftProject.projectName.localeCompare(rightProject.projectName);
  });
}

async function buildLiveServicesSnapshot(forceRefresh) {
  const currentTimeMilliseconds = Date.now();
  const projectDirectory = loadProjectDirectory(forceRefresh);

  const [backgroundScanResult, allClientProcesses] = await Promise.all([
    scanRunningBackgroundTasks(),
    inspectAiClientChildProcesses().catch((exception) => {
      console.warn('[running-tasks] Live process/port scan failed:', exception.message);
      return [];
    }),
  ]);

  const antigravityProcesses = allClientProcesses.filter((processRecord) => processRecord.clientId === 'antigravity');
  const otherClientProcesses = allClientProcesses.filter((processRecord) => processRecord.clientId !== 'antigravity');

  const backgroundTasks = backgroundScanResult.tasks;
  const { matchedProcessByTaskIndex, matchedTaskIndexByProcessIndex } = pairBackgroundTasksWithProcesses(
    backgroundTasks,
    antigravityProcesses
  );

  // Only query Language Server for conversations missing from the local summaries SQLite cache
  // so steady-state polling performs zero ConversationService RPCs.
  const missingConversationIds = new Set();
  for (let taskIndex = 0; taskIndex < backgroundTasks.length; taskIndex += 1) {
    const backgroundTask = backgroundTasks[taskIndex];
    const matchedProcess = matchedProcessByTaskIndex.get(taskIndex) || null;
    const hasLiveListeningPort = Boolean(matchedProcess && matchedProcess.listeningPorts.length > 0);
    if (!backgroundTask.isDaemon && !hasLiveListeningPort) {
      continue;
    }
    const cachedSummary = backgroundScanResult.summariesFallback.get(backgroundTask.conversationId);
    if (!cachedSummary || !cachedSummary.title) {
      missingConversationIds.add(backgroundTask.conversationId);
    }
  }

  const conversationsById = new Map();
  if (missingConversationIds.size > 0 && hasLanguageServerEnvironment()) {
    await Promise.all(
      Array.from(missingConversationIds).map(async (conversationId) => {
        try {
          const conversation = await getConversationById(conversationId);
          if (!conversation?.id) {
            return;
          }
          conversationsById.set(conversation.id, {
            id: conversation.id,
            title: normalizeConversationTitle(conversation),
            projectId: typeof conversation?.metadata?.projectId === 'string' ? conversation.metadata.projectId : '',
          });
        } catch (exception) {
          console.warn('[running-tasks] GetConversation fallback failed:', conversationId, exception.message);
        }
      })
    );
  }

  const serviceRecords = [];

  for (let taskIndex = 0; taskIndex < backgroundTasks.length; taskIndex += 1) {
    const backgroundTask = backgroundTasks[taskIndex];
    const matchedProcess = matchedProcessByTaskIndex.get(taskIndex) || null;
    const hasLiveListeningPort = Boolean(matchedProcess && matchedProcess.listeningPorts.length > 0);

    // Filter out ephemeral coding tasks / timers; keep persistent daemons and any task holding an open port.
    if (!backgroundTask.isDaemon && !hasLiveListeningPort) {
      continue;
    }

    const parentConversation = conversationsById.get(backgroundTask.conversationId);
    const fallbackSummary = backgroundScanResult.summariesFallback.get(backgroundTask.conversationId);
    const rawProjectId = parentConversation?.projectId || fallbackSummary?.projectId || '';
    const projectInfo = rawProjectId
      ? resolveProjectMetadata(rawProjectId, projectDirectory)
      : resolveProjectByWorkingDirectory(matchedProcess?.workingDirectory || '', projectDirectory);

    const conversationTitle = parentConversation?.title || fallbackSummary?.title || '';
    const ports = buildServicePorts(
      matchedProcess,
      backgroundTask.commandLine,
      backgroundTask.title,
      backgroundTask.logPreview
    );

    serviceRecords.push({
      serviceId: backgroundTask.taskId,
      clientId: 'antigravity',
      clientLabel: 'Antigravity',
      sourceType: 'conversation_task',
      taskId: backgroundTask.taskId,
      stepIndex: backgroundTask.stepIndex,
      title: backgroundTask.title,
      commandLine: backgroundTask.commandLine || matchedProcess?.command || '',
      isDaemon: backgroundTask.isDaemon,
      isListening: ports.some((portItem) => portItem.verifiedLive),
      ports,
      rootPid: matchedProcess ? matchedProcess.rootPid : 0,
      workingDirectory: matchedProcess?.workingDirectory || '',
      conversationId: backgroundTask.conversationId,
      conversationTitle,
      projectId: projectInfo.projectId,
      projectName: projectInfo.projectName,
      folderPath: projectInfo.folderPath || matchedProcess?.workingDirectory || '',
      isUnassignedProject: projectInfo.isUnassigned,
      logUri: backgroundTask.logUri,
      logPreview: backgroundTask.logPreview,
      startedAt: backgroundTask.startedAt
        || (matchedProcess?.estimatedStartedMilliseconds
          ? new Date(matchedProcess.estimatedStartedMilliseconds).toISOString()
          : null),
      startedTimestampMilliseconds: backgroundTask.startedTimestampMilliseconds
        || matchedProcess?.estimatedStartedMilliseconds
        || 0,
    });
  }

  // Include live TCP-listening Antigravity child processes without a matched conversation step.
  for (let processIndex = 0; processIndex < antigravityProcesses.length; processIndex += 1) {
    if (matchedTaskIndexByProcessIndex.has(processIndex)) {
      continue;
    }
    const processRecord = antigravityProcesses[processIndex];
    if (processRecord.listeningPorts.length === 0) {
      continue;
    }

    const projectInfo = resolveProjectByWorkingDirectory(processRecord.workingDirectory, projectDirectory);
    serviceRecords.push({
      serviceId: `pid-${processRecord.rootPid}`,
      clientId: processRecord.clientId,
      clientLabel: processRecord.clientLabel,
      sourceType: 'orphan_process',
      taskId: '',
      stepIndex: 0,
      title: inferServiceTitleFromProcess(processRecord),
      commandLine: processRecord.command,
      isDaemon: true,
      isListening: true,
      ports: processRecord.listeningPorts.map((portEntry) => ({
        ...portEntry,
        verifiedLive: true,
      })),
      rootPid: processRecord.rootPid,
      workingDirectory: processRecord.workingDirectory,
      conversationId: '',
      conversationTitle: '',
      projectId: projectInfo.projectId,
      projectName: projectInfo.projectName,
      folderPath: projectInfo.folderPath || processRecord.workingDirectory || '',
      isUnassignedProject: projectInfo.isUnassigned,
      logUri: '',
      logPreview: '',
      startedAt: processRecord.estimatedStartedMilliseconds
        ? new Date(processRecord.estimatedStartedMilliseconds).toISOString()
        : null,
      startedTimestampMilliseconds: processRecord.estimatedStartedMilliseconds || 0,
    });
  }

  // Include live TCP-listening child processes spawned by Codex, Gemini CLI, Claude Code, Cursor, or OpenCode.
  for (const processRecord of otherClientProcesses) {
    if (processRecord.listeningPorts.length === 0) {
      continue;
    }
    const projectInfo = resolveProjectByWorkingDirectory(processRecord.workingDirectory, projectDirectory);
    serviceRecords.push({
      serviceId: `${processRecord.clientId}-pid-${processRecord.rootPid}`,
      clientId: processRecord.clientId,
      clientLabel: processRecord.clientLabel,
      sourceType: 'client_process',
      taskId: '',
      stepIndex: 0,
      title: inferServiceTitleFromProcess(processRecord),
      commandLine: processRecord.command,
      isDaemon: true,
      isListening: true,
      ports: processRecord.listeningPorts.map((portEntry) => ({
        ...portEntry,
        verifiedLive: true,
      })),
      rootPid: processRecord.rootPid,
      workingDirectory: processRecord.workingDirectory,
      conversationId: '',
      conversationTitle: '',
      projectId: projectInfo.projectId,
      projectName: projectInfo.projectName,
      folderPath: projectInfo.folderPath || processRecord.workingDirectory || '',
      isUnassignedProject: projectInfo.isUnassigned,
      logUri: '',
      logPreview: '',
      startedAt: processRecord.estimatedStartedMilliseconds
        ? new Date(processRecord.estimatedStartedMilliseconds).toISOString()
        : null,
      startedTimestampMilliseconds: processRecord.estimatedStartedMilliseconds || 0,
    });
  }

  const sortedServices = sortServices(serviceRecords);
  const allOpenPorts = sortedServices.reduce((accumulator, service) => accumulator + service.ports.length, 0);
  const liveListeningServiceCount = sortedServices.filter((service) => service.isListening).length;
  const linkedConversationCount = new Set(
    sortedServices.map((service) => service.conversationId).filter(Boolean)
  ).size;

  return {
    fetchedAt: new Date(currentTimeMilliseconds).toISOString(),
    sqliteAvailable: backgroundScanResult.sqliteAvailable,
    summary: {
      serviceCount: sortedServices.length,
      listeningServiceCount: liveListeningServiceCount,
      openPortCount: allOpenPorts,
      linkedConversationCount,
    },
    clients: buildClientSummaries(sortedServices),
    projects: buildProjectSummaries(sortedServices),
    services: sortedServices,
  };
}

/**
 * Returns the aggregated live snapshot of persistent services & open ports
 * started by AI coding clients across all projects.
 */
export async function getServicesSnapshot({ forceRefresh = false } = {}) {
  const currentTimeMilliseconds = Date.now();
  if (
    !forceRefresh
    && cachedSnapshot
    && currentTimeMilliseconds - cachedSnapshotAt < SNAPSHOT_CACHE_TTL_MILLISECONDS
  ) {
    return cachedSnapshot;
  }

  if (!snapshotInFlightPromise) {
    snapshotInFlightPromise = buildLiveServicesSnapshot(forceRefresh)
      .then((snapshot) => {
        cachedSnapshot = snapshot;
        cachedSnapshotAt = Date.now();
        return snapshot;
      })
      .finally(() => {
        snapshotInFlightPromise = null;
      });
  }

  return snapshotInFlightPromise;
}

export function invalidateServicesSnapshotCache() {
  cachedSnapshot = null;
  cachedSnapshotAt = 0;
}
