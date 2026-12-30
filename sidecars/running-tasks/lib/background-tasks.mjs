import { execFile, execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, watch } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const STEP_STATUS_RUNNING = 2;
const LOG_TAIL_MAX_BYTES = 12 * 1024;
const PREVIEW_MAX_CHARS = 240;
const SQLITE_CLI_TIMEOUT_MILLISECONDS = 2500;
const SQLITE_CLI_MAX_BUFFER_BYTES = 8 * 1024 * 1024;
const SQLITE_CLI_CONCURRENCY = 8;
const CONVERSATION_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STEP_INDEX_PATTERN = /^\d{1,9}$/;
const FILE_URI_PREFIX = 'file://';

const databaseScanCache = new Map();
const dirtyConversationIds = new Set();
let cachedSqliteModulePromise = null;
let cachedSqliteCliAvailable = null;
let cachedSummariesLookup = null;
let cachedSummariesStamp = '';
let conversationsWatcher = null;
let watchedConversationsDirectory = '';
let hasCompletedFullInitialScan = false;
let requiresFullDirectoryRescan = true;

function ensureConversationsWatcher(conversationsDirectory) {
  if (conversationsWatcher && watchedConversationsDirectory === conversationsDirectory) {
    return true;
  }
  if (conversationsWatcher) {
    conversationsWatcher.close();
    conversationsWatcher = null;
  }
  try {
    conversationsWatcher = watch(conversationsDirectory, { persistent: false }, (_eventType, fileName) => {
      if (!fileName) {
        requiresFullDirectoryRescan = true;
        return;
      }
      const normalizedFileName = String(fileName);
      const baseConversationId = normalizedFileName.replace(/\.db(?:-wal|-shm)?$/, '');
      if (CONVERSATION_UUID_PATTERN.test(baseConversationId)) {
        dirtyConversationIds.add(baseConversationId);
      } else {
        requiresFullDirectoryRescan = true;
      }
    });
    conversationsWatcher.on('error', (exception) => {
      console.warn('[running-tasks] Conversations directory watcher error, falling back to full scan:', exception.message);
      requiresFullDirectoryRescan = true;
      if (conversationsWatcher) {
        conversationsWatcher.close();
        conversationsWatcher = null;
      }
    });
    watchedConversationsDirectory = conversationsDirectory;
    return true;
  } catch (exception) {
    conversationsWatcher = null;
    watchedConversationsDirectory = '';
    return false;
  }
}

function resolveAntigravityDataDirectory() {
  const explicitAppDataDirectory = (process.env.ANTIGRAVITY_APP_DATA_DIR || '').trim();
  if (explicitAppDataDirectory && existsSync(explicitAppDataDirectory)) {
    return explicitAppDataDirectory;
  }
  const explicitSidecarAppDataDirectory = (process.env.ANTIGRAVITY_SIDECAR_APP_DATA_DIR || '').trim();
  if (explicitSidecarAppDataDirectory && existsSync(explicitSidecarAppDataDirectory)) {
    return explicitSidecarAppDataDirectory;
  }
  const customGeminiHome = (process.env.GEMINI_HOME || '').trim();
  const geminiRootDirectory = customGeminiHome || join(homedir(), '.gemini');
  return join(geminiRootDirectory, 'antigravity');
}

async function loadNodeSqlite() {
  if (!cachedSqliteModulePromise) {
    cachedSqliteModulePromise = import('node:sqlite').catch(() => null);
  }
  return cachedSqliteModulePromise;
}

function isSqliteCliAvailable() {
  if (cachedSqliteCliAvailable !== null) {
    return cachedSqliteCliAvailable;
  }
  try {
    execFileSync('sqlite3', ['--version'], {
      timeout: SQLITE_CLI_TIMEOUT_MILLISECONDS,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    cachedSqliteCliAvailable = true;
  } catch (exception) {
    cachedSqliteCliAvailable = false;
  }
  return cachedSqliteCliAvailable;
}

function computeDatabaseStamp(databasePath) {
  let primaryStats;
  try {
    primaryStats = statSync(databasePath, { bigint: true });
  } catch (exception) {
    return null;
  }

  let walModifiedNs = '0';
  let walSize = '0';
  const walPath = `${databasePath}-wal`;
  if (existsSync(walPath)) {
    try {
      const walStats = statSync(walPath, { bigint: true });
      walModifiedNs = String(walStats.mtimeNs);
      walSize = String(walStats.size);
    } catch (exception) {
      walModifiedNs = '0';
      walSize = '0';
    }
  }

  return `${primaryStats.mtimeNs}:${primaryStats.size}:${walModifiedNs}:${walSize}`;
}

function decodeVarint(buffer, startOffset) {
  let value = 0n;
  let shift = 0n;
  let offset = startOffset;

  while (offset < buffer.length && shift < 70n) {
    const byteValue = BigInt(buffer[offset]);
    offset += 1;
    value |= (byteValue & 0x7fn) << shift;
    if ((byteValue & 0x80n) === 0n) {
      return { value: Number(value), nextOffset: offset };
    }
    shift += 7n;
  }
  return { value: Number(value), nextOffset: buffer.length };
}

/**
 * Minimal protobuf wire-format decoder for extracting known scalar/bytes fields
 * from Antigravity step blobs without generated .proto definitions.
 */
function parseProtobufFields(rawBytes) {
  const fieldsByNumber = new Map();
  if (!rawBytes || rawBytes.length === 0) {
    return fieldsByNumber;
  }
  const buffer = Buffer.isBuffer(rawBytes) ? rawBytes : Buffer.from(rawBytes);
  let offset = 0;

  while (offset < buffer.length) {
    const tagResult = decodeVarint(buffer, offset);
    offset = tagResult.nextOffset;
    const fieldNumber = tagResult.value >>> 3;
    const wireType = tagResult.value & 7;
    if (fieldNumber <= 0) {
      break;
    }

    if (wireType === 0) {
      const valueResult = decodeVarint(buffer, offset);
      offset = valueResult.nextOffset;
      if (!fieldsByNumber.has(fieldNumber)) {
        fieldsByNumber.set(fieldNumber, []);
      }
      fieldsByNumber.get(fieldNumber).push(valueResult.value);
    } else if (wireType === 1) {
      offset += 8;
    } else if (wireType === 2) {
      const lengthResult = decodeVarint(buffer, offset);
      offset = lengthResult.nextOffset;
      const sliceEnd = Math.min(buffer.length, offset + Math.max(0, lengthResult.value));
      const sliceBytes = buffer.subarray(offset, sliceEnd);
      offset = sliceEnd;
      if (!fieldsByNumber.has(fieldNumber)) {
        fieldsByNumber.set(fieldNumber, []);
      }
      fieldsByNumber.get(fieldNumber).push(sliceBytes);
    } else if (wireType === 5) {
      offset += 4;
    } else {
      break;
    }
  }

  return fieldsByNumber;
}

function readFirstString(fieldsMap, fieldNumber) {
  const values = fieldsMap.get(fieldNumber);
  if (!values || values.length === 0) {
    return '';
  }
  const firstValue = values[0];
  return Buffer.isBuffer(firstValue) ? firstValue.toString('utf8') : '';
}

function readFirstBytes(fieldsMap, fieldNumber) {
  const values = fieldsMap.get(fieldNumber);
  if (!values || values.length === 0) {
    return null;
  }
  const firstValue = values[0];
  return Buffer.isBuffer(firstValue) ? firstValue : null;
}

function readFirstVarint(fieldsMap, fieldNumber) {
  const values = fieldsMap.get(fieldNumber);
  if (!values || values.length === 0) {
    return 0;
  }
  const firstValue = values[0];
  return typeof firstValue === 'number' ? firstValue : 0;
}

function readTimestampSeconds(fieldsMap, fieldNumber) {
  const timestampBytes = readFirstBytes(fieldsMap, fieldNumber);
  if (!timestampBytes) {
    return 0;
  }
  const timestampFields = parseProtobufFields(timestampBytes);
  return readFirstVarint(timestampFields, 1);
}

function safeParseJsonObject(rawJsonText) {
  if (!rawJsonText) {
    return null;
  }
  try {
    const parsed = JSON.parse(rawJsonText);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (exception) {
    return null;
  }
}

function extractLastNonEmptyLines(rawLogText, maxLineCount = 4) {
  if (!rawLogText) {
    return '';
  }
  const normalizedLines = rawLogText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);
  if (normalizedLines.length === 0) {
    return '';
  }
  const selectedText = normalizedLines.slice(-maxLineCount).join('\n');
  return selectedText.length > PREVIEW_MAX_CHARS
    ? selectedText.slice(-PREVIEW_MAX_CHARS)
    : selectedText;
}

function parseRunningBackgroundStep(conversationId, stepRow) {
  const payloadFields = parseProtobufFields(stepRow.step_payload);
  // Field 148 holds the live background task descriptor (taskId, logUri, daemon flag, toolSummary).
  const backgroundTaskBytes = readFirstBytes(payloadFields, 148);
  if (!backgroundTaskBytes) {
    return null;
  }

  const backgroundTaskFields = parseProtobufFields(backgroundTaskBytes);
  const taskId = readFirstString(backgroundTaskFields, 1) || `${conversationId}/task-${stepRow.idx}`;
  const logUri = readFirstString(backgroundTaskFields, 2);
  const embeddedLogOutput = readFirstString(backgroundTaskFields, 3);
  const commandLineFromTask = readFirstString(backgroundTaskFields, 4);
  const isDaemonFlag = readFirstVarint(backgroundTaskFields, 6) === 1;
  const toolSummaryFromTask = readFirstString(backgroundTaskFields, 7);
  const taskUpdatedSeconds = readTimestampSeconds(backgroundTaskFields, 8);

  const metadataFields = parseProtobufFields(stepRow.metadata);
  const createdSeconds = readTimestampSeconds(metadataFields, 1);
  const toolCallBytes = readFirstBytes(metadataFields, 4);
  const toolCallFields = toolCallBytes ? parseProtobufFields(toolCallBytes) : new Map();
  const toolName = readFirstString(toolCallFields, 2) || 'run_command';
  const toolArguments = safeParseJsonObject(readFirstString(toolCallFields, 3));

  const commandLine = commandLineFromTask
    || (typeof toolArguments?.CommandLine === 'string' ? toolArguments.CommandLine : '')
    || (typeof toolArguments?.Prompt === 'string' ? toolArguments.Prompt : '')
    || (typeof toolArguments?.Description === 'string' ? toolArguments.Description : '');

  const isDaemon = isDaemonFlag || Boolean(toolArguments?.IsDaemon);
  const title = toolSummaryFromTask
    || (typeof toolArguments?.toolSummary === 'string' ? toolArguments.toolSummary.trim() : '')
    || (commandLine ? commandLine.slice(0, 96) : `${toolName} #${stepRow.idx}`);

  const startedTimestampMilliseconds = createdSeconds > 0 ? createdSeconds * 1000 : 0;
  const updatedTimestampMilliseconds = taskUpdatedSeconds > 0
    ? taskUpdatedSeconds * 1000
    : startedTimestampMilliseconds;

  return {
    taskId,
    conversationId,
    stepIndex: Number(stepRow.idx),
    toolName,
    title,
    commandLine,
    isDaemon,
    logUri,
    logPreview: extractLastNonEmptyLines(embeddedLogOutput, 3),
    startedAt: startedTimestampMilliseconds > 0
      ? new Date(startedTimestampMilliseconds).toISOString()
      : null,
    updatedAt: updatedTimestampMilliseconds > 0
      ? new Date(updatedTimestampMilliseconds).toISOString()
      : null,
    startedTimestampMilliseconds,
    updatedTimestampMilliseconds,
  };
}

function scanSingleDatabaseViaNodeSqlite(DatabaseSync, databasePath, conversationId) {
  const databaseConnection = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const runningStepRows = databaseConnection
      .prepare('SELECT idx, step_type, status, metadata, step_payload FROM steps WHERE status = ? ORDER BY idx DESC')
      .all(STEP_STATUS_RUNNING);

    const tasks = [];
    for (const stepRow of runningStepRows) {
      const parsedTask = parseRunningBackgroundStep(conversationId, stepRow);
      if (parsedTask) {
        tasks.push(parsedTask);
      }
    }
    return tasks;
  } catch (exception) {
    if (!String(exception.message || '').includes('no such table')) {
      console.warn('[running-tasks] Failed reading conversation database:', conversationId, exception.message);
    }
    return [];
  } finally {
    databaseConnection.close();
  }
}

async function scanSingleDatabaseViaSqliteCli(databasePath, conversationId) {
  try {
    const { stdout } = await execFileAsync(
      'sqlite3',
      [
        '-readonly',
        '-separator',
        '|',
        databasePath,
        `SELECT idx, step_type, status, hex(metadata), hex(step_payload) FROM steps WHERE status = ${STEP_STATUS_RUNNING} ORDER BY idx DESC;`,
      ],
      {
        encoding: 'utf8',
        timeout: SQLITE_CLI_TIMEOUT_MILLISECONDS,
        maxBuffer: SQLITE_CLI_MAX_BUFFER_BYTES,
      }
    );

    const tasks = [];
    for (const rawLine of String(stdout || '').split('\n')) {
      const trimmedLine = rawLine.trim();
      if (!trimmedLine) {
        continue;
      }
      const columns = trimmedLine.split('|');
      if (columns.length < 5) {
        continue;
      }
      const parsedTask = parseRunningBackgroundStep(conversationId, {
        idx: Number.parseInt(columns[0], 10),
        step_type: Number.parseInt(columns[1], 10),
        status: Number.parseInt(columns[2], 10),
        metadata: Buffer.from(columns[3], 'hex'),
        step_payload: Buffer.from(columns[4], 'hex'),
      });
      if (parsedTask) {
        tasks.push(parsedTask);
      }
    }
    return tasks;
  } catch (exception) {
    return [];
  }
}

async function runWithConcurrency(items, concurrencyLimit, workerFunction) {
  let nextIndex = 0;
  const workerCount = Math.min(concurrencyLimit, items.length);
  const workers = [];

  for (let workerIndex = 0; workerIndex < workerCount; workerIndex += 1) {
    workers.push((async () => {
      while (nextIndex < items.length) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        await workerFunction(items[currentIndex]);
      }
    })());
  }

  await Promise.all(workers);
}

async function loadConversationSummariesFallback(DatabaseSync, antigravityDataDirectory) {
  const summariesDatabasePath = join(antigravityDataDirectory, 'conversation_summaries.db');
  const currentStamp = computeDatabaseStamp(summariesDatabasePath);
  if (!currentStamp) {
    return new Map();
  }
  if (cachedSummariesLookup && cachedSummariesStamp === currentStamp) {
    return cachedSummariesLookup;
  }

  const summariesMap = new Map();
  if (DatabaseSync) {
    const databaseConnection = new DatabaseSync(summariesDatabasePath, { readOnly: true });
    try {
      const rows = databaseConnection
        .prepare('SELECT conversation_id, title, preview, project_id FROM conversation_summaries')
        .all();
      for (const row of rows) {
        const conversationId = row.conversation_id ? String(row.conversation_id) : '';
        if (!conversationId) {
          continue;
        }
        const title = String(row.title || row.preview || '').trim();
        const projectId = String(row.project_id || '').trim();
        summariesMap.set(conversationId, { title, projectId });
      }
    } catch (exception) {
      console.warn('[running-tasks] Could not read conversation_summaries.db:', exception.message);
    } finally {
      databaseConnection.close();
    }
  } else if (isSqliteCliAvailable()) {
    try {
      const jsonOutput = execFileSync(
        'sqlite3',
        [
          '-readonly',
          '-json',
          summariesDatabasePath,
          'SELECT conversation_id, title, preview, project_id FROM conversation_summaries;',
        ],
        {
          encoding: 'utf8',
          timeout: SQLITE_CLI_TIMEOUT_MILLISECONDS,
          maxBuffer: SQLITE_CLI_MAX_BUFFER_BYTES,
          stdio: ['ignore', 'pipe', 'ignore'],
        }
      );
      const rows = jsonOutput.trim() ? JSON.parse(jsonOutput) : [];
      for (const row of rows) {
        const conversationId = row.conversation_id ? String(row.conversation_id) : '';
        if (!conversationId) {
          continue;
        }
        const title = String(row.title || row.preview || '').trim();
        const projectId = String(row.project_id || '').trim();
        summariesMap.set(conversationId, { title, projectId });
      }
    } catch (exception) {
      console.warn('[running-tasks] sqlite3 CLI fallback could not read summaries:', exception.message);
    }
  }

  cachedSummariesLookup = summariesMap;
  cachedSummariesStamp = currentStamp;
  return summariesMap;
}

/**
 * Scans all local Antigravity conversation SQLite databases (read-only, cached by file stamp)
 * to discover live background daemon/service tasks across all projects.
 * Prefers Node.js built-in node:sqlite (Node 22.5+) and falls back to sqlite3 CLI on Node 20/21.
 */
export async function scanRunningBackgroundTasks() {
  const sqliteModule = await loadNodeSqlite();
  const DatabaseSync = sqliteModule && typeof sqliteModule.DatabaseSync === 'function'
    ? sqliteModule.DatabaseSync
    : null;
  const useCliFallback = !DatabaseSync && isSqliteCliAvailable();

  if (!DatabaseSync && !useCliFallback) {
    return {
      tasks: [],
      summariesFallback: new Map(),
      sqliteAvailable: false,
    };
  }

  const antigravityDataDirectory = resolveAntigravityDataDirectory();
  const conversationsDirectory = join(antigravityDataDirectory, 'conversations');
  if (!existsSync(conversationsDirectory)) {
    return {
      tasks: [],
      summariesFallback: new Map(),
      sqliteAvailable: true,
    };
  }

  const watcherActive = ensureConversationsWatcher(conversationsDirectory);
  const needsFullScan = !hasCompletedFullInitialScan || !watcherActive || requiresFullDirectoryRescan;

  const databasesToScan = [];

  if (needsFullScan) {
    let directoryEntries;
    try {
      directoryEntries = readdirSync(conversationsDirectory);
    } catch (exception) {
      console.warn('[running-tasks] Unable to list conversations directory:', exception.message);
      return {
        tasks: [],
        summariesFallback: new Map(),
        sqliteAvailable: true,
      };
    }

    const activeFileKeys = new Set();
    for (const fileName of directoryEntries) {
      if (!fileName.endsWith('.db')) {
        continue;
      }
      const conversationId = fileName.slice(0, -'.db'.length);
      if (!CONVERSATION_UUID_PATTERN.test(conversationId)) {
        continue;
      }

      const databasePath = join(conversationsDirectory, fileName);
      const currentStamp = computeDatabaseStamp(databasePath);
      if (!currentStamp) {
        continue;
      }

      activeFileKeys.add(conversationId);
      const cachedEntry = databaseScanCache.get(conversationId);
      if (cachedEntry && cachedEntry.stamp === currentStamp) {
        continue;
      }
      databasesToScan.push({ databasePath, conversationId, currentStamp });
    }

    for (const cachedConversationId of databaseScanCache.keys()) {
      if (!activeFileKeys.has(cachedConversationId)) {
        databaseScanCache.delete(cachedConversationId);
      }
    }

    dirtyConversationIds.clear();
    hasCompletedFullInitialScan = true;
    requiresFullDirectoryRescan = false;
  } else if (dirtyConversationIds.size > 0) {
    // Only stat & re-read the exact conversation DB files reported modified by fs.watch.
    const changedIds = Array.from(dirtyConversationIds);
    dirtyConversationIds.clear();
    for (const conversationId of changedIds) {
      const databasePath = join(conversationsDirectory, `${conversationId}.db`);
      const currentStamp = computeDatabaseStamp(databasePath);
      if (!currentStamp) {
        databaseScanCache.delete(conversationId);
        continue;
      }
      const cachedEntry = databaseScanCache.get(conversationId);
      if (cachedEntry && cachedEntry.stamp === currentStamp) {
        continue;
      }
      databasesToScan.push({ databasePath, conversationId, currentStamp });
    }
  }

  if (databasesToScan.length > 0) {
    if (DatabaseSync) {
      for (const target of databasesToScan) {
        const tasks = scanSingleDatabaseViaNodeSqlite(DatabaseSync, target.databasePath, target.conversationId);
        databaseScanCache.set(target.conversationId, { stamp: target.currentStamp, tasks });
      }
    } else {
      // Run sqlite3 CLI asynchronously with bounded concurrency so parallel ps/lsof calls never starve.
      await runWithConcurrency(databasesToScan, SQLITE_CLI_CONCURRENCY, async (target) => {
        const tasks = await scanSingleDatabaseViaSqliteCli(target.databasePath, target.conversationId);
        databaseScanCache.set(target.conversationId, { stamp: target.currentStamp, tasks });
      });
    }
  }

  const discoveredTasks = [];
  for (const cachedEntry of databaseScanCache.values()) {
    for (const task of cachedEntry.tasks) {
      discoveredTasks.push(task);
    }
  }

  const summariesFallback = discoveredTasks.length > 0
    ? await loadConversationSummariesFallback(DatabaseSync, antigravityDataDirectory)
    : new Map();

  return {
    tasks: discoveredTasks,
    summariesFallback,
    sqliteAvailable: true,
  };
}

/**
 * Safely reads the trailing lines of an Antigravity background task log file inside
 * ~/.gemini/antigravity/brain/<conversationId>/.system_generated/tasks/task-<stepIndex>.log.
 */
export function readBackgroundTaskLogTail(conversationId, stepIndex) {
  const normalizedConversationId = String(conversationId || '').trim();
  const normalizedStepIndex = String(stepIndex ?? '').trim();

  if (!CONVERSATION_UUID_PATTERN.test(normalizedConversationId) || !STEP_INDEX_PATTERN.test(normalizedStepIndex)) {
    throw new Error('Invalid conversationId or stepIndex for task log lookup.');
  }

  const antigravityDataDirectory = resolveAntigravityDataDirectory();
  const logFilePath = join(
    antigravityDataDirectory,
    'brain',
    normalizedConversationId,
    '.system_generated',
    'tasks',
    `task-${normalizedStepIndex}.log`
  );

  if (!existsSync(logFilePath)) {
    return {
      exists: false,
      logUri: `${FILE_URI_PREFIX}${logFilePath}`,
      content: '',
      truncated: false,
      updatedAt: null,
    };
  }

  const fileStats = statSync(logFilePath);
  const totalBytes = fileStats.size;
  const bytesToRead = Math.min(totalBytes, LOG_TAIL_MAX_BYTES);
  const startByteOffset = Math.max(0, totalBytes - bytesToRead);

  let content = '';
  if (bytesToRead > 0) {
    const fileDescriptor = openSync(logFilePath, 'r');
    try {
      const readBuffer = Buffer.alloc(bytesToRead);
      readSync(fileDescriptor, readBuffer, 0, bytesToRead, startByteOffset);
      content = readBuffer.toString('utf8');
    } finally {
      closeSync(fileDescriptor);
    }
  } else {
    content = readFileSync(logFilePath, 'utf8');
  }

  return {
    exists: true,
    logUri: `${FILE_URI_PREFIX}${logFilePath}`,
    content,
    truncated: totalBytes > LOG_TAIL_MAX_BYTES,
    sizeBytes: totalBytes,
    updatedAt: new Date(fileStats.mtimeMs).toISOString(),
  };
}
