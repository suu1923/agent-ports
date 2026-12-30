import http from 'node:http';
import https from 'node:https';

const CONVERSATION_SERVICE_PATH_PREFIX = '/product.v1.ConversationService/';
const CONNECT_PROTOCOL_VERSION = '1';
const REQUEST_TIMEOUT_MILLISECONDS = 5000;
const DEFAULT_PAGE_SIZE = 100;
const SUBAGENT_PAGE_SIZE = 50;
const MAX_LIST_PAGES = 3;

function readLanguageServerConfig() {
  const rawAddress = (process.env.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrfToken = (process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (!rawAddress || !csrfToken) {
    const missingConfigError = new Error(
      'Missing ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN in environment.'
    );
    missingConfigError.code = 'LANGUAGE_SERVER_UNAVAILABLE';
    throw missingConfigError;
  }
  const normalizedUrl = rawAddress.startsWith('http://') || rawAddress.startsWith('https://')
    ? rawAddress
    : `http://${rawAddress}`;
  return {
    baseUrl: new URL(normalizedUrl),
    csrfToken,
  };
}

/**
 * Invokes a Connect HTTP+JSON method on the local Antigravity ConversationService.
 */
export function callConversationService(methodName, requestBody) {
  let serverConfig;
  try {
    serverConfig = readLanguageServerConfig();
  } catch (exception) {
    return Promise.reject(exception);
  }

  return new Promise((resolvePromise, rejectPromise) => {
    const serializedBody = JSON.stringify(requestBody || {});
    const transportModule = serverConfig.baseUrl.protocol === 'https:' ? https : http;
    const requestOptions = {
      hostname: serverConfig.baseUrl.hostname,
      port: serverConfig.baseUrl.port,
      path: `${CONVERSATION_SERVICE_PATH_PREFIX}${methodName}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': CONNECT_PROTOCOL_VERSION,
        'x-antigravity-csrf-token': serverConfig.csrfToken,
        'Content-Length': Buffer.byteLength(serializedBody),
      },
      timeout: REQUEST_TIMEOUT_MILLISECONDS,
      rejectUnauthorized: false,
    };

    const clientRequest = transportModule.request(requestOptions, (serverResponse) => {
      let responseText = '';
      serverResponse.setEncoding('utf8');
      serverResponse.on('data', (chunk) => {
        responseText += chunk;
      });
      serverResponse.on('end', () => {
        const statusCode = serverResponse.statusCode || 0;
        if (statusCode < 200 || statusCode >= 300) {
          const httpError = new Error(
            `ConversationService/${methodName} failed with HTTP ${statusCode}: ${responseText.slice(0, 240)}`
          );
          httpError.statusCode = statusCode;
          rejectPromise(httpError);
          return;
        }
        if (!responseText.trim()) {
          resolvePromise({});
          return;
        }
        try {
          resolvePromise(JSON.parse(responseText));
        } catch (exception) {
          rejectPromise(
            new Error(`Failed to parse JSON from ConversationService/${methodName}: ${exception.message}`)
          );
        }
      });
    });

    clientRequest.on('timeout', () => {
      clientRequest.destroy(new Error(`ConversationService/${methodName} timed out after ${REQUEST_TIMEOUT_MILLISECONDS}ms`));
    });
    clientRequest.on('error', (exception) => {
      rejectPromise(exception);
    });
    clientRequest.end(serializedBody);
  });
}

/**
 * Fetches recent non-archived top-level conversations across all projects.
 * Paginates up to MAX_LIST_PAGES so long-running conversations that have not
 * emitted a recent update are still discovered.
 */
export async function listTopLevelConversations() {
  const collectedConversations = [];
  const seenConversationIds = new Set();
  let pageToken = '';

  for (let pageIndex = 0; pageIndex < MAX_LIST_PAGES; pageIndex += 1) {
    const requestPayload = {
      pageSize: DEFAULT_PAGE_SIZE,
      includeArchived: false,
    };
    if (pageToken) {
      requestPayload.pageToken = pageToken;
    }

    const responsePayload = await callConversationService('ListConversations', requestPayload);
    const pageConversations = Array.isArray(responsePayload?.conversations)
      ? responsePayload.conversations
      : [];

    for (const conversation of pageConversations) {
      const conversationId = typeof conversation?.id === 'string' ? conversation.id : '';
      if (!conversationId || seenConversationIds.has(conversationId)) {
        continue;
      }
      seenConversationIds.add(conversationId);
      collectedConversations.push(conversation);
    }

    const nextPageToken = typeof responsePayload?.nextPageToken === 'string'
      ? responsePayload.nextPageToken.trim()
      : '';
    if (!nextPageToken || pageConversations.length === 0) {
      break;
    }
    pageToken = nextPageToken;
  }

  return collectedConversations;
}

/**
 * Lists child subagent conversations spawned by a parent conversation.
 * ListConversations omits agent-started child conversations unless parentConversationId is provided.
 */
export async function listChildConversations(parentConversationId) {
  if (!parentConversationId) {
    return [];
  }
  const responsePayload = await callConversationService('ListConversations', {
    parentConversationId,
    pageSize: SUBAGENT_PAGE_SIZE,
    includeArchived: false,
  });
  return Array.isArray(responsePayload?.conversations) ? responsePayload.conversations : [];
}

export async function getConversationById(conversationId) {
  if (!conversationId) {
    return null;
  }
  return callConversationService('GetConversation', { conversationId });
}

export function hasLanguageServerEnvironment() {
  return Boolean(
    (process.env.ANTIGRAVITY_LS_ADDRESS || '').trim()
    && (process.env.ANTIGRAVITY_CSRF_TOKEN || '').trim()
  );
}
