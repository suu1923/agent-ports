import { randomBytes } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBackgroundTaskLogTail } from './lib/background-tasks.mjs';
import { hasLanguageServerEnvironment } from './lib/conversation-client.mjs';
import { stopAiServiceProcess } from './lib/process-ports.mjs';
import { getServicesSnapshot, invalidateServicesSnapshotCache } from './lib/task-monitor.mjs';

const CURRENT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const WEB_DIRECTORY = join(CURRENT_DIRECTORY, 'web');
const DEFAULT_STANDALONE_HOST = '127.0.0.1';
const DEFAULT_STANDALONE_PORT = 4791;

const STATIC_RESPONSE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  Pragma: 'no-cache',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function isTruthyFlag(rawValue) {
  if (rawValue === true || rawValue === 1) {
    return true;
  }
  if (typeof rawValue !== 'string') {
    return false;
  }
  return /^(1|true|yes)$/i.test(rawValue.trim());
}

function computeFileStamp(filePath) {
  try {
    const fileStats = statSync(filePath);
    return `${Math.trunc(fileStats.mtimeMs)}-${fileStats.size}`;
  } catch (exception) {
    console.warn('[running-tasks] Could not stat asset file:', filePath, exception.message);
    return '';
  }
}

function renderIndexHtml() {
  const indexHtmlPath = join(WEB_DIRECTORY, 'index.html');
  const stylesStamp = computeFileStamp(join(WEB_DIRECTORY, 'styles.css'));
  const scriptStamp = computeFileStamp(join(WEB_DIRECTORY, 'app.js'));
  let htmlContent = readFileSync(indexHtmlPath, 'utf8');
  if (stylesStamp) {
    htmlContent = htmlContent.replace('href="styles.css"', `href="styles.css?v=${encodeURIComponent(stylesStamp)}"`);
  }
  if (scriptStamp) {
    htmlContent = htmlContent.replace('src="app.js"', `src="app.js?v=${encodeURIComponent(scriptStamp)}"`);
  }
  return htmlContent;
}

function readWebAsset(fileName) {
  return readFileSync(join(WEB_DIRECTORY, fileName), 'utf8');
}

function renderStandalonePreloadScript(sessionToken) {
  const serializedToken = JSON.stringify(sessionToken);
  return `(function () {
  const sessionToken = ${serializedToken};
  window.sidecar = {
    conversationId: '',
    fetch(url, options) {
      const requestOptions = options ? { ...options } : {};
      const headers = new Headers(requestOptions.headers || {});
      headers.set('X-Sidecar-Token', sessionToken);
      requestOptions.headers = headers;
      return fetch(url, requestOptions);
    },
    ui: {
      openExternal(url) {
        window.open(url, '_blank', 'noopener,noreferrer');
      },
      setTabTitle(title) {
        document.title = title ? title + ' — Services & Ports' : 'Services & Ports';
      }
    }
  };
})();\n`;
}

async function handleServicesRequest(requestData) {
  try {
    const forceRefresh = isTruthyFlag(requestData?.refresh);
    return await getServicesSnapshot({ forceRefresh });
  } catch (exception) {
    console.error('[running-tasks] Failed to fetch live services snapshot:', exception.message);
    return {
      error: exception.code || 'FETCH_FAILED',
      message: exception.message || 'Unable to inspect running AI services.',
      fetchedAt: new Date().toISOString(),
      sqliteAvailable: false,
      summary: {
        serviceCount: 0,
        listeningServiceCount: 0,
        openPortCount: 0,
        linkedConversationCount: 0,
      },
      clients: [],
      projects: [],
      services: [],
    };
  }
}

async function handleTaskLogRequest(requestData) {
  try {
    return readBackgroundTaskLogTail(requestData?.conversationId, requestData?.stepIndex);
  } catch (exception) {
    console.warn('[running-tasks] Failed to read background task log:', exception.message);
    return {
      exists: false,
      error: 'LOG_READ_FAILED',
      message: exception.message,
      content: '',
    };
  }
}

async function handleStopServiceRequest(requestData) {
  try {
    const stopResult = await stopAiServiceProcess({
      rootPid: requestData?.rootPid,
      port: requestData?.port,
    });
    invalidateServicesSnapshotCache();
    return stopResult;
  } catch (exception) {
    console.warn('[running-tasks] Failed to stop service process:', requestData?.rootPid || requestData?.port, exception.message);
    return {
      ok: false,
      error: 'STOP_FAILED',
      message: exception.message,
    };
  }
}

function readJsonRequestBody(incomingRequest) {
  return new Promise((resolvePromise, rejectPromise) => {
    let rawBody = '';
    incomingRequest.setEncoding('utf8');
    incomingRequest.on('data', (chunk) => {
      rawBody += chunk;
    });
    incomingRequest.on('end', () => {
      if (!rawBody.trim()) {
        resolvePromise({});
        return;
      }
      try {
        resolvePromise(JSON.parse(rawBody));
      } catch (exception) {
        rejectPromise(new Error(`Invalid JSON body: ${exception.message}`));
      }
    });
    incomingRequest.on('error', rejectPromise);
  });
}

function sendJsonResponse(serverResponse, statusCode, payload) {
  serverResponse.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...STATIC_RESPONSE_HEADERS,
  });
  serverResponse.end(JSON.stringify(payload));
}

/**
 * Starts a standalone local HTTP dashboard server for users running Codex,
 * Gemini CLI, Claude Code, or any terminal outside Antigravity Desktop.
 */
export function startStandaloneServer({
  host = DEFAULT_STANDALONE_HOST,
  port = DEFAULT_STANDALONE_PORT,
} = {}) {
  const sessionToken = randomBytes(24).toString('hex');
  const preloadScript = renderStandalonePreloadScript(sessionToken);

  const server = createServer(async (incomingRequest, serverResponse) => {
    const requestUrl = new URL(incomingRequest.url || '/', `http://${host}:${port}`);
    const pathname = requestUrl.pathname;
    const method = (incomingRequest.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      serverResponse.writeHead(204, STATIC_RESPONSE_HEADERS);
      serverResponse.end();
      return;
    }

    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      serverResponse.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        ...STATIC_RESPONSE_HEADERS,
      });
      serverResponse.end(renderIndexHtml());
      return;
    }

    if (method === 'GET' && pathname === '/styles.css') {
      serverResponse.writeHead(200, {
        'Content-Type': 'text/css; charset=utf-8',
        ...STATIC_RESPONSE_HEADERS,
      });
      serverResponse.end(readWebAsset('styles.css'));
      return;
    }

    if (method === 'GET' && pathname === '/app.js') {
      serverResponse.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        ...STATIC_RESPONSE_HEADERS,
      });
      serverResponse.end(readWebAsset('app.js'));
      return;
    }

    if (method === 'GET' && pathname === '/preload.js') {
      serverResponse.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        ...STATIC_RESPONSE_HEADERS,
      });
      serverResponse.end(preloadScript);
      return;
    }

    if (method === 'GET' && (pathname === '/api/services' || pathname === '/api/tasks')) {
      const payload = await handleServicesRequest({
        refresh: requestUrl.searchParams.get('refresh'),
      });
      sendJsonResponse(serverResponse, 200, payload);
      return;
    }

    if (method === 'GET' && pathname === '/api/task-log') {
      const payload = await handleTaskLogRequest({
        conversationId: requestUrl.searchParams.get('conversationId'),
        stepIndex: requestUrl.searchParams.get('stepIndex'),
      });
      sendJsonResponse(serverResponse, 200, payload);
      return;
    }

    if (method === 'GET' && pathname === '/api/health') {
      sendJsonResponse(serverResponse, 200, {
        status: 'ok',
        mode: 'standalone',
        hasLanguageServer: hasLanguageServerEnvironment(),
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/services/stop') {
      const providedToken = incomingRequest.headers['x-sidecar-token'];
      if (providedToken !== sessionToken) {
        sendJsonResponse(serverResponse, 401, { ok: false, error: 'UNAUTHORIZED' });
        return;
      }
      try {
        const requestBody = await readJsonRequestBody(incomingRequest);
        const payload = await handleStopServiceRequest(requestBody);
        sendJsonResponse(serverResponse, 200, payload);
      } catch (exception) {
        sendJsonResponse(serverResponse, 400, { ok: false, error: 'BAD_REQUEST', message: exception.message });
      }
      return;
    }

    serverResponse.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    serverResponse.end('Not found');
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.on('error', rejectPromise);
    server.listen(port, host, () => {
      const address = server.address();
      resolvePromise({
        server,
        host,
        port: typeof address === 'object' && address ? address.port : port,
      });
    });
  });
}

async function startAntigravitySidecarServer() {
  const { Response, SidecarApp } = await import('sidecar_sdk');
  const sidecarApp = new SidecarApp();

  sidecarApp.page('/', () => new Response(renderIndexHtml(), {
    contentType: 'text/html; charset=utf-8',
    headers: STATIC_RESPONSE_HEADERS,
  }));

  sidecarApp.page('/index.html', () => new Response(renderIndexHtml(), {
    contentType: 'text/html; charset=utf-8',
    headers: STATIC_RESPONSE_HEADERS,
  }));

  sidecarApp.page('/styles.css', () => new Response(readWebAsset('styles.css'), {
    contentType: 'text/css; charset=utf-8',
    headers: STATIC_RESPONSE_HEADERS,
  }));

  sidecarApp.page('/app.js', () => new Response(readWebAsset('app.js'), {
    contentType: 'application/javascript; charset=utf-8',
    headers: STATIC_RESPONSE_HEADERS,
  }));

  sidecarApp.api('/api/services', handleServicesRequest, 'GET');
  sidecarApp.api('/api/tasks', handleServicesRequest, 'GET');
  sidecarApp.api('/api/task-log', handleTaskLogRequest, 'GET');
  sidecarApp.api('/api/services/stop', handleStopServiceRequest, 'POST');

  sidecarApp.api('/api/health', async () => ({
    status: 'ok',
    mode: 'sidecar',
    hasLanguageServer: hasLanguageServerEnvironment(),
    checkedAt: new Date().toISOString(),
  }), 'GET');

  await sidecarApp.run();
}

const isEntrypoint = fileURLToPath(import.meta.url) === process.argv[1];

if (isEntrypoint && !isTruthyFlag(process.env.RUNNING_TASKS_NO_SERVER)) {
  if (process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) {
    startAntigravitySidecarServer().catch((exception) => {
      console.error('[running-tasks] Fatal sidecar startup error:', exception);
      process.exit(1);
    });
  } else {
    const requestedPort = Number.parseInt(process.env.PORT || String(DEFAULT_STANDALONE_PORT), 10) || DEFAULT_STANDALONE_PORT;
    startStandaloneServer({ port: requestedPort })
      .then(({ host, port }) => {
        console.log(`[running-tasks] Standalone dashboard listening on http://${host}:${port}`);
      })
      .catch((exception) => {
        console.error('[running-tasks] Fatal standalone server error:', exception);
        process.exit(1);
      });
  }
}
