const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, WebContentsView, ipcMain, shell, dialog } = require('electron');

const ENV_PATH = path.join(__dirname, '..', '.env');
require('dotenv').config({ path: ENV_PATH });

const { Store } = require('./store');
const { scanAndMask, scanFileUpload } = require('./dlp');
const { LocalRAG } = require('./rag');
const { researchDomainWithTavily, searchWebWithTavily, isLikelyAiDomainHint } = require('./tavily');
const { NebiusClient } = require('./nebius');
const { GREEN_FLAGS, RED_FLAGS } = require('./policy-rules');

const TOP_CHROME_HEIGHT = 84;
const SIDEBAR_WIDTH = 380;

const store = new Store();
const rag = new LocalRAG();

const apiConfig = {
  tavilyApiKey: process.env.TAVILY_API_KEY || '',
  nebiusApiKey: process.env.NEBIUS_API_KEY || '',
  nebiusBaseUrl: process.env.NEBIUS_BASE_URL || 'https://api.tokenfactory.nebius.com/v1',
  nebiusModel: process.env.NEBIUS_MODEL || 'meta-llama/Meta-Llama-3.1-70B-Instruct'
};

const nebius = new NebiusClient({
  apiKey: apiConfig.nebiusApiKey,
  baseUrl: apiConfig.nebiusBaseUrl,
  model: apiConfig.nebiusModel
});

let mainWindow = null;
let sidebarOpen = false;
let modalOpen = false;
let tabCounter = 1;
const tabs = new Map(); // id -> { id, title, url, isInternal, internalPage, internalPayload, view, privacyState, toolStatus, domain, tempAllowed }
let activeTabId = null;

function persistEnvFile() {
  const content = [
    '# AegisBrowse local environment configuration (do NOT share publicly)',
    `TAVILY_API_KEY=${apiConfig.tavilyApiKey}`,
    `NEBIUS_API_KEY=${apiConfig.nebiusApiKey}`,
    `NEBIUS_BASE_URL=${apiConfig.nebiusBaseUrl}`,
    `NEBIUS_MODEL=${apiConfig.nebiusModel}`,
    ''
  ].join('\n');
  fs.writeFileSync(ENV_PATH, content, 'utf8');
}

function getApiStatus() {
  return {
    tavilyConfigured: Boolean(apiConfig.tavilyApiKey.trim()),
    nebiusConfigured: Boolean(apiConfig.nebiusApiKey.trim()),
    nebiusBaseUrl: apiConfig.nebiusBaseUrl,
    nebiusModel: apiConfig.nebiusModel
  };
}

function serializeTabs() {
  return Array.from(tabs.values()).map((t) => ({
    id: t.id,
    title: t.title,
    url: t.url,
    domain: t.domain,
    isInternal: t.isInternal,
    internalPage: t.internalPage,
    internalPayload: t.internalPayload || null,
    privacyState: t.privacyState,
    toolStatus: t.toolStatus,
    canGoBack: Boolean(t.view && t.view.webContents.canGoBack()),
    canGoForward: Boolean(t.view && t.view.webContents.canGoForward())
  }));
}

function emitState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('aegis:state-update', {
    tabs: serializeTabs(),
    activeTabId,
    sidebarOpen,
    apiStatus: getApiStatus(),
    openAlertCount: store.getDashboardData().summary.openAlertCount
  });
}

function emitDashboard() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('aegis:dashboard-update', store.getDashboardData());
  emitState();
}

function sendToast(title, message, severity = 'INFO') {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('aegis:toast', { title, message, severity, ts: Date.now() });
}

function layoutViews() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [winW, winH] = mainWindow.getContentSize();
  const contentW = Math.max(200, winW - (sidebarOpen ? SIDEBAR_WIDTH : 0));
  const contentH = Math.max(200, winH - TOP_CHROME_HEIGHT);

  for (const tab of tabs.values()) {
    if (!tab.view) continue;
    const shouldShow = tab.id === activeTabId && !tab.isInternal && !modalOpen;
    if (shouldShow) {
      tab.view.setBounds({ x: 0, y: TOP_CHROME_HEIGHT, width: contentW, height: contentH });
      tab.view.setVisible(true);
    } else {
      tab.view.setVisible(false);
    }
  }
}

function ensureWebView(tab) {
  if (tab.view) return tab.view;

  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'content-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const wc = view.webContents;

  wc.on('page-title-updated', (_, title) => {
    tab.title = title || tab.domain || 'Web Page';
    emitState();
  });

  wc.on('did-navigate', (_, url) => {
    tab.url = url;
    tab.domain = store.normalizeDomain(url);
    refreshTabPrivacyBadge(tab);
    emitState();
  });

  wc.on('did-navigate-in-page', (_, url) => {
    tab.url = url;
    tab.domain = store.normalizeDomain(url);
    emitState();
  });

  wc.on('did-fail-load', (_, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3) return; // Aborted navigation
    tab.isInternal = true;
    tab.internalPage = 'blocked';
    tab.internalPayload = {
      type: 'LOAD_ERROR',
      domain: store.normalizeDomain(validatedURL || tab.url),
      url: validatedURL || tab.url,
      error: errorDescription || `Connection error (${errorCode})`
    };
    tab.title = 'Page Unavailable';
    layoutViews();
    emitState();
  });

  wc.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      navigateTab(tab.id, url);
    }
    return { action: 'deny' };
  });

  wc.on('will-navigate', async (event, url) => {
    if (!url.startsWith('http://') && !url.startsWith('https://')) return;
    const nextDomain = store.normalizeDomain(url);
    if (!nextDomain || nextDomain === tab.domain) return;

    const existing = store.findTool(nextDomain);
    if (existing && existing.status === 'BLOCKED' && !tab.tempAllowed?.has(nextDomain)) {
      event.preventDefault();
      showBlockedPage(tab, existing, url);
      return;
    }

    if (!existing && !store.isSafeNonAIDomain(nextDomain) && store.getRulebook().settings.autoCheckUnknownWithTavily) {
      if (isLikelyAiDomainHint(nextDomain)) {
        event.preventDefault();
        runGatekeeperFlow(tab, url, nextDomain);
      }
    }
  });

  tab.view = view;
  mainWindow.contentView.addChildView(view);
  layoutViews();
  return view;
}

function refreshTabPrivacyBadge(tab) {
  if (tab.isInternal) {
    tab.privacyState = 'INTERNAL';
    tab.toolStatus = 'WORKSPACE';
    return;
  }
  const tool = store.findTool(tab.domain);
  if (tool && tool.isAiTool) {
    tab.privacyState = 'GOVERNED';
    tab.toolStatus = tool.status;
  } else if (tool && tool.status === 'BLOCKED') {
    tab.privacyState = 'BLOCKED';
    tab.toolStatus = 'BLOCKED';
  } else {
    tab.privacyState = 'PRIVACY_IDLE';
    tab.toolStatus = 'NORMAL_SITE';
  }
}

function createTab(initialPage = 'home') {
  const id = `tab-${tabCounter++}`;
  const titles = {
    home: 'Workspace Home',
    lab: 'Safe Testing Lab',
    admin: 'Security Dashboard',
    rules: 'Company Rule Book'
  };
  const tab = {
    id,
    title: titles[initialPage] || 'New Tab',
    url: `aegis://${initialPage}`,
    domain: 'aegis.local',
    isInternal: true,
    internalPage: initialPage,
    internalPayload: null,
    view: null,
    privacyState: 'INTERNAL',
    toolStatus: 'WORKSPACE',
    tempAllowed: new Set()
  };
  tabs.set(id, tab);
  activeTabId = id;
  layoutViews();
  emitState();
  return tab;
}

function showBlockedPage(tab, toolRecord, targetUrl) {
  tab.isInternal = true;
  tab.internalPage = 'blocked';
  tab.url = `aegis://gatekeeper/${toolRecord.domain}`;
  tab.domain = toolRecord.domain;
  tab.title = `Blocked · ${toolRecord.name || toolRecord.domain}`;
  tab.internalPayload = {
    type: 'POLICY_VERDICT',
    targetUrl,
    tool: toolRecord
  };
  refreshTabPrivacyBadge(tab);
  layoutViews();
  emitState();
}

async function runGatekeeperFlow(tab, targetUrl, domain, forceRefresh = false) {
  tab.isInternal = true;
  tab.internalPage = 'gatekeeper';
  tab.url = `aegis://checking/${domain}`;
  tab.domain = domain;
  tab.title = `Checking ${domain}…`;
  tab.internalPayload = {
    type: 'CHECKING',
    domain,
    targetUrl,
    step: 1
  };
  layoutViews();
  emitState();

  const sendProgress = (step, label, detail) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    tab.internalPayload = { type: 'CHECKING', domain, targetUrl, step, label, detail };
    mainWindow.webContents.send('aegis:gatekeeper-progress', {
      tabId: tab.id,
      domain,
      step,
      label,
      detail
    });
  };

  // Step 1: Check cache unless forced
  if (!forceRefresh) {
    const cached = store.findTool(domain);
    if (cached) {
      if (cached.status === 'BLOCKED') {
        showBlockedPage(tab, cached, targetUrl);
      } else {
        loadExternalUrl(tab, targetUrl, cached);
      }
      return cached;
    }
  }

  // Step 2: Tavily live research
  sendProgress(2, 'Tavily researching privacy policy & data-training terms…', `Querying public policy sources for ${domain}`);
  const tavilyData = await researchDomainWithTavily(domain, apiConfig.tavilyApiKey);
  if (tavilyData.live) store.recordTavilyScan();

  // Step 3: Nebius AI Rule Book evaluation (Green/Red Flags + Account Tier + Quick Decision Logic)
  sendProgress(3, 'Nebius AI matching findings against Green & Red Flag rules…', `Mode: ${nebius.hasKey() ? 'Live Nebius Token Factory' : 'Deterministic Rule Engine'}`);
  const verdict = await nebius.evaluateToolPolicy(domain, tavilyData, store.getRulebook(), { rawUrl: targetUrl });

  // Step 4: Auto-update Rule Book cache
  sendProgress(4, 'Updating Company Rule Book dynamically…', `Risk: ${verdict.riskLevel || verdict.status} → ${verdict.status}`);
  const savedTool = store.upsertTool(verdict);

  // Strict binary logic:
  // APPROVED => open directly, zero interstitial, zero toast!
  // BLOCKED => show strictly "This app is not allowed" + silent backend alert!
  const alertSev = savedTool.alertSeverity || (savedTool.status === 'BLOCKED' ? 'HIGH' : 'LOW');
  if (savedTool.status !== 'APPROVED') {
    store.recordEvent({
      severity: alertSev,
      action: 'TOOL_BLOCKED_STRICT',
      domain: savedTool.domain,
      categories: savedTool.ruleConflicts || ['Policy Violation'],
      maskedSnippet: `[Strict Gatekeeper] Blocked ${savedTool.domain} (${savedTool.accountTier || 'PERSONAL_FREE'}).`,
      reason: (savedTool.redFlagsMatched || []).map((r) => r.name).join(', ') || savedTool.summary,
      recommendation: 'Blocked automatically by strict Rule Book.',
      blocked: true,
      mode: verdict.mode
    });
    emitDashboard();
    showBlockedPage(tab, savedTool, targetUrl);
    return savedTool;
  }

  emitDashboard();
  loadExternalUrl(tab, targetUrl, savedTool);
  return savedTool;
}

function loadExternalUrl(tab, targetUrl, toolRecord = null) {
  const view = ensureWebView(tab);
  tab.isInternal = false;
  tab.internalPage = null;
  tab.internalPayload = null;
  tab.url = targetUrl;
  tab.domain = store.normalizeDomain(targetUrl);
  tab.title = tab.domain;
  refreshTabPrivacyBadge(tab);
  layoutViews();
  emitState();
  view.webContents.loadURL(targetUrl);
}

function parseUserNavigation(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) return { type: 'internal', page: 'home' };

  if (input.startsWith('aegis://')) {
    const page = input.replace('aegis://', '').split('/')[0].toLowerCase();
    if (['home', 'lab', 'admin', 'rules'].includes(page)) {
      return { type: 'internal', page };
    }
    return { type: 'internal', page: 'home' };
  }

  // If it looks like a URL or domain
  const looksLikeDomain = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(input)
    || /^https?:\/\//i.test(input);
  if (looksLikeDomain) {
    const url = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    return { type: 'url', url, domain: store.normalizeDomain(url) };
  }

  // Treat anything else as an in-browser search!
  return { type: 'search', query: input };
}

async function runInBrowserSearch(tab, query) {
  tab.isInternal = true;
  tab.internalPage = 'search';
  tab.url = `aegis://search?q=${encodeURIComponent(query)}`;
  tab.domain = 'aegis.local';
  tab.title = `${query} - Search`;
  tab.internalPayload = { query, loading: true, results: [] };
  refreshTabPrivacyBadge(tab);
  layoutViews();
  emitState();

  const data = await searchWebWithTavily(query, apiConfig.tavilyApiKey);
  tab.internalPayload = { query, loading: false, live: data.live, results: data.results, error: data.error || null };
  emitState();
}

async function navigateTab(tabId, rawInput) {
  const tab = tabs.get(tabId);
  if (!tab) return;

  const parsed = parseUserNavigation(rawInput);
  if (parsed.type === 'search') {
    await runInBrowserSearch(tab, parsed.query);
    return;
  }
  if (parsed.type === 'internal') {
    tab.isInternal = true;
    tab.internalPage = parsed.page;
    tab.internalPayload = null;
    tab.url = `aegis://${parsed.page}`;
    tab.domain = 'aegis.local';
    const titles = {
      home: 'Workspace Home',
      lab: 'Safe Testing Lab',
      admin: 'Security Dashboard',
      rules: 'Company Rule Book'
    };
    tab.title = titles[parsed.page] || 'AegisBrowse';
    refreshTabPrivacyBadge(tab);
    layoutViews();
    emitState();
    return;
  }

  const { url, domain } = parsed;
  const known = store.findTool(domain);
  if (known) {
    if (known.status === 'BLOCKED' && !tab.tempAllowed?.has(domain)) {
      showBlockedPage(tab, known, url);
      return;
    }
    loadExternalUrl(tab, url, known);
    return;
  }

  // Privacy-first: known safe non-AI sites bypass Tavily completely
  if (store.isSafeNonAIDomain(domain) || !store.getRulebook().settings.autoCheckUnknownWithTavily) {
    loadExternalUrl(tab, url, null);
    return;
  }

  // Search engine stays silent
  if (domain === 'duckduckgo.com' || domain === 'google.com' || domain === 'bing.com') {
    loadExternalUrl(tab, url, null);
    return;
  }

  // Unknown domain → Live Tavily + Nebius Gatekeeper!
  await runGatekeeperFlow(tab, url, domain);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 880,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#42080f',
    title: 'Offi',
    icon: path.join(__dirname, '..', 'assets', 'offi-globe.ico'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'shell-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.removeMenu();
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('resize', () => layoutViews());
  mainWindow.on('maximize', () => layoutViews());
  mainWindow.on('unmaximize', () => layoutViews());

  mainWindow.webContents.once('did-finish-load', () => {
    createTab('home');
  });
}

// ---------------- IPC HANDLERS ----------------

ipcMain.handle('aegis:get-bootstrap', () => ({
  tabs: serializeTabs(),
  activeTabId,
  sidebarOpen,
  apiStatus: getApiStatus(),
  dashboard: store.getDashboardData(),
  ragDocs: rag.listDocs(),
  policySpec: { greenFlags: GREEN_FLAGS, redFlags: RED_FLAGS }
}));

ipcMain.handle('aegis:get-api-status', () => getApiStatus());

ipcMain.handle('aegis:save-api-config', (_, cfg) => {
  if (typeof cfg.tavilyApiKey === 'string' && cfg.tavilyApiKey.trim() !== '••••••••') {
    apiConfig.tavilyApiKey = cfg.tavilyApiKey.trim();
  }
  if (typeof cfg.nebiusApiKey === 'string' && cfg.nebiusApiKey.trim() !== '••••••••') {
    apiConfig.nebiusApiKey = cfg.nebiusApiKey.trim();
  }
  if (typeof cfg.nebiusBaseUrl === 'string' && cfg.nebiusBaseUrl.trim()) {
    apiConfig.nebiusBaseUrl = cfg.nebiusBaseUrl.trim();
  }
  if (typeof cfg.nebiusModel === 'string' && cfg.nebiusModel.trim()) {
    apiConfig.nebiusModel = cfg.nebiusModel.trim();
  }
  nebius.updateConfig({
    apiKey: apiConfig.nebiusApiKey,
    baseUrl: apiConfig.nebiusBaseUrl,
    model: apiConfig.nebiusModel
  });
  persistEnvFile();
  emitState();
  return getApiStatus();
});

ipcMain.handle('aegis:list-nebius-models', async () => {
  return await nebius.listModels();
});

ipcMain.handle('aegis:navigate', async (_, rawInput) => {
  if (!activeTabId) createTab('home');
  await navigateTab(activeTabId, rawInput);
  return { ok: true };
});

ipcMain.handle('aegis:nav-back', () => {
  const tab = tabs.get(activeTabId);
  if (tab && !tab.isInternal && tab.view?.webContents.canGoBack()) {
    tab.view.webContents.goBack();
  } else if (tab && tab.isInternal && tab.internalPage !== 'home') {
    navigateTab(tab.id, 'aegis://home');
  }
});

ipcMain.handle('aegis:nav-forward', () => {
  const tab = tabs.get(activeTabId);
  if (tab && !tab.isInternal && tab.view?.webContents.canGoForward()) {
    tab.view.webContents.goForward();
  }
});

ipcMain.handle('aegis:nav-reload', () => {
  const tab = tabs.get(activeTabId);
  if (tab && !tab.isInternal && tab.view) {
    tab.view.webContents.reload();
  }
});

ipcMain.handle('aegis:open-internal', (_, { page, payload }) => {
  const tab = tabs.get(activeTabId) || createTab(page);
  tab.isInternal = true;
  tab.internalPage = page;
  tab.internalPayload = payload || null;
  tab.url = `aegis://${page}`;
  tab.domain = 'aegis.local';
  const titles = {
    home: 'Workspace Home',
    lab: 'Safe Testing Lab',
    admin: 'Security Dashboard',
    rules: 'Company Rule Book'
  };
  tab.title = titles[page] || 'AegisBrowse';
  refreshTabPrivacyBadge(tab);
  layoutViews();
  emitState();
});

ipcMain.handle('aegis:set-sidebar', (_, isOpen) => {
  sidebarOpen = Boolean(isOpen);
  layoutViews();
  emitState();
});

ipcMain.handle('aegis:set-modal-open', (_, isOpen) => {
  modalOpen = Boolean(isOpen);
  layoutViews();
});

ipcMain.handle('aegis:open-external', (_, url) => {
  if (url && /^https?:\/\//i.test(url)) shell.openExternal(url);
});

ipcMain.handle('aegis:tab-new', (_, target) => {
  const tab = createTab('home');
  if (target && target !== 'aegis://home') {
    navigateTab(tab.id, target);
  }
  return tab.id;
});

ipcMain.handle('aegis:tab-switch', (_, tabId) => {
  if (tabs.has(tabId)) {
    activeTabId = tabId;
    layoutViews();
    emitState();
  }
});

ipcMain.handle('aegis:tab-close', (_, tabId) => {
  const tab = tabs.get(tabId);
  if (!tab) return;
  if (tab.view) {
    try {
      mainWindow.contentView.removeChildView(tab.view);
      tab.view.webContents.close();
    } catch {
      // Ignore close cleanup issues
    }
  }
  tabs.delete(tabId);
  if (tabs.size === 0) {
    createTab('home');
  } else if (activeTabId === tabId) {
    activeTabId = Array.from(tabs.keys())[tabs.size - 1];
    layoutViews();
    emitState();
  } else {
    emitState();
  }
});

ipcMain.handle('aegis:check-domain', async (_, { domain, forceRefresh }) => {
  const cleanDomain = store.normalizeDomain(domain);
  const tab = tabs.get(activeTabId) || createTab('home');
  const url = `https://${cleanDomain}`;
  return await runGatekeeperFlow(tab, url, cleanDomain, Boolean(forceRefresh));
});

ipcMain.handle('aegis:proceed-anyway', (_, domain) => {
  const cleanDomain = store.normalizeDomain(domain);
  const tab = tabs.get(activeTabId);
  if (!tab) return;
  if (!tab.tempAllowed) tab.tempAllowed = new Set();
  tab.tempAllowed.add(cleanDomain);
  store.recordEvent({
    severity: 'MEDIUM',
    action: 'USER_OVERRIDE_BLOCKED_TOOL',
    domain: cleanDomain,
    categories: ['Policy Override'],
    maskedSnippet: `Employee clicked temporary override on ${cleanDomain} (demo/exception flow).`,
    reason: `Employee bypassed block page warning to visit ${cleanDomain}. Local DLP and upload blocking remain active.`,
    recommendation: 'Verify business justification with Security Team.',
    blocked: false,
    mode: 'POLICY'
  });
  emitDashboard();
  loadExternalUrl(tab, `https://${cleanDomain}`, store.findTool(cleanDomain));
});

// Used by content-preload.js on external pages
ipcMain.handle('aegis:page-governance-status', (_, host) => {
  const tool = store.findTool(host);
  const governed = Boolean(tool && (tool.isAiTool || tool.status === 'RESTRICTED' || tool.status === 'BLOCKED'));
  return {
    governed,
    allowUploads: tool ? Boolean(tool.allowUploads) : true,
    status: tool ? tool.status : 'NORMAL_SITE'
  };
});

// Company AI Sidebar (RAG + Local DLP + Nebius)
ipcMain.handle('aegis:sidebar-ask', async (_, { question, history }) => {
  const rulebook = store.getRulebook();
  // Locally mask accidental secrets BEFORE sending even to our internal Company AI Sidebar!
  const dlp = scanAndMask(question, rulebook);
  const queryToSend = rulebook.settings.enableLocalDlpMasking ? dlp.maskedText : question;
  const chunks = rag.retrieve(question, 4);
  const result = await nebius.answerCompanyQuestion(queryToSend, chunks, rulebook, history);

  return {
    ...result,
    localDlp: {
      redacted: dlp.totalMatches > 0,
      categories: dlp.categories,
      count: dlp.totalMatches
    }
  };
});

// Smart Risk Tiering (used by both external content-preload and Safe Testing Lab)
ipcMain.handle('aegis:inspect-action', async (_, payload) => {
  const rulebook = store.getRulebook();
  const domain = store.normalizeDomain(payload.domain || 'poe.com');
  const tool = store.findTool(domain);
  const toolStatus = tool ? tool.status : 'UNLISTED';
  const actionType = payload.actionType || 'PASTE';

  let dlp = { hasSensitiveData: false, hasInternalSignals: false, categories: [], maskedSnippet: '', totalMatches: 0 };
  let fileFlag = null;

  if (actionType === 'FILE_UPLOAD') {
    fileFlag = scanFileUpload(payload.fileName, rulebook);
    dlp.categories = fileFlag.categories;
    dlp.maskedSnippet = `[File Upload Attempt] ${fileFlag.fileName} (${fileFlag.categories.join(', ') || 'standard file'})`;
    dlp.hasSensitiveData = Boolean(
      rulebook.settings.blockUploadsToUnapprovedAI && fileFlag.flagged && toolStatus !== 'APPROVED'
    );
  } else {
    dlp = scanAndMask(payload.text || '', rulebook);
  }

  const classification = await nebius.classifyRisk({
    domain,
    toolStatus,
    actionType,
    maskedSnippet: dlp.maskedSnippet,
    categories: dlp.categories,
    hasSensitiveData: dlp.hasSensitiveData,
    hasInternalSignals: dlp.hasInternalSignals,
    fileFlag
  });

  const shouldBlock = Boolean(
    rulebook.settings.blockHighRiskActions && (classification.blocked || dlp.hasSensitiveData)
  );

  const recorded = store.recordEvent({
    severity: classification.severity,
    action: actionType === 'FILE_UPLOAD'
      ? (shouldBlock ? 'UPLOAD_BLOCKED' : 'UPLOAD_CHECK')
      : (shouldBlock ? 'PASTE_BLOCKED' : 'PASTE_CHECK'),
    domain,
    categories: dlp.categories,
    maskedSnippet: dlp.maskedSnippet,
    reason: classification.reason,
    recommendation: classification.recommendation,
    blocked: shouldBlock,
    secretsCount: dlp.totalMatches,
    mode: classification.mode
  });

  emitDashboard();

  if (classification.severity === 'HIGH') {
    sendToast(
      `HIGH RISK · ${shouldBlock ? 'Blocked & Masked' : 'Flagged'}`,
      `${domain}: ${classification.reason}`,
      'HIGH'
    );
  } else if (classification.severity === 'MEDIUM') {
    sendToast(
      'MEDIUM RISK · Security Alert Sent',
      `${domain}: ${classification.reason}`,
      'MEDIUM'
    );
  }

  return {
    domain,
    toolStatus,
    actionType,
    severity: classification.severity,
    blocked: shouldBlock,
    suppressed: recorded.suppressed,
    categories: dlp.categories,
    maskedSnippet: dlp.maskedSnippet,
    secretsRedacted: dlp.totalMatches,
    reason: classification.reason,
    recommendation: classification.recommendation,
    mode: classification.mode,
    eventId: recorded.item.id
  };
});

// Dashboard & Rule Book CRUD
ipcMain.handle('aegis:get-dashboard', () => store.getDashboardData());
ipcMain.handle('aegis:update-alert-status', (_, { id, status }) => {
  store.updateAlertStatus(id, status);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:upsert-tool', (_, tool) => {
  store.upsertTool(tool);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:remove-tool', (_, domain) => {
  store.removeTool(domain);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:update-settings', (_, partial) => {
  store.updateSettings(partial);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:add-rule', (_, rule) => {
  store.addCustomRule(rule);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:toggle-rule', (_, { id, enabled }) => {
  store.toggleCustomRule(id, enabled);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:delete-rule', (_, id) => {
  store.deleteCustomRule(id);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:add-keyword', (_, keyword) => {
  store.addSensitiveKeyword(keyword);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:remove-keyword', (_, keyword) => {
  store.removeSensitiveKeyword(keyword);
  const data = store.getDashboardData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:reset-demo', () => {
  const data = store.resetDemoData();
  emitDashboard();
  return data;
});
ipcMain.handle('aegis:export-audit', async () => {
  const data = store.getDashboardData();
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Offi Governance Audit Report',
    defaultPath: 'offi-audit-report.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { saved: false };
  fs.writeFileSync(filePath, JSON.stringify({
    exportedAt: new Date().toISOString(),
    note: 'Synthetic demo audit report — all sensitive values masked locally.',
    ...data
  }, null, 2), 'utf8');
  return { saved: true, filePath };
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
