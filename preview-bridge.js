/**
 * Browser-safe `window.aegis` bridge for the localhost web preview.
 * Mirrors Electron's preload/shell-preload.js against preview-server.js APIs.
 */
(function () {
  if (window.aegis) return; // Running inside Electron desktop app
  window.__AEGIS_WEB_PREVIEW__ = true;

  const listeners = {
    state: [],
    gatekeeper: [],
    toast: [],
    dashboard: []
  };

  const emit = (channel, payload) => {
    (listeners[channel] || []).forEach((fn) => {
      try { fn(payload); } catch (err) { console.error(err); }
    });
  };

  let previewTabs = [];
  let activeTabId = null;
  let sidebarOpen = false;
  let tabCounter = 1;
  let apiStatus = { tavilyConfigured: false, nebiusConfigured: false, nebiusBaseUrl: '', nebiusModel: '' };
  let openAlertCount = 0;

  async function api(path, body) {
    const res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`Preview API HTTP ${res.status}`);
    return await res.json();
  }

  function pushState() {
    emit('state', {
      tabs: previewTabs,
      activeTabId,
      sidebarOpen,
      apiStatus,
      openAlertCount
    });
  }

  function normalizeDomain(input) {
    try {
      const cleaned = String(input || '').trim().toLowerCase();
      const url = cleaned.includes('://') ? new URL(cleaned) : new URL(`https://${cleaned}`);
      return url.hostname.replace(/^www\./, '');
    } catch {
      return String(input || '').trim().toLowerCase().replace(/^www\./, '').split('/')[0];
    }
  }

  function makeTab(page = 'home') {
    const titles = {
      home: 'Workspace Home',
      lab: 'Safe Testing Lab',
      admin: 'Security Dashboard',
      rules: 'Company Rule Book'
    };
    const t = {
      id: `tab-${tabCounter++}`,
      title: titles[page] || 'New Tab',
      url: `aegis://${page}`,
      domain: 'aegis.local',
      isInternal: true,
      internalPage: page,
      internalPayload: null,
      privacyState: 'INTERNAL',
      toolStatus: 'WORKSPACE',
      canGoBack: false,
      canGoForward: false
    };
    previewTabs.push(t);
    activeTabId = t.id;
    return t;
  }

  function getTab(id = activeTabId) {
    return previewTabs.find((t) => t.id === id) || previewTabs[0];
  }

  async function navigateInternal(rawInput) {
    const tab = getTab();
    if (!tab) return;
    const input = String(rawInput || '').trim();

    if (!input || input.startsWith('aegis://')) {
      const page = !input ? 'home' : input.replace('aegis://', '').split('/')[0].toLowerCase();
      const valid = ['home', 'lab', 'admin', 'rules'].includes(page) ? page : 'home';
      const titles = { home: 'Workspace Home', lab: 'Safe Testing Lab', admin: 'Security Dashboard', rules: 'Company Rule Book' };
      Object.assign(tab, {
        title: titles[valid],
        url: `aegis://${valid}`,
        domain: 'aegis.local',
        isInternal: true,
        internalPage: valid,
        internalPayload: null,
        privacyState: 'INTERNAL',
        toolStatus: 'WORKSPACE'
      });
      pushState();
      return;
    }

    const looksLikeDomain = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(input)
      || /^https?:\/\//i.test(input);
    if (!looksLikeDomain) {
      // Real in-browser search results page powered by Tavily!
      Object.assign(tab, {
        isInternal: true,
        internalPage: 'search',
        url: `aegis://search?q=${encodeURIComponent(input)}`,
        domain: 'aegis.local',
        title: `${input} - Search`,
        privacyState: 'INTERNAL',
        toolStatus: 'WORKSPACE',
        internalPayload: { query: input, loading: true, results: [] }
      });
      pushState();
      try {
        const data = await api('/api/web-search', { query: input });
        Object.assign(tab, {
          internalPayload: { query: input, loading: false, live: data.live, results: data.results || [], error: data.error || null }
        });
      } catch (err) {
        Object.assign(tab, {
          internalPayload: { query: input, loading: false, live: false, results: [], error: err.message }
        });
      }
      pushState();
      return;
    }

    const url = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    const domain = normalizeDomain(url);
    await checkDomainFlow(tab, domain, url, false);
  }

  async function checkDomainFlow(tab, domain, targetUrl, forceRefresh) {
    Object.assign(tab, {
      isInternal: true,
      internalPage: 'gatekeeper',
      url: `aegis://checking/${domain}`,
      domain,
      title: `Checking ${domain}…`,
      internalPayload: { type: 'CHECKING', domain, targetUrl, step: 1 }
    });
    pushState();

    // Quick step progression feel while API runs
    const t2 = setTimeout(() => emit('gatekeeper', {
      tabId: tab.id,
      domain,
      step: 2,
      detail: `Tavily researching privacy policy & data-training terms for ${domain}…`
    }), 180);
    const t3 = setTimeout(() => emit('gatekeeper', {
      tabId: tab.id,
      domain,
      step: 3,
      detail: 'Nebius AI comparing findings against Novapay Rule Book…'
    }), 650);

    try {
      const res = await api('/api/check-domain', { domain, forceRefresh });
      clearTimeout(t2);
      clearTimeout(t3);

      if (res.dashboard) {
        openAlertCount = res.dashboard.summary.openAlertCount;
        emit('dashboard', res.dashboard);
      }

      if (res.isSafeNonAI) {
        Object.assign(tab, {
          isInternal: true,
          internalPage: 'home',
          url: 'aegis://home',
          domain: 'aegis.local',
          title: 'New Tab',
          privacyState: 'INTERNAL',
          toolStatus: 'WORKSPACE',
          internalPayload: null
        });
        window.open(targetUrl, '_blank', 'noopener');
      } else if (res.tool.status === 'APPROVED') {
        Object.assign(tab, {
          isInternal: true,
          internalPage: 'home',
          url: 'aegis://home',
          domain: 'aegis.local',
          title: 'New Tab',
          privacyState: 'INTERNAL',
          toolStatus: 'WORKSPACE',
          internalPayload: null
        });
        window.open(targetUrl, '_blank', 'noopener');
      } else {
        Object.assign(tab, {
          isInternal: true,
          internalPage: 'blocked',
          url: targetUrl,
          domain: res.tool.domain,
          title: 'Blocked',
          privacyState: 'BLOCKED',
          toolStatus: 'BLOCKED',
          internalPayload: {
            type: 'POLICY_VERDICT',
            targetUrl,
            tool: res.tool
          }
        });
      }
      pushState();
    } catch (err) {
      clearTimeout(t2);
      clearTimeout(t3);
      emit('toast', { title: 'Check Failed', message: err.message, severity: 'HIGH' });
    }
  }

  window.aegis = {
    getBootstrap: async () => {
      const data = await api('/api/bootstrap');
      apiStatus = data.apiStatus;
      openAlertCount = data.dashboard.summary.openAlertCount;
      if (previewTabs.length === 0) makeTab('home');
      return {
        tabs: previewTabs,
        activeTabId,
        sidebarOpen,
        apiStatus,
        dashboard: data.dashboard,
        ragDocs: data.ragDocs
      };
    },
    getApiStatus: () => api('/api/api-status'),
    saveApiConfig: async (cfg) => {
      apiStatus = await api('/api/save-api-config', cfg);
      pushState();
      return apiStatus;
    },
    listNebiusModels: () => api('/api/list-nebius-models'),
    navigate: (rawInput) => navigateInternal(rawInput),
    goBack: () => navigateInternal('aegis://home'),
    goForward: () => {},
    reload: () => pushState(),
    openInternal: ({ page, payload }) => {
      const tab = getTab();
      if (!tab) return;
      Object.assign(tab, {
        isInternal: true,
        internalPage: page,
        internalPayload: payload || null,
        url: `aegis://${page}`,
        domain: 'aegis.local'
      });
      pushState();
    },
    setSidebarOpen: (isOpen) => {
      sidebarOpen = Boolean(isOpen);
      pushState();
    },
    setModalOpen: () => {},
    openExternalUrl: (url) => {
      if (url && /^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener');
    },
    newTab: (target) => {
      const t = makeTab('home');
      if (target && target !== 'aegis://home') return navigateInternal(target);
      pushState();
      return t.id;
    },
    switchTab: (tabId) => {
      if (previewTabs.some((t) => t.id === tabId)) {
        activeTabId = tabId;
        pushState();
      }
    },
    closeTab: (tabId) => {
      previewTabs = previewTabs.filter((t) => t.id !== tabId);
      if (previewTabs.length === 0) makeTab('home');
      else if (!previewTabs.some((t) => t.id === activeTabId)) activeTabId = previewTabs[previewTabs.length - 1].id;
      pushState();
    },
    checkDomainNow: ({ domain, forceRefresh }) => {
      const tab = getTab();
      return checkDomainFlow(tab, normalizeDomain(domain), `https://${normalizeDomain(domain)}`, Boolean(forceRefresh));
    },
    proceedAnyway: async (domain) => {
      const res = await api('/api/proceed-anyway', { domain });
      if (res.dashboard) {
        openAlertCount = res.dashboard.summary.openAlertCount;
        emit('dashboard', res.dashboard);
      }
      emit('toast', {
        title: 'Demo Override Logged',
        message: `MEDIUM alert logged for ${domain}. Open in Electron desktop app to browse external site with live preload DLP.`,
        severity: 'MEDIUM'
      });
    },
    askSidebar: ({ question, history }) => api('/api/sidebar-ask', { question, history }),
    inspectAction: async (payload) => {
      const res = await api('/api/inspect-action', payload);
      if (res.dashboard) {
        openAlertCount = res.dashboard.summary.openAlertCount;
        emit('dashboard', res.dashboard);
      }
      if (res.result.severity === 'HIGH') {
        emit('toast', {
          title: `HIGH RISK · ${res.result.blocked ? 'Blocked & Masked' : 'Flagged'}`,
          message: `${res.result.domain}: ${res.result.reason}`,
          severity: 'HIGH'
        });
      } else if (res.result.severity === 'MEDIUM') {
        emit('toast', {
          title: 'MEDIUM RISK · Security Alert Sent',
          message: `${res.result.domain}: ${res.result.reason}`,
          severity: 'MEDIUM'
        });
      } else {
        emit('toast', {
          title: 'LOW RISK · Suppressed (No Noise)',
          message: `${res.result.domain}: Logged silently without alerting security.`,
          severity: 'LOW'
        });
      }
      return res.result;
    },
    getDashboard: () => api('/api/dashboard'),
    updateAlertStatus: async ({ id, status }) => {
      const d = await api('/api/update-alert-status', { id, status });
      openAlertCount = d.summary.openAlertCount;
      emit('dashboard', d);
      return d;
    },
    upsertTool: async (tool) => {
      const d = await api('/api/upsert-tool', tool);
      openAlertCount = d.summary.openAlertCount;
      emit('dashboard', d);
      return d;
    },
    removeTool: async (domain) => {
      const d = await api('/api/remove-tool', { domain });
      emit('dashboard', d);
      return d;
    },
    updateSettings: async (partial) => {
      const d = await api('/api/update-settings', partial);
      emit('dashboard', d);
      return d;
    },
    addRule: async (rule) => {
      const d = await api('/api/add-rule', rule);
      emit('dashboard', d);
      return d;
    },
    toggleRule: async ({ id, enabled }) => {
      const d = await api('/api/toggle-rule', { id, enabled });
      emit('dashboard', d);
      return d;
    },
    deleteRule: async (id) => {
      const d = await api('/api/delete-rule', { id });
      emit('dashboard', d);
      return d;
    },
    addKeyword: async (keyword) => {
      const d = await api('/api/add-keyword', { keyword });
      emit('dashboard', d);
      return d;
    },
    removeKeyword: async (keyword) => {
      const d = await api('/api/remove-keyword', { keyword });
      emit('dashboard', d);
      return d;
    },
    resetDemoData: async () => {
      const d = await api('/api/reset-demo', {});
      openAlertCount = d.summary.openAlertCount;
      emit('dashboard', d);
      return d;
    },
    exportAuditJson: async () => {
      const d = await api('/api/dashboard');
      const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), ...d }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'aegisbrowse-audit-report.json';
      a.click();
      URL.revokeObjectURL(url);
      return { saved: true, filePath: 'Downloads/aegisbrowse-audit-report.json' };
    },
    onStateUpdate: (cb) => { listeners.state.push(cb); return () => {}; },
    onGatekeeperProgress: (cb) => { listeners.gatekeeper.push(cb); return () => {}; },
    onToast: (cb) => { listeners.toast.push(cb); return () => {}; },
    onDashboardUpdate: (cb) => { listeners.dashboard.push(cb); return () => {}; }
  };
})();
