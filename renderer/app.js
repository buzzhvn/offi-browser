/* AegisBrowse — Pure Chrome Red Edition (UI Logic) */

const state = {
  tabs: [],
  activeTabId: null,
  sidebarOpen: false,
  menuOpen: false,
  apiStatus: { tavilyConfigured: false, nebiusConfigured: false, nebiusBaseUrl: '', nebiusModel: '' },
  dashboard: null,
  ragDocs: [],
  policySpec: { greenFlags: [], redFlags: [], accountTiers: [] },
  adminSubtab: 'alerts',
  chatHistory: [],
  lastLabResult: null
};

const ICON_SEARCH = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
const ICON_LOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const ICON_SHIELD_X = '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z"/><path d="M9.5 9.5l5 5"/><path d="M14.5 9.5l-5 5"/></svg>';

const NTP_SHORTCUTS = [
  { label: 'YouTube', url: 'https://www.youtube.com', glyph: '▶', bg: 'rgba(229, 9, 20, 0.35)' },
  { label: 'Wikipedia', url: 'https://www.wikipedia.org', glyph: 'W', bg: 'rgba(255, 255, 255, 0.16)' },
  { label: 'Claude', url: 'https://claude.ai', glyph: 'C', bg: 'rgba(217, 119, 6, 0.28)' },
  { label: 'ChatGPT', url: 'https://chatgpt.com', glyph: 'G', bg: 'rgba(16, 185, 129, 0.28)' },
  { label: 'Poe', url: 'https://poe.com', glyph: 'P', bg: 'rgba(99, 102, 241, 0.30)' },
  { label: 'Perplexity', url: 'https://www.perplexity.ai', glyph: '✳', bg: 'rgba(34, 211, 238, 0.24)' },
  { label: 'DeepSeek', url: 'https://chat.deepseek.com', glyph: 'D', bg: 'rgba(59, 130, 246, 0.28)' },
  { label: 'Pastebin', url: 'https://pastebin.com', glyph: '▤', bg: 'rgba(255, 95, 109, 0.26)' }
];

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function getActiveTab() {
  return state.tabs.find((t) => t.id === state.activeTabId) || state.tabs[0] || null;
}

function showToast(title, message, severity = 'INFO') {
  const stack = document.getElementById('toast-stack');
  const el = document.createElement('div');
  el.className = `toast ${severity}`;
  el.innerHTML = `<strong>${esc(title)}</strong><p>${esc(message)}</p>`;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

function setMenuOpen(isOpen) {
  state.menuOpen = Boolean(isOpen);
  document.getElementById('chrome-menu').classList.toggle('hidden', !state.menuOpen);
  document.getElementById('btn-chrome-menu').classList.toggle('active', state.menuOpen);
  window.aegis.setModalOpen(state.menuOpen || !document.getElementById('settings-modal').classList.contains('hidden'));
}

/* ---------- CHROME TOP BAR ---------- */
function renderChrome() {
  const tabsList = document.getElementById('tabs-list');
  tabsList.innerHTML = state.tabs.map((t) => {
    const label = t.isInternal && t.internalPage === 'home' ? 'New Tab' : t.title;
    const glyph = t.isInternal && t.internalPage === 'home'
      ? 'O'
      : (t.domain ? t.domain.replace(/^www\./, '')[0]?.toUpperCase() || '•' : '•');
    const favCls = t.toolStatus === 'BLOCKED' || t.toolStatus === 'RESTRICTED' || t.toolStatus === 'APPROVED'
      ? t.toolStatus
      : '';
    return `
      <div class="tab-item ${t.id === state.activeTabId ? 'active' : ''}" data-tab-id="${esc(t.id)}">
        <span class="tab-favicon ${favCls}">${esc(glyph)}</span>
        <span class="tab-title">${esc(label)}</span>
        <button class="tab-close" data-close-tab="${esc(t.id)}" title="Close tab">×</button>
      </div>
    `;
  }).join('');

  tabsList.querySelectorAll('.tab-item').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.dataset.closeTab) return;
      window.aegis.switchTab(el.dataset.tabId);
    });
  });
  tabsList.querySelectorAll('[data-close-tab]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.aegis.closeTab(btn.dataset.closeTab);
    });
  });

  // Update menu indicators (zero clutter on main bar!)
  const openAlerts = state.dashboard?.summary?.openAlertCount ?? 0;
  document.getElementById('menu-alert-dot').classList.toggle('visible', openAlerts > 0);
  const countPill = document.getElementById('menu-alert-count');
  countPill.textContent = openAlerts;
  countPill.style.display = openAlerts > 0 ? 'inline-flex' : 'none';

  const liveCount = (state.apiStatus.tavilyConfigured ? 1 : 0) + (state.apiStatus.nebiusConfigured ? 1 : 0);
  const apiPill = document.getElementById('menu-api-pill');
  apiPill.textContent = liveCount === 2 ? 'Live' : liveCount === 1 ? '1/2 Live' : 'Demo';
  apiPill.className = `menu-pill ${liveCount === 2 ? 'green' : 'amber'}`;

  // Side panel state
  document.getElementById('ai-sidebar').classList.toggle('collapsed', !state.sidebarOpen);
  document.getElementById('btn-toggle-sidebar').classList.toggle('active', state.sidebarOpen);
  const sideChip = document.getElementById('sidebar-mode-chip');
  sideChip.textContent = state.apiStatus.nebiusConfigured ? 'LIVE' : 'DEMO';
  sideChip.className = `mode-chip ${state.apiStatus.nebiusConfigured ? 'live' : 'demo'}`;

  // Omnibox (clean Chrome style!)
  const tab = getActiveTab();
  const omnibox = document.getElementById('omnibox');
  const iconEl = document.getElementById('omnibox-icon');
  if (tab) {
    const isHome = tab.isInternal && tab.internalPage === 'home';
    if (document.activeElement !== omnibox) {
      omnibox.value = isHome ? '' : (tab.url || '');
    }
    if (isHome) {
      iconEl.innerHTML = ICON_SEARCH;
      iconEl.title = 'Search or type a URL';
    } else if (tab.toolStatus === 'BLOCKED') {
      iconEl.innerHTML = ICON_SHIELD_X;
      iconEl.title = 'Blocked by company policy';
    } else {
      iconEl.innerHTML = ICON_LOCK;
      iconEl.title = tab.privacyState === 'PRIVACY_IDLE'
        ? 'Connection secure · Privacy mode'
        : 'Protected by company workspace policy';
    }
    document.getElementById('btn-back').disabled = isHome;
    document.getElementById('btn-forward').disabled = !tab.canGoForward;
  }
}

/* ---------- MAIN STAGE ---------- */
function renderStage() {
  const stage = document.getElementById('content-stage');
  const tab = getActiveTab();
  if (!tab) return;

  stage.classList.remove('ntp-mode', 'page-mode', 'hidden-for-web');

  if (!tab.isInternal) {
    stage.classList.add('hidden-for-web');
    stage.innerHTML = `<div class="muted">Loading ${esc(tab.domain)}…</div>`;
    return;
  }

  if (tab.internalPage === 'home') {
    stage.classList.add('ntp-mode');
    stage.innerHTML = renderNewTabHtml();
    bindNewTabEvents();
    return;
  }

  stage.classList.add('page-mode');
  switch (tab.internalPage) {
    case 'search':
      stage.innerHTML = renderSearchHtml(tab);
      bindSearchEvents();
      break;
    case 'gatekeeper':
    case 'blocked':
      stage.innerHTML = renderGatekeeperHtml(tab);
      bindGatekeeperEvents(tab);
      break;
    case 'lab':
      stage.innerHTML = renderLabHtml();
      bindLabEvents();
      break;
    case 'admin':
      stage.innerHTML = renderAdminHtml();
      bindAdminEvents();
      break;
    case 'rules':
      stage.innerHTML = renderRulesHtml();
      bindRulesEvents();
      break;
    default:
      stage.classList.remove('page-mode');
      stage.classList.add('ntp-mode');
      stage.innerHTML = renderNewTabHtml();
      bindNewTabEvents();
  }
}

/* --- PURE CHROME NEW TAB PAGE (RED EDITION) --- */
function renderNewTabHtml() {
  return `
    <div class="ntp-wrap">
      <div class="ntp-logo">Offi</div>
      <form class="ntp-search-bar" id="ntp-search-form">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="ntp-search-input" type="text" placeholder="Search web or type a URL" autocomplete="off" spellcheck="false" />
      </form>
      <div class="ntp-shortcuts">
        ${NTP_SHORTCUTS.map((s) => `
          <button class="shortcut-tile" data-ntp-url="${esc(s.url)}" title="${esc(s.label)}">
            <span class="shortcut-circle" style="background:${s.bg};">${esc(s.glyph)}</span>
            <span class="shortcut-label">${esc(s.label)}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

function bindNewTabEvents() {
  document.getElementById('ntp-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = document.getElementById('ntp-search-input').value.trim();
    if (val) window.aegis.navigate(val);
  });
  document.querySelectorAll('[data-ntp-url]').forEach((btn) => {
    btn.addEventListener('click', () => window.aegis.navigate(btn.dataset.ntpUrl));
  });
}

/* --- CLEAN IN-BROWSER SEARCH RESULTS PAGE --- */
function renderSearchHtml(tab) {
  const payload = tab.internalPayload || { query: '', loading: false, results: [] };
  const results = payload.results || [];
  return `
    <div class="search-page">
      <form class="search-page-bar" id="search-page-form">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="search-page-input" type="text" value="${esc(payload.query || '')}" placeholder="Search web or type a URL" autocomplete="off" />
      </form>

      ${payload.loading ? `
        <div class="progress-bar" style="max-width:660px;"><div class="progress-fill" style="width:65%;"></div></div>
        <div class="muted">Searching…</div>
      ` : results.length === 0 ? `
        <p class="muted">No results found for "${esc(payload.query)}"${payload.error ? ` (${esc(payload.error)})` : ''}.</p>
      ` : `
        <div class="search-count">${results.length} results for "${esc(payload.query)}"</div>
        <div class="search-results">
          ${results.map((r) => {
            let host = '';
            try { host = new URL(r.url).hostname.replace(/^www\./, ''); } catch { host = r.url; }
            return `
              <article class="search-item">
                <div class="search-site">
                  <span class="search-fav">${esc((host[0] || '•').toUpperCase())}</span>
                  <div>
                    <div class="search-host">${esc(host)}</div>
                    <div class="search-url">${esc(r.url)}</div>
                  </div>
                </div>
                <a class="search-title" data-search-url="${esc(r.url)}">${esc(r.title)}</a>
                <p class="search-snippet">${esc(r.content || '')}</p>
              </article>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

function bindSearchEvents() {
  document.getElementById('search-page-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = document.getElementById('search-page-input').value.trim();
    if (val) window.aegis.navigate(val);
  });
  document.querySelectorAll('[data-search-url]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      window.aegis.navigate(a.dataset.searchUrl);
    });
  });
}

/* --- MINIMAL CHROME-STYLE CHECKING & BLOCKED PAGES --- */
function renderGatekeeperHtml(tab) {
  const payload = tab.internalPayload || {};

  if (payload.type === 'LOAD_ERROR') {
    return `
      <div class="chrome-status-page">
        <div class="chrome-status-icon BLOCKED">!</div>
        <h1>This site can't be reached</h1>
        <p>${esc(payload.domain || payload.url)} failed to load: ${esc(payload.error)}</p>
        <div class="row-actions">
          <button class="btn primary" id="gk-back-home">Back to New Tab</button>
        </div>
      </div>
    `;
  }

  if (payload.type === 'CHECKING') {
    const pct = Math.min(92, (payload.step || 1) * 25);
    return `
      <div class="not-allowed-screen">
        <div class="progress-bar" style="width:220px;"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="small">Checking…</div>
      </div>
    `;
  }

  const tool = payload.tool || { domain: tab.domain, name: tab.domain, status: 'BLOCKED' };
  const isApproved = tool.status === 'APPROVED';

  if (isApproved) {
    return `
      <div class="not-allowed-screen">
        <div class="not-allowed-icon ok">✓</div>
        <h1>${esc(tool.domain)}</h1>
      </div>
    `;
  }

  return `
    <div class="not-allowed-screen">
      <h1>Not allowed</h1>
    </div>
  `;
}

function bindGatekeeperEvents(tab) {
  const payload = tab.internalPayload || {};
  const tool = payload.tool || { domain: tab.domain };
  document.getElementById('gk-back-home')?.addEventListener('click', () => window.aegis.navigate('aegis://home'));
  document.getElementById('gk-ask-ai')?.addEventListener('click', () => {
    window.aegis.setSidebarOpen(true);
    document.getElementById('chat-input')?.focus();
  });
  document.getElementById('gk-open-site')?.addEventListener('click', () => {
    const target = payload.targetUrl || `https://${tool.domain}`;
    if (window.__AEGIS_WEB_PREVIEW__) {
      window.aegis.openExternalUrl(target);
      showToast('Opened in New Tab', 'Run Offi.exe for full built-in Chromium browsing.', 'INFO');
    } else {
      window.aegis.navigate(target);
    }
  });
  document.getElementById('gk-override')?.addEventListener('click', () => window.aegis.proceedAnyway(tool.domain));
  document.querySelectorAll('[data-ext-url]').forEach((a) => {
    a.addEventListener('click', () => window.aegis.openExternalUrl(a.dataset.extUrl));
  });
}

/* --- SAFE TESTING LAB (accessible via ⋮ menu) --- */
function renderLabHtml() {
  const res = state.lastLabResult;
  return `
    <div class="page-wrap">
      <div class="section-head">
        <div>
          <h2>Safe DLP Testing Lab</h2>
          <p>Synthetic sandbox for testing local secret masking and Nebius AI risk tiering.</p>
        </div>
        <button class="btn sm" id="lab-home">← New Tab</button>
      </div>

      <div class="card-grid" style="margin-bottom:14px;">
        <div class="card clickable" data-lab-preset="low">
          <h3>Harmless Prompt <span class="badge LOW">LOW</span></h3>
          <p>Generic JS regex prompt — suppressed silently (zero noise).</p>
        </div>
        <div class="card clickable" data-lab-preset="medium">
          <h3>Internal Draft <span class="badge MEDIUM">MEDIUM</span></h3>
          <p>References <code>PAY-RECON-L2</code> on restricted tool — logs alert.</p>
        </div>
        <div class="card clickable" data-lab-preset="high">
          <h3>Fake Secret Leak <span class="badge HIGH">HIGH</span></h3>
          <p>Synthetic API key + email + phone + <code>Project Helios</code> — masked & blocked.</p>
        </div>
        <div class="card clickable" data-lab-preset="upload">
          <h3>CSV Upload <span class="badge HIGH">UPLOAD</span></h3>
          <p>Simulates uploading <code>customers_q4_export.csv</code> to unapproved AI.</p>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <div class="form-grid">
          <div class="field">
            <label>Target AI Tool</label>
            <select id="lab-domain">
              <option value="poe.com">poe.com (Blocked)</option>
              <option value="chatgpt.com">chatgpt.com (Restricted)</option>
              <option value="claude.ai">claude.ai (Approved)</option>
              <option value="perplexity.ai">perplexity.ai (Restricted)</option>
            </select>
          </div>
          <div class="field">
            <label>Test Local File Metadata (never uploaded)</label>
            <input type="file" id="lab-file" />
          </div>
        </div>
        <div class="field">
          <label>Simulated Paste Text (synthetic data only)</label>
          <textarea id="lab-text" rows="3" placeholder="Paste fake test data…"></textarea>
        </div>
        <div class="row-actions" style="margin-top:10px;">
          <button class="btn primary" id="lab-run-paste">Run Paste Check</button>
          <button class="btn" id="lab-run-upload">Simulate CSV Upload</button>
        </div>
      </div>

      ${res ? `
        <div class="alert-card ${esc(res.severity)}">
          <div class="alert-top">
            <div class="alert-meta">
              <span class="badge ${esc(res.severity)}">${esc(res.severity)}</span>
              <span class="badge ${res.blocked ? 'BLOCKED' : 'APPROVED'}">${res.blocked ? 'BLOCKED' : 'ALLOWED'}</span>
              <span class="badge INFO">${res.suppressed ? 'SUPPRESSED (NO NOISE)' : 'ALERT SENT'}</span>
              <span class="small">${esc(res.eventId)}</span>
            </div>
            <button class="btn sm" id="lab-open-admin">View Alerts →</button>
          </div>
          <p style="font-size:12.6px;margin-bottom:4px;">${esc(res.reason)}</p>
          <div class="mono-box">${esc(res.maskedSnippet || '(none)')}</div>
          <div class="small">Redacted locally: ${res.secretsRedacted || 0} · Categories: ${esc((res.categories || []).join(', ') || 'None')}</div>
        </div>
      ` : ''}
    </div>
  `;
}

const LAB_PRESETS = {
  low: { domain: 'chatgpt.com', actionType: 'PASTE', text: 'Write a concise JavaScript regex to validate YYYY-MM-DD dates.' },
  medium: { domain: 'chatgpt.com', actionType: 'PASTE', text: 'Rewrite our delayed UPI escalation draft referencing PAY-RECON-L2 SLA v2.' },
  high: { domain: 'poe.com', actionType: 'PASTE', text: 'Debug webhook key np_live_9876543210DEMOKEYABCDEF email ananya.verma@synthetic-mail.test phone +91-98765-43210 for Project Helios.' },
  upload: { domain: 'poe.com', actionType: 'FILE_UPLOAD', fileName: 'customers_q4_export.csv' }
};

function bindLabEvents() {
  const run = async (payload) => {
    state.lastLabResult = await window.aegis.inspectAction(payload);
    renderStage();
  };
  document.getElementById('lab-home')?.addEventListener('click', () => window.aegis.navigate('aegis://home'));
  document.querySelectorAll('[data-lab-preset]').forEach((card) => {
    card.addEventListener('click', () => {
      const p = LAB_PRESETS[card.dataset.labPreset];
      if (p.text) document.getElementById('lab-text').value = p.text;
      run(p);
    });
  });
  document.getElementById('lab-run-paste')?.addEventListener('click', () => {
    const text = document.getElementById('lab-text').value.trim();
    if (!text) return;
    run({ domain: document.getElementById('lab-domain').value, actionType: 'PASTE', text });
  });
  document.getElementById('lab-run-upload')?.addEventListener('click', () => {
    run({ domain: document.getElementById('lab-domain').value, actionType: 'FILE_UPLOAD', fileName: 'customers_q4_export.csv' });
  });
  document.getElementById('lab-file')?.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    run({ domain: document.getElementById('lab-domain').value, actionType: 'FILE_UPLOAD', fileName: f.name });
    e.target.value = '';
  });
  document.getElementById('lab-open-admin')?.addEventListener('click', () => window.aegis.navigate('aegis://admin'));
}

/* --- SECURITY ALERTS DASHBOARD (accessible via ⋮ menu) --- */
function renderAdminHtml() {
  const d = state.dashboard;
  if (!d) return '';
  const s = d.summary;

  let bodyHtml = '';
  if (state.adminSubtab === 'alerts') {
    bodyHtml = d.alerts.map((a) => `
      <div class="alert-card ${esc(a.severity)}">
        <div class="alert-top">
          <div class="alert-meta">
            <span class="badge ${esc(a.severity)}">${esc(a.severity)}</span>
            <span class="badge ${esc(a.status)}">${esc(a.status)}</span>
            <strong>${esc(a.id)}</strong>
            <span>· ${esc(a.action)} on <code>${esc(a.domain)}</code></span>
            <span>· ${fmtTime(a.timestamp)}</span>
          </div>
          <div class="row-actions">
            ${a.status === 'OPEN' ? `<button class="btn sm" data-alert-act="ACKNOWLEDGED" data-alert-id="${esc(a.id)}">Acknowledge</button>` : ''}
            ${a.status !== 'RESOLVED' ? `<button class="btn sm success" data-alert-act="RESOLVED" data-alert-id="${esc(a.id)}">Resolve</button>` : ''}
          </div>
        </div>
        <p style="font-size:12.6px;margin-bottom:4px;">${esc(a.reason)}</p>
        <div class="mono-box">${esc(a.maskedSnippet || '(no snippet)')}</div>
      </div>
    `).join('') || '<div class="card"><p>No Medium/High alerts.</p></div>';
  } else if (state.adminSubtab === 'low') {
    bodyHtml = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Time</th><th>Domain</th><th>Why Ignored</th></tr></thead>
          <tbody>
            ${d.suppressedLowEvents.map((e) => `
              <tr><td><code>${esc(e.id)}</code></td><td>${fmtTime(e.timestamp)}</td><td>${esc(e.domain)}</td><td>${esc(e.reason)}</td></tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Tool</th><th>Status</th><th>Data Training</th><th>Actions</th></tr></thead>
          <tbody>
            ${d.rulebook.tools.map((t) => `
              <tr>
                <td><strong>${esc(t.name)}</strong><div class="small">${esc(t.domain)}</div></td>
                <td><span class="badge ${esc(t.status)}">${esc(t.status)}</span></td>
                <td class="small">${esc(t.trainsOnData || 'Unknown')}</td>
                <td>
                  <div class="row-actions">
                    <button class="btn sm success" data-tool-status="APPROVED" data-tool-domain="${esc(t.domain)}">Approve</button>
                    <button class="btn sm" data-tool-status="RESTRICTED" data-tool-domain="${esc(t.domain)}">Restrict</button>
                    <button class="btn sm danger" data-tool-status="BLOCKED" data-tool-domain="${esc(t.domain)}">Block</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  return `
    <div class="page-wrap">
      <div class="section-head">
        <div>
          <h2>Security Alerts & Registry</h2>
          <p>Backend governance logs — Low-risk checks are filtered out automatically.</p>
        </div>
        <div class="row-actions">
          <button class="btn sm" id="btn-export-audit">Export JSON</button>
          <button class="btn sm danger" id="btn-reset-demo">Reset Demo</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Medium / High Alerts</div><div class="kpi-val red">${d.alerts.length}</div></div>
        <div class="kpi-card"><div class="kpi-label">Noise Filtered</div><div class="kpi-val green">${s.noiseReductionPct}%</div><div class="kpi-sub">${s.lowSuppressedCount} Low ignored</div></div>
        <div class="kpi-card"><div class="kpi-label">Secrets Masked</div><div class="kpi-val amber">${s.secretsMaskedLocally}</div></div>
        <div class="kpi-card"><div class="kpi-label">Tools Tracked</div><div class="kpi-val">${s.toolsTracked}</div></div>
      </div>

      <div class="subtabs">
        <button class="subtab ${state.adminSubtab === 'alerts' ? 'active' : ''}" data-subtab="alerts">Alerts (${d.alerts.length})</button>
        <button class="subtab ${state.adminSubtab === 'low' ? 'active' : ''}" data-subtab="low">Low Noise (${d.suppressedLowEvents.length})</button>
        <button class="subtab ${state.adminSubtab === 'tools' ? 'active' : ''}" data-subtab="tools">Tool Registry (${d.rulebook.tools.length})</button>
      </div>
      ${bodyHtml}
    </div>
  `;
}

function bindAdminEvents() {
  document.querySelectorAll('[data-subtab]').forEach((b) => {
    b.addEventListener('click', () => { state.adminSubtab = b.dataset.subtab; renderStage(); });
  });
  document.querySelectorAll('[data-alert-act]').forEach((b) => {
    b.addEventListener('click', async () => {
      state.dashboard = await window.aegis.updateAlertStatus(b.dataset.alertId, b.dataset.alertAct);
      renderChrome(); renderStage();
    });
  });
  document.querySelectorAll('[data-tool-status]').forEach((b) => {
    b.addEventListener('click', async () => {
      const tool = state.dashboard.rulebook.tools.find((t) => t.domain === b.dataset.toolDomain);
      if (!tool) return;
      state.dashboard = await window.aegis.upsertTool({ ...tool, status: b.dataset.toolStatus, allowUploads: b.dataset.toolStatus === 'APPROVED' });
      renderChrome(); renderStage();
    });
  });
  document.getElementById('btn-export-audit')?.addEventListener('click', async () => {
    const out = await window.aegis.exportAuditJson();
    if (out.saved) showToast('Exported', out.filePath, 'SUCCESS');
  });
  document.getElementById('btn-reset-demo')?.addEventListener('click', async () => {
    state.dashboard = await window.aegis.resetDemoData();
    state.lastLabResult = null;
    renderChrome(); renderStage();
  });
}

/* --- RULE BOOK (accessible via ⋮ menu) --- */
function renderRulesHtml() {
  const rb = state.dashboard?.rulebook;
  if (!rb) return '';
  const st = rb.settings;
  const toggleItem = (key, title, desc) => `
    <div class="toggle-row">
      <div><strong>${title}</strong><span>${desc}</span></div>
      <input type="checkbox" data-setting="${key}" ${st[key] ? 'checked' : ''} style="width:17px;height:17px;cursor:pointer;" />
    </div>
  `;

  return `
    <div class="page-wrap">
      <div class="section-head">
        <div>
          <h2>Backend Rule Book</h2>
          <p>Enforced silently behind the Chrome-like interface.</p>
        </div>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <h3 style="margin-bottom:8px;">Active Rule Book (Strict Binary Policy)</h3>
        <div class="mono-box" style="color:#fecdd3;margin-bottom:12px;">
          IF (All 3 Green Flags == TRUE) AND (All 9 Red Flags == FALSE) → ALLOW<br/>
          ELSE → BLOCK IMMEDIATELY
        </div>
        <div class="info-grid" style="margin-bottom:10px;">
          <div class="info-tile"><div class="k">Green Flags (All TRUE)</div><div class="v" style="color:var(--green);">${(state.policySpec.greenFlags || []).length} rules</div></div>
          <div class="info-tile"><div class="k">Red Flags (All FALSE)</div><div class="v" style="color:var(--red);">${(state.policySpec.redFlags || []).length} rules</div></div>
        </div>
        <details class="policy-details" open style="margin:6px 0;">
          <summary>3 Green Flags — All 3 must be TRUE</summary>
          ${(state.policySpec.greenFlags || []).map((g, i) => `<div class="toggle-row"><div><strong>${i + 1}. ${esc(g.name)} <span class="badge APPROVED" style="margin-left:5px;">REQUIRED</span></strong><span>${esc(g.desc)}</span></div></div>`).join('')}
        </details>
        <details class="policy-details" style="margin:6px 0;">
          <summary>9 Instant Block Red Flags — Any 1 TRUE blocks immediately</summary>
          ${(state.policySpec.redFlags || []).map((r, i) => `<div class="toggle-row"><div><strong>${i + 1}. ${esc(r.name)} <span class="badge BLOCKED" style="margin-left:5px;">INSTANT BLOCK</span></strong><span>${esc(r.desc)}</span></div></div>`).join('')}
        </details>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <h3 style="margin-bottom:10px;">Policy Toggles</h3>
        ${toggleItem('autoCheckUnknownWithTavily', 'Tavily Live Gatekeeper', 'Auto-research unlisted domains in the background.')}
        ${toggleItem('enableLocalDlpMasking', 'Local DLP Masking', 'Redact secrets locally before any API call.')}
        ${toggleItem('blockUploadsToUnapprovedAI', 'Restrict Unapproved Uploads', 'Block sensitive file uploads outside approved tools.')}
        ${toggleItem('blockHighRiskActions', 'Block High-Risk Actions', 'Stop credential/PII leaks automatically.')}
        ${toggleItem('suppressLowRiskAlerts', 'Suppress Low-Risk Noise', 'Ignore harmless prompts automatically.')}
        ${toggleItem('privacyModeNonAISites', 'Privacy Mode on Normal Sites', 'Zero monitoring on non-AI browsing.')}
      </div>

      <div class="card" style="margin-bottom:14px;">
        <h3 style="margin-bottom:10px;">Add Domain</h3>
        <form id="add-domain-form" class="form-grid">
          <div class="field"><label>Domain</label><input id="new-domain" placeholder="example-ai.com" required /></div>
          <div class="field"><label>Status</label>
            <select id="new-domain-status"><option value="APPROVED">APPROVED</option><option value="RESTRICTED">RESTRICTED</option><option value="BLOCKED">BLOCKED</option></select>
          </div>
          <div class="field" style="display:flex;align-items:flex-end;"><button class="btn primary" type="submit" style="width:100%;">Save Domain</button></div>
        </form>
      </div>

      <div class="card" style="margin-bottom:14px;">
        <h3 style="margin-bottom:10px;">Custom Rules (${rb.customRules.length})</h3>
        <form id="add-rule-form" class="form-grid" style="margin-bottom:10px;">
          <div class="field"><label>Rule Name</label><input id="rule-name" required /></div>
          <div class="field"><label>Action</label>
            <select id="rule-action"><option value="BLOCK">BLOCK</option><option value="RESTRICT">RESTRICT</option><option value="WARN">WARN</option></select>
          </div>
          <div class="field"><label>Description</label><input id="rule-desc" required /></div>
          <div class="field" style="display:flex;align-items:flex-end;"><button class="btn primary" type="submit" style="width:100%;">Add Rule</button></div>
        </form>
        ${rb.customRules.map((r) => `
          <div class="toggle-row">
            <div><strong>${esc(r.name)} <span class="badge ${esc(r.action)}" style="margin-left:5px;">${esc(r.action)}</span></strong><span>${esc(r.description)}</span></div>
            <div class="row-actions">
              <input type="checkbox" data-rule-toggle="${esc(r.id)}" ${r.enabled ? 'checked' : ''} style="width:17px;height:17px;cursor:pointer;" />
              <button class="btn sm danger" data-rule-del="${esc(r.id)}">Delete</button>
            </div>
          </div>
        `).join('')}
      </div>

      <div class="card">
        <h3 style="margin-bottom:8px;">Sensitive Keywords</h3>
        <form id="add-kw-form" class="row-actions">
          <input id="new-kw" placeholder="Add codename or keyword…" style="flex:1;padding:8px 11px;border-radius:8px;border:1px solid var(--border-strong);background:rgba(0,0,0,0.32);" />
          <button class="btn primary" type="submit">Add</button>
        </form>
        <div class="chip-list">
          ${rb.sensitiveKeywords.map((kw) => `<span class="kw-chip">${esc(kw)} <button data-kw-del="${esc(kw)}">×</button></span>`).join('')}
        </div>
      </div>
    </div>
  `;
}

function bindRulesEvents() {
  document.querySelectorAll('[data-setting]').forEach((cb) => {
    cb.addEventListener('change', async () => {
      state.dashboard = await window.aegis.updateSettings({ [cb.dataset.setting]: cb.checked });
    });
  });
  document.getElementById('add-domain-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const domain = document.getElementById('new-domain').value.trim();
    const status = document.getElementById('new-domain-status').value;
    state.dashboard = await window.aegis.upsertTool({ domain, name: domain, isAiTool: true, status, allowUploads: status === 'APPROVED', summary: `Added as ${status}.`, source: 'admin-rule' });
    showToast('Saved', `${domain} → ${status}`, 'SUCCESS');
    renderStage();
  });
  document.getElementById('add-rule-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    state.dashboard = await window.aegis.addRule({
      name: document.getElementById('rule-name').value,
      action: document.getElementById('rule-action').value,
      description: document.getElementById('rule-desc').value
    });
    renderStage();
  });
  document.querySelectorAll('[data-rule-toggle]').forEach((cb) => {
    cb.addEventListener('change', async () => { state.dashboard = await window.aegis.toggleRule(cb.dataset.ruleToggle, cb.checked); });
  });
  document.querySelectorAll('[data-rule-del]').forEach((btn) => {
    btn.addEventListener('click', async () => { state.dashboard = await window.aegis.deleteRule(btn.dataset.ruleDel); renderStage(); });
  });
  document.getElementById('add-kw-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kw = document.getElementById('new-kw').value.trim();
    if (!kw) return;
    state.dashboard = await window.aegis.addKeyword(kw);
    renderStage();
  });
  document.querySelectorAll('[data-kw-del]').forEach((btn) => {
    btn.addEventListener('click', async () => { state.dashboard = await window.aegis.removeKeyword(btn.dataset.kwDel); renderStage(); });
  });
}

/* ---------- COMPANY AI SIDE PANEL ---------- */
function appendChatMessage(role, content, meta = {}) {
  const list = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.innerHTML = esc(content).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  if (meta.localDlp?.redacted) {
    const note = document.createElement('div');
    note.className = 'dlp-note';
    note.textContent = `Redacted ${meta.localDlp.count} secret(s) locally before sending.`;
    div.appendChild(note);
  }
  if (meta.citations?.length || meta.mode) {
    const m = document.createElement('div');
    m.className = 'msg-meta';
    if (meta.mode) m.innerHTML += `<span class="mode-chip ${meta.mode === 'LIVE' ? 'live' : 'demo'}">${meta.mode === 'LIVE' ? 'Live' : 'Demo'}</span>`;
    (meta.citations || []).slice(0, 3).forEach((c) => {
      m.innerHTML += `<span class="citation-pill">${esc(c.section || c.title)}</span>`;
    });
    div.appendChild(m);
  }
  list.appendChild(div);
  list.scrollTop = list.scrollHeight;
}

async function sendSidebarQuestion(rawQ) {
  const question = String(rawQ || '').trim();
  if (!question) return;
  const input = document.getElementById('chat-input');
  const sendBtn = document.getElementById('chat-send-btn');
  input.value = '';
  sendBtn.disabled = true;
  appendChatMessage('user', question);
  state.chatHistory.push({ role: 'user', content: question });

  const thinking = document.createElement('div');
  thinking.className = 'chat-msg assistant';
  thinking.textContent = 'Thinking…';
  document.getElementById('chat-messages').appendChild(thinking);

  try {
    const res = await window.aegis.askSidebar(question, state.chatHistory);
    thinking.remove();
    appendChatMessage('assistant', res.reply, { citations: res.citations, mode: res.mode, localDlp: res.localDlp });
    state.chatHistory.push({ role: 'assistant', content: res.reply });
  } catch (err) {
    thinking.textContent = `Error: ${err.message}`;
  } finally {
    sendBtn.disabled = false;
  }
}

/* ---------- SETTINGS MODAL ---------- */
function openSettingsModal() {
  setMenuOpen(false);
  document.getElementById('cfg-tavily').value = state.apiStatus.tavilyConfigured ? '••••••••' : '';
  document.getElementById('cfg-nebius').value = state.apiStatus.nebiusConfigured ? '••••••••' : '';
  document.getElementById('cfg-base-url').value = state.apiStatus.nebiusBaseUrl || 'https://api.tokenfactory.nebius.com/v1';
  document.getElementById('cfg-model').value = state.apiStatus.nebiusModel || 'meta-llama/Meta-Llama-3.1-70B-Instruct';
  document.getElementById('settings-feedback').textContent = '';
  document.getElementById('settings-modal').classList.remove('hidden');
  window.aegis.setModalOpen(true);
}

function closeSettingsModal() {
  document.getElementById('settings-modal').classList.add('hidden');
  window.aegis.setModalOpen(false);
}

/* ---------- WIRING ---------- */
function wireGlobalEvents() {
  document.getElementById('btn-new-tab').addEventListener('click', () => window.aegis.newTab('aegis://home'));
  document.getElementById('btn-back').addEventListener('click', () => window.aegis.goBack());
  document.getElementById('btn-forward').addEventListener('click', () => window.aegis.goForward());
  document.getElementById('btn-reload').addEventListener('click', () => window.aegis.reload());

  document.getElementById('nav-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = document.getElementById('omnibox').value.trim();
    if (val) window.aegis.navigate(val);
    document.getElementById('omnibox').blur();
  });

  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => window.aegis.setSidebarOpen(!state.sidebarOpen));
  document.getElementById('btn-close-sidebar').addEventListener('click', () => window.aegis.setSidebarOpen(false));

  // Chrome three-dot menu
  document.getElementById('btn-chrome-menu').addEventListener('click', (e) => {
    e.stopPropagation();
    setMenuOpen(!state.menuOpen);
  });
  document.addEventListener('click', (e) => {
    if (state.menuOpen && !document.getElementById('chrome-menu').contains(e.target)) {
      setMenuOpen(false);
    }
  });
  document.getElementById('menu-new-tab').addEventListener('click', () => { setMenuOpen(false); window.aegis.newTab('aegis://home'); });
  document.getElementById('menu-ai-sidebar').addEventListener('click', () => { setMenuOpen(false); window.aegis.setSidebarOpen(true); });
  document.getElementById('menu-alerts').addEventListener('click', () => { setMenuOpen(false); window.aegis.navigate('aegis://admin'); });
  document.getElementById('menu-lab').addEventListener('click', () => { setMenuOpen(false); window.aegis.navigate('aegis://lab'); });
  document.getElementById('menu-rules').addEventListener('click', () => { setMenuOpen(false); window.aegis.navigate('aegis://rules'); });
  document.getElementById('menu-settings').addEventListener('click', openSettingsModal);

  // Side panel chat
  document.getElementById('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    sendSidebarQuestion(document.getElementById('chat-input').value);
  });
  document.getElementById('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendSidebarQuestion(e.target.value); }
  });
  document.querySelectorAll('.quick-chip').forEach((btn) => {
    btn.addEventListener('click', () => sendSidebarQuestion(btn.dataset.q));
  });

  // Settings modal
  document.getElementById('btn-cancel-settings').addEventListener('click', closeSettingsModal);
  document.getElementById('btn-save-settings').addEventListener('click', async () => {
    state.apiStatus = await window.aegis.saveApiConfig({
      tavilyApiKey: document.getElementById('cfg-tavily').value,
      nebiusApiKey: document.getElementById('cfg-nebius').value,
      nebiusBaseUrl: document.getElementById('cfg-base-url').value,
      nebiusModel: document.getElementById('cfg-model').value
    });
    renderChrome();
    closeSettingsModal();
    showToast('Settings Saved', `Tavily: ${state.apiStatus.tavilyConfigured ? 'Live' : 'Demo'} · Nebius: ${state.apiStatus.nebiusConfigured ? 'Live' : 'Demo'}`, 'SUCCESS');
  });
  document.getElementById('btn-fetch-models').addEventListener('click', async () => {
    const fb = document.getElementById('settings-feedback');
    fb.textContent = 'Querying Nebius models…';
    await window.aegis.saveApiConfig({
      tavilyApiKey: document.getElementById('cfg-tavily').value,
      nebiusApiKey: document.getElementById('cfg-nebius').value,
      nebiusBaseUrl: document.getElementById('cfg-base-url').value,
      nebiusModel: document.getElementById('cfg-model').value
    });
    const models = await window.aegis.listNebiusModels();
    document.getElementById('nebius-models-list').innerHTML = models.map((m) => `<option value="${esc(m)}"></option>`).join('');
    fb.textContent = models.length > 0 ? `Loaded ${models.length} models.` : 'No models returned — verify key.';
  });

  // Push events
  window.aegis.onStateUpdate((data) => {
    state.tabs = data.tabs;
    state.activeTabId = data.activeTabId;
    state.sidebarOpen = data.sidebarOpen;
    state.apiStatus = data.apiStatus;
    if (state.dashboard?.summary) state.dashboard.summary.openAlertCount = data.openAlertCount;
    renderChrome();
    renderStage();
  });
  window.aegis.onDashboardUpdate((dashboard) => {
    state.dashboard = dashboard;
    renderChrome();
    const tab = getActiveTab();
    if (tab?.isInternal && tab.internalPage === 'admin') renderStage();
  });
  window.aegis.onGatekeeperProgress((prog) => {
    const tab = state.tabs.find((t) => t.id === prog.tabId);
    if (tab) {
      tab.internalPayload = { type: 'CHECKING', ...prog };
      if (tab.id === state.activeTabId) renderStage();
    }
  });
  window.aegis.onToast(({ title, message, severity }) => showToast(title, message, severity));
}

async function init() {
  wireGlobalEvents();
  const boot = await window.aegis.getBootstrap();
  state.tabs = boot.tabs;
  state.activeTabId = boot.activeTabId;
  state.sidebarOpen = boot.sidebarOpen;
  state.apiStatus = boot.apiStatus;
  state.dashboard = boot.dashboard;
  state.ragDocs = boot.ragDocs;
  state.policySpec = boot.policySpec || { greenFlags: [], redFlags: [], accountTiers: [] };
  renderChrome();
  renderStage();
}

init();
