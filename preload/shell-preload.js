const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aegis', {
  // Initial state & config
  getBootstrap: () => ipcRenderer.invoke('aegis:get-bootstrap'),
  getApiStatus: () => ipcRenderer.invoke('aegis:get-api-status'),
  saveApiConfig: (cfg) => ipcRenderer.invoke('aegis:save-api-config', cfg),
  listNebiusModels: () => ipcRenderer.invoke('aegis:list-nebius-models'),

  // Navigation & layout
  navigate: (rawInput) => ipcRenderer.invoke('aegis:navigate', rawInput),
  goBack: () => ipcRenderer.invoke('aegis:nav-back'),
  goForward: () => ipcRenderer.invoke('aegis:nav-forward'),
  reload: () => ipcRenderer.invoke('aegis:nav-reload'),
  openInternal: (page, payload) => ipcRenderer.invoke('aegis:open-internal', { page, payload }),
  setSidebarOpen: (isOpen) => ipcRenderer.invoke('aegis:set-sidebar', Boolean(isOpen)),
  setModalOpen: (isOpen) => ipcRenderer.invoke('aegis:set-modal-open', Boolean(isOpen)),
  openExternalUrl: (url) => ipcRenderer.invoke('aegis:open-external', url),

  // Tabs
  newTab: (target) => ipcRenderer.invoke('aegis:tab-new', target),
  switchTab: (tabId) => ipcRenderer.invoke('aegis:tab-switch', tabId),
  closeTab: (tabId) => ipcRenderer.invoke('aegis:tab-close', tabId),

  // Tavily Gatekeeper
  checkDomainNow: (domain, forceRefresh) => ipcRenderer.invoke('aegis:check-domain', { domain, forceRefresh }),
  proceedAnyway: (domain) => ipcRenderer.invoke('aegis:proceed-anyway', domain),

  // Company AI Sidebar (RAG + Nebius)
  askSidebar: (question, history) => ipcRenderer.invoke('aegis:sidebar-ask', { question, history }),

  // Safe Testing Lab + DLP/Risk Classifier
  inspectAction: (payload) => ipcRenderer.invoke('aegis:inspect-action', payload),

  // Security Dashboard & Rule Book CRUD
  getDashboard: () => ipcRenderer.invoke('aegis:get-dashboard'),
  updateAlertStatus: (id, status) => ipcRenderer.invoke('aegis:update-alert-status', { id, status }),
  upsertTool: (tool) => ipcRenderer.invoke('aegis:upsert-tool', tool),
  removeTool: (domain) => ipcRenderer.invoke('aegis:remove-tool', domain),
  updateSettings: (partial) => ipcRenderer.invoke('aegis:update-settings', partial),
  addRule: (rule) => ipcRenderer.invoke('aegis:add-rule', rule),
  toggleRule: (id, enabled) => ipcRenderer.invoke('aegis:toggle-rule', { id, enabled }),
  deleteRule: (id) => ipcRenderer.invoke('aegis:delete-rule', id),
  addKeyword: (keyword) => ipcRenderer.invoke('aegis:add-keyword', keyword),
  removeKeyword: (keyword) => ipcRenderer.invoke('aegis:remove-keyword', keyword),
  resetDemoData: () => ipcRenderer.invoke('aegis:reset-demo'),
  exportAuditJson: () => ipcRenderer.invoke('aegis:export-audit'),

  // Events from main process
  onStateUpdate: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('aegis:state-update', handler);
    return () => ipcRenderer.removeListener('aegis:state-update', handler);
  },
  onGatekeeperProgress: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('aegis:gatekeeper-progress', handler);
    return () => ipcRenderer.removeListener('aegis:gatekeeper-progress', handler);
  },
  onToast: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('aegis:toast', handler);
    return () => ipcRenderer.removeListener('aegis:toast', handler);
  },
  onDashboardUpdate: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('aegis:dashboard-update', handler);
    return () => ipcRenderer.removeListener('aegis:dashboard-update', handler);
  }
});
