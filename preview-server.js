/**
 * Localhost Web Preview Server for AegisBrowse.
 * Serves the exact same renderer UI wired directly to the real Store, Local DLP,
 * Local RAG, Tavily Gatekeeper, and Nebius AI Token Factory backend modules.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ENV_PATH = path.join(__dirname, '.env');
require('dotenv').config({ path: ENV_PATH });

const { Store } = require('./main/store');
const { scanAndMask, scanFileUpload } = require('./main/dlp');
const { LocalRAG } = require('./main/rag');
const { researchDomainWithTavily, searchWebWithTavily } = require('./main/tavily');
const { NebiusClient } = require('./main/nebius');
const { GREEN_FLAGS, RED_FLAGS } = require('./main/policy-rules');

const PORT = Number(process.env.PREVIEW_PORT || 4173);
const RENDERER_DIR = path.join(__dirname, 'renderer');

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

function getApiStatus() {
  return {
    tavilyConfigured: Boolean(apiConfig.tavilyApiKey.trim()),
    nebiusConfigured: Boolean(apiConfig.nebiusApiKey.trim()),
    nebiusBaseUrl: apiConfig.nebiusBaseUrl,
    nebiusModel: apiConfig.nebiusModel
  };
}

function persistEnv() {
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

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  try {
    // Static files
    if (req.method === 'GET' && urlPath === '/offi-globe.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(fs.readFileSync(path.join(__dirname, 'assets', 'offi-globe.png')));
    }
    if (req.method === 'GET' && (urlPath === '/' || urlPath === '/index.html')) {
      let html = fs.readFileSync(path.join(RENDERER_DIR, 'index.html'), 'utf8');
      html = html.replace('../assets/offi-globe.png', '/offi-globe.png');
      html = html.replace(
        '<script src="app.js"></script>',
        '<script src="/preview-bridge.js"></script>\n  <script src="app.js"></script>'
      );
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (req.method === 'GET' && urlPath === '/styles.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(RENDERER_DIR, 'styles.css')));
    }
    if (req.method === 'GET' && urlPath === '/app.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(RENDERER_DIR, 'app.js')));
    }
    if (req.method === 'GET' && urlPath === '/preview-bridge.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'preview-bridge.js')));
    }

    // API routes
    if (urlPath === '/api/bootstrap' && req.method === 'GET') {
      return sendJson(res, 200, {
        apiStatus: getApiStatus(),
        dashboard: store.getDashboardData(),
        ragDocs: rag.listDocs(),
        policySpec: { greenFlags: GREEN_FLAGS, redFlags: RED_FLAGS }
      });
    }
    if (urlPath === '/api/api-status' && req.method === 'GET') {
      return sendJson(res, 200, getApiStatus());
    }
    if (urlPath === '/api/save-api-config' && req.method === 'POST') {
      const cfg = await readBody(req);
      if (typeof cfg.tavilyApiKey === 'string' && cfg.tavilyApiKey.trim() !== '••••••••') apiConfig.tavilyApiKey = cfg.tavilyApiKey.trim();
      if (typeof cfg.nebiusApiKey === 'string' && cfg.nebiusApiKey.trim() !== '••••••••') apiConfig.nebiusApiKey = cfg.nebiusApiKey.trim();
      if (typeof cfg.nebiusBaseUrl === 'string' && cfg.nebiusBaseUrl.trim()) apiConfig.nebiusBaseUrl = cfg.nebiusBaseUrl.trim();
      if (typeof cfg.nebiusModel === 'string' && cfg.nebiusModel.trim()) apiConfig.nebiusModel = cfg.nebiusModel.trim();
      nebius.updateConfig({ apiKey: apiConfig.nebiusApiKey, baseUrl: apiConfig.nebiusBaseUrl, model: apiConfig.nebiusModel });
      persistEnv();
      return sendJson(res, 200, getApiStatus());
    }
    if (urlPath === '/api/list-nebius-models' && req.method === 'GET') {
      return sendJson(res, 200, await nebius.listModels());
    }
    if (urlPath === '/api/web-search' && req.method === 'POST') {
      const { query } = await readBody(req);
      const data = await searchWebWithTavily(query, apiConfig.tavilyApiKey);
      return sendJson(res, 200, data);
    }
    if (urlPath === '/api/check-domain' && req.method === 'POST') {
      const { domain, forceRefresh } = await readBody(req);
      const cleanDomain = store.normalizeDomain(domain);
      if (!forceRefresh && store.isSafeNonAIDomain(cleanDomain)) {
        return sendJson(res, 200, { isSafeNonAI: true, dashboard: store.getDashboardData() });
      }
      if (!forceRefresh) {
        const cached = store.findTool(cleanDomain);
        if (cached) {
          return sendJson(res, 200, { tool: cached, tavilyMode: 'CACHED', nebiusMode: 'CACHED', dashboard: store.getDashboardData() });
        }
      }
      const tavilyData = await researchDomainWithTavily(cleanDomain, apiConfig.tavilyApiKey);
      if (tavilyData.live) store.recordTavilyScan();
      const verdict = await nebius.evaluateToolPolicy(cleanDomain, tavilyData, store.getRulebook(), { rawUrl: `https://${cleanDomain}` });
      const savedTool = store.upsertTool(verdict);
      const alertSev = savedTool.alertSeverity || (savedTool.status === 'BLOCKED' ? 'HIGH' : savedTool.status === 'RESTRICTED' ? 'MEDIUM' : 'LOW');
      if (savedTool.status !== 'APPROVED') {
        store.recordEvent({
          severity: alertSev,
          action: savedTool.status === 'BLOCKED' ? 'HIGH_RISK_TOOL_BLOCKED' : 'MEDIUM_RISK_TOOL_RESTRICTED',
          domain: savedTool.domain,
          categories: savedTool.ruleConflicts || ['Policy Review'],
          maskedSnippet: `[Policy Gatekeeper] ${savedTool.domain} (${savedTool.accountTier || 'PERSONAL_FREE'}) — ${(savedTool.ruleConflicts || []).join(', ') || savedTool.status}.`,
          reason: savedTool.status === 'BLOCKED'
            ? `Blocked immediately due to High-risk Red Flag(s): ${(savedTool.redFlagsMatched || []).filter((r) => r.risk === 'HIGH').map((r) => r.name).join(', ') || savedTool.summary}`
            : `Restricted (browsing allowed, uploads blocked): ${(savedTool.redFlagsMatched || []).map((r) => r.name).join(', ') || 'Personal/Free tier'}.`,
          recommendation: savedTool.status === 'BLOCKED' ? 'Blocked immediately. Escalated to Security Team.' : 'Allow browsing only; sensitive file uploads blocked.',
          blocked: savedTool.status === 'BLOCKED',
          mode: verdict.mode
        });
      }
      return sendJson(res, 200, { tool: savedTool, tavilyMode: tavilyData.mode, nebiusMode: verdict.mode, dashboard: store.getDashboardData() });
    }
    if (urlPath === '/api/proceed-anyway' && req.method === 'POST') {
      const { domain } = await readBody(req);
      store.recordEvent({
        severity: 'MEDIUM',
        action: 'USER_OVERRIDE_BLOCKED_TOOL',
        domain: store.normalizeDomain(domain),
        categories: ['Policy Override'],
        maskedSnippet: `Employee clicked temporary override on ${store.normalizeDomain(domain)}.`,
        reason: `Employee bypassed block warning on ${store.normalizeDomain(domain)}.`,
        recommendation: 'Verify business justification with Security Team.',
        blocked: false,
        mode: 'POLICY'
      });
      return sendJson(res, 200, { dashboard: store.getDashboardData() });
    }
    if (urlPath === '/api/sidebar-ask' && req.method === 'POST') {
      const { question, history } = await readBody(req);
      const rulebook = store.getRulebook();
      const dlp = scanAndMask(question, rulebook);
      const queryToSend = rulebook.settings.enableLocalDlpMasking ? dlp.maskedText : question;
      const chunks = rag.retrieve(question, 4);
      const result = await nebius.answerCompanyQuestion(queryToSend, chunks, rulebook, history);
      return sendJson(res, 200, { ...result, localDlp: { redacted: dlp.totalMatches > 0, categories: dlp.categories, count: dlp.totalMatches } });
    }
    if (urlPath === '/api/inspect-action' && req.method === 'POST') {
      const payload = await readBody(req);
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
        dlp.hasSensitiveData = Boolean(rulebook.settings.blockUploadsToUnapprovedAI && fileFlag.flagged && toolStatus !== 'APPROVED');
      } else {
        dlp = scanAndMask(payload.text || '', rulebook);
      }

      const classification = await nebius.classifyRisk({
        domain, toolStatus, actionType,
        maskedSnippet: dlp.maskedSnippet,
        categories: dlp.categories,
        hasSensitiveData: dlp.hasSensitiveData,
        hasInternalSignals: dlp.hasInternalSignals,
        fileFlag
      });
      const shouldBlock = Boolean(rulebook.settings.blockHighRiskActions && (classification.blocked || dlp.hasSensitiveData));
      const recorded = store.recordEvent({
        severity: classification.severity,
        action: actionType === 'FILE_UPLOAD' ? (shouldBlock ? 'UPLOAD_BLOCKED' : 'UPLOAD_CHECK') : (shouldBlock ? 'PASTE_BLOCKED' : 'PASTE_CHECK'),
        domain, categories: dlp.categories, maskedSnippet: dlp.maskedSnippet,
        reason: classification.reason, recommendation: classification.recommendation,
        blocked: shouldBlock, secretsCount: dlp.totalMatches, mode: classification.mode
      });
      return sendJson(res, 200, {
        result: {
          domain, toolStatus, actionType,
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
        },
        dashboard: store.getDashboardData()
      });
    }
    if (urlPath === '/api/dashboard' && req.method === 'GET') return sendJson(res, 200, store.getDashboardData());
    if (urlPath === '/api/update-alert-status' && req.method === 'POST') {
      const { id, status } = await readBody(req);
      store.updateAlertStatus(id, status);
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/upsert-tool' && req.method === 'POST') {
      store.upsertTool(await readBody(req));
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/remove-tool' && req.method === 'POST') {
      const { domain } = await readBody(req);
      store.removeTool(domain);
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/update-settings' && req.method === 'POST') {
      store.updateSettings(await readBody(req));
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/add-rule' && req.method === 'POST') {
      store.addCustomRule(await readBody(req));
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/toggle-rule' && req.method === 'POST') {
      const { id, enabled } = await readBody(req);
      store.toggleCustomRule(id, enabled);
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/delete-rule' && req.method === 'POST') {
      const { id } = await readBody(req);
      store.deleteCustomRule(id);
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/add-keyword' && req.method === 'POST') {
      const { keyword } = await readBody(req);
      store.addSensitiveKeyword(keyword);
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/remove-keyword' && req.method === 'POST') {
      const { keyword } = await readBody(req);
      store.removeSensitiveKeyword(keyword);
      return sendJson(res, 200, store.getDashboardData());
    }
    if (urlPath === '/api/reset-demo' && req.method === 'POST') {
      return sendJson(res, 200, store.resetDemoData());
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('[preview-server]', err);
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Offi Live Preview running at http://localhost:${PORT}`);
});
