(function initRunningServicesPanel() {
  const POLL_INTERVAL_MILLISECONDS = 60000;
  const FOCUS_REFRESH_THROTTLE_MILLISECONDS = 10000;
  const TOAST_DURATION_MILLISECONDS = 2000;
  const STOP_CONFIRM_WINDOW_MILLISECONDS = 3500;
  const STORAGE_KEY_TAB = 'agyServices.activeTab';
  const STORAGE_KEY_GROUPING = 'agyServices.groupByProject';
  const STORAGE_KEY_LANGUAGE = 'agyServices.language';
  const STORAGE_KEY_AUTO_REFRESH = 'agyServices.autoRefresh';
  const VALID_TABS = ['all', 'ports'];

  const MESSAGES = {
    zh: {
      tabAllServices: '全部服务',
      tabListeningPorts: '已开端口',
      groupByProject: '按项目分组',
      sortByPort: '按端口号排序',
      autoRefreshOn: '自动刷新（60s）已开启 · 点击切为纯按需刷新',
      autoRefreshOff: '纯按需刷新（0 后台占用）· 点击开启 60s 自动刷新',
      refresh: '立即刷新',
      searchPlaceholder: '搜索端口号、服务名、来源对话或项目…',
      allProjects: '全部项目',
      unassignedProject: '未关联项目',
      untitledConversation: '未命名对话',
      scanning: '正在扫描常驻服务与端口…',
      noServicesSummary: '当前没有运行中的常驻服务',
      servicesSummary: (serviceCount, portCount) => {
        if (portCount > 0) {
          return `${serviceCount} 个常驻服务 · ${portCount} 个开放端口`;
        }
        return `${serviceCount} 个常驻服务运行中`;
      },
      noPortBound: '未监听端口',
      inferredPortHint: '根据启动命令推断（进程可能正在启动）',
      openPortTitle: (url) => `打开 ${url}`,
      originLabel: '来源对话',
      jumpToConversation: '进入对话',
      orphanOriginTitle: '未关联到具体对话（Antigravity 残留子进程）',
      currentBadge: '当前会话',
      activeDuration: (formattedDuration) => `已运行 ${formattedDuration}`,
      syncedAgo: (relativeTime) => `${relativeTime}同步`,
      justNow: '刚刚',
      secondsAgo: (seconds) => `${seconds} 秒前`,
      minutesAgo: (minutes) => `${minutes} 分钟前`,
      hoursAgo: (hours) => `${hours} 小时前`,
      daysAgo: (days) => `${days} 天前`,
      emptyAllTitle: '目前没有运行中的常驻服务',
      emptyAllHint: '当 AI 在任意对话里启动后端、前端开发服务器或 MCP 等常驻服务时，这里会标出端口号和来源对话。',
      emptyPortsTitle: '目前没有检测到开放端口',
      emptyPortsHint: '当常驻服务成功监听本地端口后，会在这里按端口展示。',
      emptyFilteredTitle: '没有匹配筛选条件的服务',
      emptyFilteredHint: '尝试清空搜索关键词或切换到“全部项目”。',
      errorTitle: '无法获取服务与端口信息',
      retryButton: '重试',
      toggleLogTitle: '展开/收起实时日志',
      copyCommandTitle: '复制启动命令',
      stopServiceTitle: '停止该服务进程',
      stopConfirmLabel: '确认停止?',
      stoppingLabel: '停止中…',
      copiedCommandToast: '已复制启动命令',
      copiedUrlToast: '已复制服务地址',
      stoppedToast: (pid) => `已发送停止信号 (PID ${pid})`,
      stopFailedToast: (reason) => `停止失败：${reason}`,
      jumpUnavailableToast: '当前环境不支持直接跳转，已复制会话 ID',
      logHeader: '服务实时日志',
      logRefresh: '刷新日志',
      logOpenFile: '打开日志文件',
      logLoading: '正在读取日志…',
      logEmpty: '（暂无日志输出）',
      logLoadFailed: '日志读取失败',
      tabBadgeTitle: (serviceCount) => `服务 (${serviceCount})`,
      projectServiceCount: (serviceCount, portCount) => {
        if (portCount > 0) {
          return `${serviceCount} 个服务 · ${portCount} 端口`;
        }
        return `${serviceCount} 个服务`;
      },
    },
    en: {
      tabAllServices: 'All Services',
      tabListeningPorts: 'Open Ports',
      groupByProject: 'Group by project',
      sortByPort: 'Sort by port',
      autoRefreshOn: 'Auto-refresh (60s): On · Click for zero-idle manual mode',
      autoRefreshOff: 'On-demand mode (0% idle CPU) · Click to enable 60s auto-refresh',
      refresh: 'Refresh now',
      searchPlaceholder: 'Search port, service, origin chat, or project…',
      allProjects: 'All projects',
      unassignedProject: 'No project',
      untitledConversation: 'Untitled conversation',
      scanning: 'Scanning persistent services and ports…',
      noServicesSummary: 'No persistent services running',
      servicesSummary: (serviceCount, portCount) => {
        const serviceLabel = serviceCount === 1 ? '1 service' : `${serviceCount} services`;
        if (portCount <= 0) {
          return `${serviceLabel} running`;
        }
        const portLabel = portCount === 1 ? '1 open port' : `${portCount} open ports`;
        return `${serviceLabel} · ${portLabel}`;
      },
      noPortBound: 'No TCP port',
      inferredPortHint: 'Inferred from command line (service may still be starting)',
      openPortTitle: (url) => `Open ${url}`,
      originLabel: 'Started by',
      jumpToConversation: 'Open chat',
      orphanOriginTitle: 'Unlinked Antigravity background process',
      currentBadge: 'Current',
      activeDuration: (formattedDuration) => `Up ${formattedDuration}`,
      syncedAgo: (relativeTime) => `Synced ${relativeTime}`,
      justNow: 'just now',
      secondsAgo: (seconds) => `${seconds}s ago`,
      minutesAgo: (minutes) => `${minutes}m ago`,
      hoursAgo: (hours) => `${hours}h ago`,
      daysAgo: (days) => `${days}d ago`,
      emptyAllTitle: 'No persistent services running',
      emptyAllHint: 'When Antigravity starts a dev server, API, or MCP server in any chat, its port and source conversation will appear here.',
      emptyPortsTitle: 'No open listening ports detected',
      emptyPortsHint: 'Services listening on TCP ports will be listed here.',
      emptyFilteredTitle: 'No services match your filter',
      emptyFilteredHint: 'Clear the search query or switch back to All projects.',
      errorTitle: 'Unable to inspect running services',
      retryButton: 'Retry',
      toggleLogTitle: 'Toggle live log tail',
      copyCommandTitle: 'Copy start command',
      stopServiceTitle: 'Stop service process',
      stopConfirmLabel: 'Confirm?',
      stoppingLabel: 'Stopping…',
      copiedCommandToast: 'Command copied',
      copiedUrlToast: 'Service URL copied',
      stoppedToast: (pid) => `Sent SIGTERM to PID ${pid}`,
      stopFailedToast: (reason) => `Stop failed: ${reason}`,
      jumpUnavailableToast: 'Direct jump unavailable here; copied conversation ID',
      logHeader: 'Live log tail',
      logRefresh: 'Refresh',
      logOpenFile: 'Open log file',
      logLoading: 'Loading log…',
      logEmpty: '(No log output yet)',
      logLoadFailed: 'Unable to read log',
      tabBadgeTitle: (serviceCount) => `Services (${serviceCount})`,
      projectServiceCount: (serviceCount, portCount) => {
        const serviceText = serviceCount === 1 ? '1 service' : `${serviceCount} services`;
        return portCount > 0 ? `${serviceText} · ${portCount}p` : serviceText;
      },
    },
  };

  function readStorage(storageKey, fallbackValue) {
    try {
      const storedValue = localStorage.getItem(storageKey);
      return storedValue !== null ? storedValue : fallbackValue;
    } catch (exception) {
      console.warn('[running-tasks] localStorage read failed:', storageKey, exception.message);
      return fallbackValue;
    }
  }

  function writeStorage(storageKey, value) {
    try {
      localStorage.setItem(storageKey, String(value));
    } catch (exception) {
      console.warn('[running-tasks] localStorage write failed:', storageKey, exception.message);
    }
  }

  function detectInitialLanguage() {
    const savedLanguage = readStorage(STORAGE_KEY_LANGUAGE, '');
    if (savedLanguage === 'en' || savedLanguage === 'zh') {
      return savedLanguage;
    }
    return 'en';
  }

  function escapeHtml(rawValue) {
    return String(rawValue ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[character]));
  }

  function getCurrentConversationId() {
    const rawSearch = (typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string' && window.__ANTIGRAVITY_SIDECAR_SEARCH__)
      || location.search
      || '';
    const searchParams = new URLSearchParams(rawSearch);
    return (window.sidecar && window.sidecar.conversationId) || searchParams.get('conversationId') || '';
  }

  function syncThemeMode() {
    const probeElement = document.createElement('span');
    probeElement.style.cssText = 'position:absolute;visibility:hidden;color:var(--background, #181a1f)';
    document.documentElement.appendChild(probeElement);
    const computedColor = getComputedStyle(probeElement).color;
    probeElement.remove();

    const numericChannels = (computedColor.match(/[\d.]+/g) || []).map(Number);
    if (numericChannels.length < 3) {
      return;
    }
    const normalizationDivisor = computedColor.startsWith('color(') ? 1 : 255;
    const redChannel = numericChannels[0] / normalizationDivisor;
    const greenChannel = numericChannels[1] / normalizationDivisor;
    const blueChannel = numericChannels[2] / normalizationDivisor;
    const luminance = 0.2126 * redChannel + 0.7152 * greenChannel + 0.0722 * blueChannel;
    const resolvedTheme = luminance < 0.5 ? 'dark' : 'light';
    if (document.documentElement.dataset.theme !== resolvedTheme) {
      document.documentElement.dataset.theme = resolvedTheme;
    }
  }

  const savedTab = readStorage(STORAGE_KEY_TAB, 'all');
  const panelState = {
    language: detectInitialLanguage(),
    activeTab: VALID_TABS.includes(savedTab) ? savedTab : 'all',
    groupByProject: readStorage(STORAGE_KEY_GROUPING, 'true') !== 'false',
    // Default to on-demand refresh (0% idle CPU); refreshes on open, focus, stop, or manual click.
    autoRefreshEnabled: readStorage(STORAGE_KEY_AUTO_REFRESH, 'false') === 'true',
    selectedProjectId: 'all',
    searchQuery: '',
    snapshot: null,
    lastError: '',
    lastSyncedAt: 0,
    isFetching: false,
    isManualRefreshing: false,
    lastPublishedTabTitle: '',
    lastRenderedListSignature: '',
    pollIntervalId: 0,
    toastTimeoutId: 0,
    expandedLogServiceIds: new Set(),
    logCacheByServiceId: new Map(),
    confirmStopPid: 0,
    confirmStopTimerId: 0,
    stoppingPids: new Set(),
  };

  function translate() {
    return MESSAGES[panelState.language] || MESSAGES.en;
  }

  function formatRelativeTime(timestampMilliseconds) {
    const dictionary = translate();
    if (!timestampMilliseconds) {
      return '';
    }
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - timestampMilliseconds) / 1000));
    if (elapsedSeconds < 5) {
      return dictionary.justNow;
    }
    if (elapsedSeconds < 60) {
      return dictionary.secondsAgo(elapsedSeconds);
    }
    const elapsedMinutes = Math.floor(elapsedSeconds / 60);
    if (elapsedMinutes < 60) {
      return dictionary.minutesAgo(elapsedMinutes);
    }
    const elapsedHours = Math.floor(elapsedMinutes / 60);
    if (elapsedHours < 24) {
      return dictionary.hoursAgo(elapsedHours);
    }
    return dictionary.daysAgo(Math.floor(elapsedHours / 24));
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

  function isPaneHidden() {
    return document.hidden || window.innerWidth === 0 || window.innerHeight === 0;
  }

  function showToast(messageText) {
    const toastElement = document.getElementById('toast-banner');
    if (!toastElement) {
      return;
    }
    toastElement.textContent = messageText;
    toastElement.hidden = false;
    if (panelState.toastTimeoutId) {
      clearTimeout(panelState.toastTimeoutId);
    }
    panelState.toastTimeoutId = setTimeout(() => {
      toastElement.hidden = true;
      panelState.toastTimeoutId = 0;
    }, TOAST_DURATION_MILLISECONDS);
  }

  async function copyTextToClipboard(textToCopy) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(textToCopy);
        return true;
      }
    } catch (exception) {
      console.warn('[running-tasks] Clipboard API unavailable, falling back to execCommand:', exception.message);
    }
    try {
      const temporaryTextarea = document.createElement('textarea');
      temporaryTextarea.value = textToCopy;
      temporaryTextarea.setAttribute('readonly', '');
      temporaryTextarea.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(temporaryTextarea);
      temporaryTextarea.select();
      document.execCommand('copy');
      temporaryTextarea.remove();
      return true;
    } catch (exception) {
      console.error('[running-tasks] Failed to copy text:', exception.message);
      return false;
    }
  }

  async function openConversationById(conversationId) {
    if (!conversationId) {
      return;
    }
    if (window.sidecar && window.sidecar.ui && typeof window.sidecar.ui.toggleConversation === 'function') {
      window.sidecar.ui.toggleConversation(conversationId);
      return;
    }
    await copyTextToClipboard(conversationId);
    showToast(translate().jumpUnavailableToast);
  }

  async function openServiceUrl(serviceUrl) {
    if (!serviceUrl) {
      return;
    }
    if (window.sidecar && window.sidecar.ui && typeof window.sidecar.ui.openExternal === 'function') {
      window.sidecar.ui.openExternal(serviceUrl);
      return;
    }
    await copyTextToClipboard(serviceUrl);
    showToast(translate().copiedUrlToast);
  }

  function openLogFileUri(logUri) {
    if (!logUri) {
      return;
    }
    if (window.sidecar && window.sidecar.ui && typeof window.sidecar.ui.toggleAuxPane === 'function') {
      window.sidecar.ui.toggleAuxPane({ tabType: 'fileView', uri: logUri });
    }
  }

  function updateHostTabTitle(serviceCount) {
    if (!window.sidecar || !window.sidecar.ui || typeof window.sidecar.ui.setTabTitle !== 'function') {
      return;
    }
    const nextTitle = serviceCount > 0 ? translate().tabBadgeTitle(serviceCount) : '';
    if (nextTitle === panelState.lastPublishedTabTitle) {
      return;
    }
    panelState.lastPublishedTabTitle = nextTitle;
    window.sidecar.ui.setTabTitle(nextTitle || null);
  }

  function resolveProjectDisplayName(item) {
    if (item.isUnassignedProject || !item.projectName) {
      return translate().unassignedProject;
    }
    return item.projectName;
  }

  function getSidecarFetch() {
    return (window.sidecar && typeof window.sidecar.fetch === 'function')
      ? window.sidecar.fetch.bind(window.sidecar)
      : fetch;
  }

  function findServiceById(serviceId) {
    const services = panelState.snapshot?.services || [];
    return services.find((service) => service.serviceId === serviceId) || null;
  }

  async function loadServiceLog(serviceRecord) {
    const serviceId = serviceRecord.serviceId;
    panelState.logCacheByServiceId.set(serviceId, {
      loading: true,
      content: '',
      error: '',
      logUri: serviceRecord.logUri,
    });
    renderServiceList();

    try {
      const fetchFunction = getSidecarFetch();
      const queryString = new URLSearchParams({
        conversationId: serviceRecord.conversationId,
        stepIndex: String(serviceRecord.stepIndex),
      }).toString();
      const response = await fetchFunction(`/api/task-log?${queryString}`, { method: 'GET' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = await response.json();
      panelState.logCacheByServiceId.set(serviceId, {
        loading: false,
        content: payload.content || serviceRecord.logPreview || '',
        error: payload.error ? (payload.message || payload.error) : '',
        logUri: payload.logUri || serviceRecord.logUri || '',
      });
    } catch (exception) {
      panelState.logCacheByServiceId.set(serviceId, {
        loading: false,
        content: serviceRecord.logPreview || '',
        error: exception instanceof Error ? exception.message : String(exception),
        logUri: serviceRecord.logUri || '',
      });
    }
    renderServiceList();
  }

  async function stopServiceByPid(rootPid) {
    if (!rootPid || panelState.stoppingPids.has(rootPid)) {
      return;
    }
    panelState.confirmStopPid = 0;
    if (panelState.confirmStopTimerId) {
      clearTimeout(panelState.confirmStopTimerId);
      panelState.confirmStopTimerId = 0;
    }
    panelState.stoppingPids.add(rootPid);
    renderServiceList();

    try {
      const fetchFunction = getSidecarFetch();
      const response = await fetchFunction('/api/services/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rootPid }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.message || payload?.error || `HTTP ${response.status}`);
      }
      showToast(translate().stoppedToast(rootPid));
      setTimeout(() => {
        fetchServicesSnapshot(true);
      }, 600);
    } catch (exception) {
      const errorMessage = exception instanceof Error ? exception.message : String(exception);
      showToast(translate().stopFailedToast(errorMessage));
    } finally {
      panelState.stoppingPids.delete(rootPid);
      renderServiceList();
    }
  }

  function getServicesForCurrentTab() {
    const allServices = panelState.snapshot?.services || [];
    if (panelState.activeTab === 'ports') {
      return allServices.filter((service) => service.ports && service.ports.length > 0);
    }
    return allServices;
  }

  function matchesSearchQuery(serviceRecord, normalizedQuery) {
    if (!normalizedQuery) {
      return true;
    }
    const portTokens = (serviceRecord.ports || []).map((portItem) => `:${portItem.port} ${portItem.port} ${portItem.address}`);
    const searchableFields = [
      serviceRecord.title,
      serviceRecord.conversationTitle,
      serviceRecord.commandLine,
      resolveProjectDisplayName(serviceRecord),
      serviceRecord.folderPath,
      serviceRecord.workingDirectory,
      serviceRecord.rootPid ? `pid ${serviceRecord.rootPid}` : '',
      ...portTokens,
    ];
    return searchableFields.some((fieldValue) =>
      String(fieldValue || '').toLowerCase().includes(normalizedQuery)
    );
  }

  function filterServices(serviceRecords) {
    const normalizedQuery = panelState.searchQuery.trim().toLowerCase();
    return serviceRecords.filter((serviceRecord) => {
      if (panelState.selectedProjectId !== 'all' && serviceRecord.projectId !== panelState.selectedProjectId) {
        return false;
      }
      return matchesSearchQuery(serviceRecord, normalizedQuery);
    });
  }

  function applyStaticChromeLabels() {
    const dictionary = translate();
    document.documentElement.lang = panelState.language === 'zh' ? 'zh-CN' : 'en';

    document.querySelectorAll('[data-label-key]').forEach((labelElement) => {
      const key = labelElement.dataset.labelKey;
      if (typeof dictionary[key] === 'string') {
        labelElement.textContent = dictionary[key];
      }
    });

    document.querySelectorAll('.tab-button').forEach((tabButton) => {
      tabButton.setAttribute('aria-selected', String(tabButton.dataset.tab === panelState.activeTab));
    });

    document.querySelectorAll('#language-switch button').forEach((languageButton) => {
      languageButton.setAttribute(
        'aria-pressed',
        String(languageButton.dataset.language === panelState.language)
      );
    });

    const autoRefreshButton = document.getElementById('auto-refresh-button');
    if (autoRefreshButton) {
      autoRefreshButton.setAttribute('aria-pressed', String(panelState.autoRefreshEnabled));
      autoRefreshButton.title = panelState.autoRefreshEnabled
        ? dictionary.autoRefreshOn
        : dictionary.autoRefreshOff;
    }

    const groupToggleButton = document.getElementById('group-toggle-button');
    if (groupToggleButton) {
      groupToggleButton.setAttribute('aria-pressed', String(panelState.groupByProject));
      groupToggleButton.title = panelState.groupByProject
        ? dictionary.groupByProject
        : dictionary.sortByPort;
    }

    const refreshButton = document.getElementById('refresh-button');
    if (refreshButton) {
      refreshButton.title = dictionary.refresh;
      refreshButton.classList.toggle('is-spinning', panelState.isManualRefreshing);
    }

    const searchInput = document.getElementById('search-input');
    if (searchInput) {
      searchInput.placeholder = dictionary.searchPlaceholder;
    }

    const searchClearButton = document.getElementById('search-clear-button');
    if (searchClearButton) {
      searchClearButton.hidden = panelState.searchQuery.length === 0;
    }
  }

  function renderStatusStrip() {
    const dictionary = translate();
    const statusDot = document.getElementById('status-dot');
    const statusText = document.getElementById('status-text');
    const syncTimestamp = document.getElementById('sync-timestamp');
    const allBadge = document.getElementById('badge-all');
    const portsBadge = document.getElementById('badge-ports');

    if (panelState.lastError && !panelState.snapshot) {
      statusDot.className = 'status-dot is-error';
      statusText.textContent = dictionary.errorTitle;
      syncTimestamp.textContent = '';
      return;
    }

    if (!panelState.snapshot) {
      statusDot.className = 'status-dot';
      statusText.textContent = dictionary.scanning;
      syncTimestamp.textContent = '';
      return;
    }

    const summary = panelState.snapshot.summary || {};
    const serviceCount = Number(summary.serviceCount || 0);
    const openPortCount = Number(summary.openPortCount || 0);

    if (serviceCount > 0) {
      statusDot.className = 'status-dot is-live';
      statusText.textContent = dictionary.servicesSummary(serviceCount, openPortCount);
    } else {
      statusDot.className = 'status-dot';
      statusText.textContent = dictionary.noServicesSummary;
    }

    if (allBadge) {
      allBadge.textContent = String(serviceCount);
      allBadge.hidden = serviceCount <= 0;
    }
    if (portsBadge) {
      portsBadge.textContent = String(openPortCount);
      portsBadge.hidden = openPortCount <= 0;
    }

    if (syncTimestamp) {
      syncTimestamp.textContent = panelState.lastSyncedAt
        ? dictionary.syncedAgo(formatRelativeTime(panelState.lastSyncedAt))
        : '';
    }

    updateHostTabTitle(serviceCount);
  }

  function renderProjectFilters(tabServices) {
    const filterContainer = document.getElementById('project-filters');
    if (!filterContainer) {
      return;
    }

    const projectBuckets = new Map();
    for (const serviceRecord of tabServices) {
      if (!projectBuckets.has(serviceRecord.projectId)) {
        projectBuckets.set(serviceRecord.projectId, {
          projectId: serviceRecord.projectId,
          projectName: resolveProjectDisplayName(serviceRecord),
          serviceCount: 0,
        });
      }
      projectBuckets.get(serviceRecord.projectId).serviceCount += 1;
    }

    if (panelState.selectedProjectId !== 'all' && !projectBuckets.has(panelState.selectedProjectId)) {
      panelState.selectedProjectId = 'all';
    }

    if (projectBuckets.size <= 1) {
      filterContainer.hidden = true;
      filterContainer.innerHTML = '';
      return;
    }

    const sortedProjects = Array.from(projectBuckets.values()).sort(
      (leftProject, rightProject) => rightProject.serviceCount - leftProject.serviceCount
    );

    const dictionary = translate();
    const chipParts = [
      `<button type="button" class="filter-chip" data-project-filter="all" aria-pressed="${panelState.selectedProjectId === 'all'}">${escapeHtml(dictionary.allProjects)} <span class="tabular-nums">(${tabServices.length})</span></button>`,
    ];

    for (const projectItem of sortedProjects) {
      chipParts.push(
        `<button type="button" class="filter-chip" data-project-filter="${escapeHtml(projectItem.projectId)}" aria-pressed="${panelState.selectedProjectId === projectItem.projectId}">${escapeHtml(projectItem.projectName)} <span class="chip-count tabular-nums">${projectItem.serviceCount}</span></button>`
      );
    }

    filterContainer.innerHTML = chipParts.join('');
    filterContainer.hidden = false;
  }

  function renderPortBadgesHtml(serviceRecord) {
    const dictionary = translate();
    const ports = serviceRecord.ports || [];
    if (ports.length === 0) {
      return `<span class="no-port-badge">${escapeHtml(dictionary.noPortBound)}</span>`;
    }
    return ports.map((portItem) => {
      const inferredClass = portItem.verifiedLive ? '' : 'is-inferred';
      const titleText = portItem.verifiedLive
        ? `${portItem.address} · ${dictionary.openPortTitle(portItem.url)}`
        : `${dictionary.inferredPortHint} · ${dictionary.openPortTitle(portItem.url)}`;
      return `
        <button
          type="button"
          class="port-badge ${inferredClass}"
          data-open-url="${escapeHtml(portItem.url)}"
          title="${escapeHtml(titleText)}"
        >
          <span class="port-badge-dot" aria-hidden="true"></span>
          <span>:${escapeHtml(portItem.port)}</span>
        </button>
      `;
    }).join('');
  }

  function renderLogDrawerHtml(serviceRecord) {
    if (!panelState.expandedLogServiceIds.has(serviceRecord.serviceId)) {
      return '';
    }
    const dictionary = translate();
    const cachedLog = panelState.logCacheByServiceId.get(serviceRecord.serviceId);
    const logUri = (cachedLog && cachedLog.logUri) || serviceRecord.logUri || '';
    const canOpenFile = Boolean(logUri && window.sidecar && window.sidecar.ui && typeof window.sidecar.ui.toggleAuxPane === 'function');

    let logBodyText = serviceRecord.logPreview || dictionary.logEmpty;
    if (cachedLog) {
      if (cachedLog.loading) {
        logBodyText = dictionary.logLoading;
      } else if (cachedLog.error && !cachedLog.content) {
        logBodyText = `${dictionary.logLoadFailed}: ${cachedLog.error}`;
      } else {
        logBodyText = cachedLog.content || dictionary.logEmpty;
      }
    }

    const openFileButtonHtml = canOpenFile
      ? `<button type="button" class="text-link-button" data-open-log-uri="${escapeHtml(logUri)}">${escapeHtml(dictionary.logOpenFile)}</button>`
      : '';

    return `
      <div class="log-drawer">
        <div class="log-drawer-head">
          <span>${escapeHtml(dictionary.logHeader)}</span>
          <span class="log-drawer-actions">
            <button type="button" class="text-link-button" data-refresh-log-service="${escapeHtml(serviceRecord.serviceId)}">${escapeHtml(dictionary.logRefresh)}</button>
            ${openFileButtonHtml}
          </span>
        </div>
        <pre class="log-pre">${escapeHtml(logBodyText)}</pre>
      </div>
    `;
  }

  function renderServiceCardHtml(serviceRecord, showProjectPill, currentConversationId) {
    const dictionary = translate();
    const isCurrentConversation = Boolean(
      currentConversationId && serviceRecord.conversationId && serviceRecord.conversationId === currentConversationId
    );
    const hasConversationOrigin = Boolean(serviceRecord.conversationId);
    const isLogExpanded = panelState.expandedLogServiceIds.has(serviceRecord.serviceId);
    const isConfirmingStop = Boolean(serviceRecord.rootPid && panelState.confirmStopPid === serviceRecord.rootPid);
    const isStopping = Boolean(serviceRecord.rootPid && panelState.stoppingPids.has(serviceRecord.rootPid));

    const logButtonHtml = hasConversationOrigin && serviceRecord.stepIndex > 0
      ? `
        <button
          type="button"
          class="mini-action-button"
          data-toggle-log-service="${escapeHtml(serviceRecord.serviceId)}"
          aria-expanded="${String(isLogExpanded)}"
          title="${escapeHtml(dictionary.toggleLogTitle)}"
          aria-label="${escapeHtml(dictionary.toggleLogTitle)}"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
            <line x1="8" y1="13" x2="16" y2="13"/>
            <line x1="8" y1="17" x2="13" y2="17"/>
          </svg>
        </button>
      `
      : '';

    const stopButtonHtml = serviceRecord.rootPid > 0
      ? `
        <button
          type="button"
          class="mini-action-button is-danger ${isConfirmingStop ? 'is-confirming' : ''}"
          data-stop-pid="${escapeHtml(serviceRecord.rootPid)}"
          ${isStopping ? 'disabled' : ''}
          title="${escapeHtml(dictionary.stopServiceTitle)}"
          aria-label="${escapeHtml(dictionary.stopServiceTitle)}"
        >
          ${isStopping
            ? escapeHtml(dictionary.stoppingLabel)
            : (isConfirmingStop
              ? escapeHtml(dictionary.stopConfirmLabel)
              : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>')}
        </button>
      `
      : '';

    const originRowHtml = hasConversationOrigin
      ? `
        <div
          class="origin-row"
          role="button"
          tabindex="0"
          data-open-conversation="${escapeHtml(serviceRecord.conversationId)}"
          title="${escapeHtml(serviceRecord.conversationTitle || dictionary.untitledConversation)}"
        >
          <span class="origin-row-main">
            <span class="origin-label">${escapeHtml(dictionary.originLabel)}</span>
            <span class="origin-conversation-title">${escapeHtml(serviceRecord.conversationTitle || dictionary.untitledConversation)}</span>
          </span>
          <span class="origin-jump-hint">
            <span>${escapeHtml(dictionary.jumpToConversation)}</span>
            <span aria-hidden="true">↗</span>
          </span>
        </div>
      `
      : `
        <div class="origin-row is-orphan" title="${escapeHtml(serviceRecord.workingDirectory || '')}">
          <span class="origin-row-main">
            <span class="origin-conversation-title">${escapeHtml(
              serviceRecord.sourceType === 'client_process'
                ? `${serviceRecord.clientLabel || 'AI Client'}`
                : dictionary.orphanOriginTitle
            )}</span>
          </span>
        </div>
      `;

    const clientPillHtml = serviceRecord.clientLabel
      ? `<span class="pill pill-current">${escapeHtml(serviceRecord.clientLabel)}</span>`
      : '';

    const projectPillHtml = showProjectPill
      ? `<span class="pill pill-project" title="${escapeHtml(serviceRecord.folderPath || resolveProjectDisplayName(serviceRecord))}">${escapeHtml(resolveProjectDisplayName(serviceRecord))}</span>`
      : '';

    const currentPillHtml = isCurrentConversation
      ? `<span class="pill pill-current">${escapeHtml(dictionary.currentBadge)}</span>`
      : '';

    const uptimeHtml = serviceRecord.startedTimestampMilliseconds > 0
      ? `<span class="tabular-nums" data-started-at="${serviceRecord.startedTimestampMilliseconds}">${escapeHtml(dictionary.activeDuration(formatDuration(Date.now() - serviceRecord.startedTimestampMilliseconds)))}</span>`
      : '';

    const pidHtml = serviceRecord.rootPid > 0
      ? `<span class="meta-mono tabular-nums">PID ${escapeHtml(serviceRecord.rootPid)}</span>`
      : '';

    const bindAddressText = serviceRecord.ports?.[0]?.address || '';
    const bindAddressHtml = bindAddressText
      ? `<span class="meta-mono tabular-nums">${escapeHtml(bindAddressText)}</span>`
      : '';

    const commandPreviewHtml = serviceRecord.commandLine
      ? `<p class="command-preview" title="${escapeHtml(serviceRecord.commandLine)}">${escapeHtml(serviceRecord.commandLine)}</p>`
      : '';

    return `
      <article class="service-card ${serviceRecord.isListening ? 'is-listening' : ''} ${isCurrentConversation ? 'is-current' : ''}">
        <div class="service-top-row">
          <div class="port-badge-group">
            ${renderPortBadgesHtml(serviceRecord)}
          </div>
          <div class="service-actions">
            ${logButtonHtml}
            <button
              type="button"
              class="mini-action-button"
              data-copy-command="${escapeHtml(serviceRecord.commandLine || serviceRecord.title)}"
              title="${escapeHtml(dictionary.copyCommandTitle)}"
              aria-label="${escapeHtml(dictionary.copyCommandTitle)}"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="9" y="9" width="13" height="13" rx="2"/>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
              </svg>
            </button>
            ${stopButtonHtml}
          </div>
        </div>
        <h3 class="service-title">${escapeHtml(serviceRecord.title)}</h3>
        ${originRowHtml}
        ${commandPreviewHtml}
        <div class="meta-row">
          ${clientPillHtml}
          ${projectPillHtml}
          ${currentPillHtml}
          ${bindAddressHtml}
          ${pidHtml}
          ${uptimeHtml}
        </div>
        ${renderLogDrawerHtml(serviceRecord)}
      </article>
    `;
  }

  function renderEmptyStateHtml(hasFilterActive) {
    const dictionary = translate();
    if (hasFilterActive) {
      return `
        <div class="empty-state">
          <p class="empty-state-title">${escapeHtml(dictionary.emptyFilteredTitle)}</p>
          <div>${escapeHtml(dictionary.emptyFilteredHint)}</div>
        </div>
      `;
    }
    if (panelState.activeTab === 'ports') {
      return `
        <div class="empty-state">
          <p class="empty-state-title">${escapeHtml(dictionary.emptyPortsTitle)}</p>
          <div>${escapeHtml(dictionary.emptyPortsHint)}</div>
        </div>
      `;
    }
    return `
      <div class="empty-state">
        <p class="empty-state-title">${escapeHtml(dictionary.emptyAllTitle)}</p>
        <div>${escapeHtml(dictionary.emptyAllHint)}</div>
      </div>
    `;
  }

  function computeServiceListSignature(visibleServices, currentConversationId) {
    const expandedLogsKey = Array.from(panelState.expandedLogServiceIds)
      .sort()
      .map((serviceId) => {
        const cachedLog = panelState.logCacheByServiceId.get(serviceId);
        return `${serviceId}:${cachedLog ? `${cachedLog.loading ? '1' : '0'}:${cachedLog.content?.length || 0}:${cachedLog.error || ''}` : ''}`;
      })
      .join(',');
    const servicesKey = visibleServices.map((serviceRecord) => {
      const portsKey = (serviceRecord.ports || [])
        .map((portItem) => `${portItem.port}:${portItem.verifiedLive ? 1 : 0}:${portItem.address}`)
        .join(',');
      return [
        serviceRecord.serviceId,
        serviceRecord.rootPid,
        serviceRecord.title,
        serviceRecord.conversationId,
        serviceRecord.conversationTitle,
        serviceRecord.projectId,
        serviceRecord.projectName,
        portsKey,
      ].join('|');
    }).join(';;');

    return [
      panelState.language,
      panelState.activeTab,
      panelState.groupByProject ? '1' : '0',
      panelState.selectedProjectId,
      panelState.searchQuery.trim(),
      panelState.confirmStopPid,
      Array.from(panelState.stoppingPids).sort().join(','),
      currentConversationId,
      expandedLogsKey,
      servicesKey,
    ].join('##');
  }

  function renderServiceList(forceRender = false) {
    const container = document.getElementById('service-list-container');
    if (!container) {
      return;
    }

    const dictionary = translate();

    if (panelState.lastError && !panelState.snapshot) {
      panelState.lastRenderedListSignature = '';
      container.innerHTML = `
        <div class="error-state" role="alert">
          <p class="error-state-title">${escapeHtml(dictionary.errorTitle)}</p>
          <div>${escapeHtml(panelState.lastError)}</div>
          <button type="button" class="retry-button" id="retry-fetch-button">${escapeHtml(dictionary.retryButton)}</button>
        </div>
      `;
      return;
    }

    if (!panelState.snapshot) {
      panelState.lastRenderedListSignature = '';
      container.innerHTML = `<div class="empty-state">${escapeHtml(dictionary.scanning)}</div>`;
      return;
    }

    const tabServices = getServicesForCurrentTab();
    renderProjectFilters(tabServices);

    const visibleServices = filterServices(tabServices);
    const currentConversationId = getCurrentConversationId();
    const nextSignature = computeServiceListSignature(visibleServices, currentConversationId);
    if (!forceRender && nextSignature === panelState.lastRenderedListSignature) {
      return;
    }
    panelState.lastRenderedListSignature = nextSignature;

    const hasFilterActive = panelState.selectedProjectId !== 'all' || panelState.searchQuery.trim().length > 0;

    if (visibleServices.length === 0) {
      container.innerHTML = renderEmptyStateHtml(hasFilterActive);
      return;
    }

    if (!panelState.groupByProject || panelState.selectedProjectId !== 'all') {
      container.innerHTML = `
        <div class="service-card-list">
          ${visibleServices.map((serviceRecord) => renderServiceCardHtml(serviceRecord, true, currentConversationId)).join('')}
        </div>
      `;
      return;
    }

    const groupedByProject = new Map();
    for (const serviceRecord of visibleServices) {
      if (!groupedByProject.has(serviceRecord.projectId)) {
        groupedByProject.set(serviceRecord.projectId, {
          projectId: serviceRecord.projectId,
          projectName: resolveProjectDisplayName(serviceRecord),
          folderPath: serviceRecord.folderPath,
          portCount: 0,
          services: [],
        });
      }
      const groupEntry = groupedByProject.get(serviceRecord.projectId);
      groupEntry.services.push(serviceRecord);
      groupEntry.portCount += (serviceRecord.ports || []).length;
    }

    const sortedGroups = Array.from(groupedByProject.values()).sort((leftGroup, rightGroup) => {
      if (leftGroup.services.length !== rightGroup.services.length) {
        return rightGroup.services.length - leftGroup.services.length;
      }
      return leftGroup.projectName.localeCompare(rightGroup.projectName);
    });

    container.innerHTML = sortedGroups.map((projectGroup) => `
      <section class="project-group">
        <div class="project-group-header" title="${escapeHtml(projectGroup.folderPath || projectGroup.projectName)}">
          <span class="project-group-name">${escapeHtml(projectGroup.projectName)}</span>
          <span class="project-group-count tabular-nums">${escapeHtml(dictionary.projectServiceCount(projectGroup.services.length, projectGroup.portCount))}</span>
        </div>
        <div class="service-card-list">
          ${projectGroup.services.map((serviceRecord) => renderServiceCardHtml(serviceRecord, false, currentConversationId)).join('')}
        </div>
      </section>
    `).join('');
  }

  function renderAll() {
    applyStaticChromeLabels();
    renderStatusStrip();
    renderServiceList();
  }

  async function fetchServicesSnapshot(forceRefresh = false) {
    if (panelState.isFetching && !forceRefresh) {
      return;
    }
    panelState.isFetching = true;
    if (forceRefresh) {
      panelState.isManualRefreshing = true;
      applyStaticChromeLabels();
    }

    try {
      const fetchFunction = getSidecarFetch();
      const endpointUrl = forceRefresh ? '/api/services?refresh=1' : '/api/services';
      const response = await fetchFunction(endpointUrl, { method: 'GET' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = await response.json();
      if (payload && payload.error) {
        panelState.lastError = payload.message || payload.error;
      } else {
        panelState.snapshot = payload;
        panelState.lastError = '';
        panelState.lastSyncedAt = Date.now();
      }
    } catch (exception) {
      panelState.lastError = exception instanceof Error ? exception.message : String(exception);
    } finally {
      panelState.isFetching = false;
      panelState.isManualRefreshing = false;
      renderAll();
    }
  }

  function bindEventHandlers() {
    document.addEventListener('click', (event) => {
      const openUrlButton = event.target.closest('[data-open-url]');
      if (openUrlButton) {
        event.stopPropagation();
        openServiceUrl(openUrlButton.dataset.openUrl);
        return;
      }

      const stopButton = event.target.closest('[data-stop-pid]');
      if (stopButton) {
        event.stopPropagation();
        const targetPid = Number.parseInt(stopButton.dataset.stopPid, 10);
        if (!Number.isFinite(targetPid) || targetPid <= 0) {
          return;
        }
        if (panelState.confirmStopPid === targetPid) {
          stopServiceByPid(targetPid);
        } else {
          panelState.confirmStopPid = targetPid;
          if (panelState.confirmStopTimerId) {
            clearTimeout(panelState.confirmStopTimerId);
          }
          panelState.confirmStopTimerId = setTimeout(() => {
            panelState.confirmStopPid = 0;
            panelState.confirmStopTimerId = 0;
            renderServiceList();
          }, STOP_CONFIRM_WINDOW_MILLISECONDS);
          renderServiceList();
        }
        return;
      }

      const copyCommandButton = event.target.closest('[data-copy-command]');
      if (copyCommandButton) {
        event.stopPropagation();
        copyTextToClipboard(copyCommandButton.dataset.copyCommand).then((copied) => {
          if (copied) {
            showToast(translate().copiedCommandToast);
          }
        });
        return;
      }

      const toggleLogButton = event.target.closest('[data-toggle-log-service]');
      if (toggleLogButton) {
        event.stopPropagation();
        const serviceId = toggleLogButton.dataset.toggleLogService;
        if (panelState.expandedLogServiceIds.has(serviceId)) {
          panelState.expandedLogServiceIds.delete(serviceId);
          renderServiceList();
        } else {
          panelState.expandedLogServiceIds.add(serviceId);
          const matchedService = findServiceById(serviceId);
          if (matchedService) {
            loadServiceLog(matchedService);
          } else {
            renderServiceList();
          }
        }
        return;
      }

      const refreshLogButton = event.target.closest('[data-refresh-log-service]');
      if (refreshLogButton) {
        event.stopPropagation();
        const matchedService = findServiceById(refreshLogButton.dataset.refreshLogService);
        if (matchedService) {
          loadServiceLog(matchedService);
        }
        return;
      }

      const openLogButton = event.target.closest('[data-open-log-uri]');
      if (openLogButton) {
        event.stopPropagation();
        openLogFileUri(openLogButton.dataset.openLogUri);
        return;
      }

      const originRow = event.target.closest('[data-open-conversation]');
      if (originRow) {
        event.stopPropagation();
        openConversationById(originRow.dataset.openConversation);
        return;
      }

      const tabButton = event.target.closest('.tab-button[data-tab]');
      if (tabButton) {
        panelState.activeTab = tabButton.dataset.tab;
        panelState.selectedProjectId = 'all';
        writeStorage(STORAGE_KEY_TAB, panelState.activeTab);
        renderAll();
        return;
      }

      const languageButton = event.target.closest('#language-switch button[data-language]');
      if (languageButton) {
        panelState.language = languageButton.dataset.language;
        writeStorage(STORAGE_KEY_LANGUAGE, panelState.language);
        renderAll();
        return;
      }

      const projectChip = event.target.closest('[data-project-filter]');
      if (projectChip) {
        panelState.selectedProjectId = projectChip.dataset.projectFilter;
        renderServiceList();
        return;
      }

      if (event.target.closest('#auto-refresh-button')) {
        panelState.autoRefreshEnabled = !panelState.autoRefreshEnabled;
        writeStorage(STORAGE_KEY_AUTO_REFRESH, panelState.autoRefreshEnabled);
        syncAutoRefreshTimer();
        applyStaticChromeLabels();
        return;
      }

      if (event.target.closest('#group-toggle-button')) {
        panelState.groupByProject = !panelState.groupByProject;
        writeStorage(STORAGE_KEY_GROUPING, panelState.groupByProject);
        renderAll();
        return;
      }

      if (event.target.closest('#refresh-button') || event.target.closest('#retry-fetch-button')) {
        fetchServicesSnapshot(true);
        return;
      }

      if (event.target.closest('#search-clear-button')) {
        panelState.searchQuery = '';
        const searchInput = document.getElementById('search-input');
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        applyStaticChromeLabels();
        renderServiceList();
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      const originRow = event.target.closest('[data-open-conversation]');
      if (!originRow) {
        return;
      }
      event.preventDefault();
      openConversationById(originRow.dataset.openConversation);
    });

    const searchInput = document.getElementById('search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (event) => {
        panelState.searchQuery = event.target.value || '';
        applyStaticChromeLabels();
        renderServiceList();
      });
      searchInput.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && panelState.searchQuery) {
          event.preventDefault();
          panelState.searchQuery = '';
          searchInput.value = '';
          applyStaticChromeLabels();
          renderServiceList();
        }
      });
    }

    function refreshOnWake() {
      if (isPaneHidden()) {
        return;
      }
      if (Date.now() - panelState.lastSyncedAt < FOCUS_REFRESH_THROTTLE_MILLISECONDS) {
        return;
      }
      fetchServicesSnapshot(false);
    }

    document.addEventListener('visibilitychange', refreshOnWake);
    window.addEventListener('focus', refreshOnWake);
  }

  function showBootFailure(errorDetail) {
    const container = document.getElementById('service-list-container');
    if (!container) {
      return;
    }
    const detailText = errorDetail instanceof Error ? errorDetail.message : String(errorDetail || 'Unknown error');
    container.innerHTML = `
      <div class="error-state" role="alert">
        <p class="error-state-title">${escapeHtml(translate().errorTitle)}</p>
        <div>${escapeHtml(detailText)}</div>
      </div>
    `;
  }

  window.addEventListener('error', (event) => {
    showBootFailure(event.error || event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    showBootFailure(event.reason);
  });

  let themeSyncFrameId = 0;
  function scheduleThemeSync() {
    if (themeSyncFrameId) {
      return;
    }
    themeSyncFrameId = requestAnimationFrame(() => {
      themeSyncFrameId = 0;
      syncThemeMode();
    });
  }

  function syncAutoRefreshTimer() {
    if (panelState.pollIntervalId) {
      clearInterval(panelState.pollIntervalId);
      panelState.pollIntervalId = 0;
    }
    if (panelState.autoRefreshEnabled) {
      panelState.pollIntervalId = setInterval(() => {
        if (!isPaneHidden()) {
          fetchServicesSnapshot(false);
        }
      }, POLL_INTERVAL_MILLISECONDS);
    }
  }

  syncThemeMode();
  new MutationObserver(() => {
    scheduleThemeSync();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

  bindEventHandlers();
  renderAll();
  fetchServicesSnapshot(true);
  syncAutoRefreshTimer();
})();
