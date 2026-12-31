const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DEFAULT_RULEBOOK_PATH = path.join(DATA_DIR, 'default-rulebook.json');
const RULEBOOK_PATH = path.join(DATA_DIR, 'rulebook.json');
const STATE_PATH = path.join(DATA_DIR, 'runtime-alerts.json');

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (err) {
    console.error(`[store] Failed reading ${filePath}:`, err.message);
  }
  return fallback;
}

function writeJson(filePath, data) {
  ensureDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function seedInitialRuntimeState() {
  return {
    alerts: [
      {
        id: 'ALT-1001',
        timestamp: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
        severity: 'MEDIUM',
        action: 'RESTRICTED_TOOL_DRAFT',
        domain: 'chatgpt.com',
        employee: 'rohan.k (synthetic)',
        categories: ['Internal Reference'],
        maskedSnippet: 'Help me summarize our [REDACTED_KEYWORD] escalation SLA notes (no customer info).',
        reason: 'Internal process reference shared on a public restricted AI tool. No credentials or PII detected.',
        recommendation: 'Remind employee to use the Company AI Sidebar for internal SOP questions.',
        blocked: false,
        status: 'OPEN',
        mode: 'SEED'
      },
      {
        id: 'ALT-1002',
        timestamp: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
        severity: 'HIGH',
        action: 'PASTE_BLOCKED',
        domain: 'poe.com',
        employee: 'meera.s (synthetic)',
        categories: ['API Key', 'Email', 'Confidential Codename'],
        maskedSnippet: 'Test webhook with [REDACTED_API_KEY] for [REDACTED_EMAIL] on [REDACTED_KEYWORD] launch.',
        reason: 'Attempted to paste synthetic API credential, customer email, and unreleased codename into an unlisted AI tool.',
        recommendation: 'Action blocked and values masked locally. Rotate any matching keys in sandbox if real.',
        blocked: true,
        status: 'OPEN',
        mode: 'SEED'
      }
    ],
    suppressedLowEvents: [
      {
        id: 'LOW-901',
        timestamp: new Date(Date.now() - 1000 * 60 * 65).toISOString(),
        domain: 'chatgpt.com',
        action: 'PASTE_CHECK',
        reason: 'Harmless regex syntax prompt with zero internal or sensitive data.',
        mode: 'SEED'
      },
      {
        id: 'LOW-902',
        timestamp: new Date(Date.now() - 1000 * 60 * 50).toISOString(),
        domain: 'claude.ai',
        action: 'PASTE_CHECK',
        reason: 'Generic grammar improvement request on public copy.',
        mode: 'SEED'
      },
      {
        id: 'LOW-903',
        timestamp: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
        domain: 'chatgpt.com',
        action: 'PASTE_CHECK',
        reason: 'Public CSS flexbox layout troubleshooting snippet.',
        mode: 'SEED'
      },
      {
        id: 'LOW-904',
        timestamp: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
        domain: 'claude.ai',
        action: 'PASTE_CHECK',
        reason: 'Generic SQL GROUP BY syntax question (no schema or data).',
        mode: 'SEED'
      }
    ],
    stats: {
      totalChecks: 6,
      tavilyScans: 1,
      blockedActions: 1,
      secretsMaskedLocally: 3
    },
    auditCounter: 1003,
    lowCounter: 905
  };
}

class Store {
  constructor() {
    ensureDir();
    this.rulebook = readJson(RULEBOOK_PATH, null);
    if (!this.rulebook) {
      this.rulebook = readJson(DEFAULT_RULEBOOK_PATH, {});
      writeJson(RULEBOOK_PATH, this.rulebook);
    }
    this.state = readJson(STATE_PATH, null);
    if (!this.state) {
      this.state = seedInitialRuntimeState();
      writeJson(STATE_PATH, this.state);
    }
  }

  getRulebook() {
    return this.rulebook;
  }

  saveRulebook() {
    writeJson(RULEBOOK_PATH, this.rulebook);
  }

  saveState() {
    writeJson(STATE_PATH, this.state);
  }

  normalizeDomain(input) {
    if (!input) return '';
    try {
      const cleaned = input.trim().toLowerCase();
      const url = cleaned.includes('://') ? new URL(cleaned) : new URL(`https://${cleaned}`);
      return url.hostname.replace(/^www\./, '');
    } catch {
      return input.trim().toLowerCase().replace(/^www\./, '').split('/')[0];
    }
  }

  findTool(domain) {
    const d = this.normalizeDomain(domain);
    return this.rulebook.tools.find(
      (t) => d === t.domain || d.endsWith(`.${t.domain}`)
    ) || null;
  }

  isSafeNonAIDomain(domain) {
    const d = this.normalizeDomain(domain);
    return (this.rulebook.safeNonAIDomains || []).some(
      (safe) => d === safe || d.endsWith(`.${safe}`)
    );
  }

  upsertTool(tool) {
    const normalized = {
      ...tool,
      domain: this.normalizeDomain(tool.domain),
      lastChecked: tool.lastChecked || new Date().toISOString()
    };
    const idx = this.rulebook.tools.findIndex((t) => t.domain === normalized.domain);
    if (idx >= 0) {
      this.rulebook.tools[idx] = { ...this.rulebook.tools[idx], ...normalized };
    } else {
      this.rulebook.tools.unshift(normalized);
    }
    this.saveRulebook();
    return normalized;
  }

  removeTool(domain) {
    const d = this.normalizeDomain(domain);
    this.rulebook.tools = this.rulebook.tools.filter((t) => t.domain !== d);
    this.saveRulebook();
  }

  updateSettings(partial) {
    this.rulebook.settings = { ...this.rulebook.settings, ...partial };
    this.saveRulebook();
    return this.rulebook.settings;
  }

  addCustomRule(rule) {
    const newRule = {
      id: rule.id || `rule-${Date.now()}`,
      name: String(rule.name || '').trim(),
      category: String(rule.category || 'Custom Enterprise').trim(),
      enabled: rule.enabled !== false,
      action: ['BLOCK', 'RESTRICT', 'WARN'].includes(rule.action) ? rule.action : 'WARN',
      description: String(rule.description || '').trim()
    };
    this.rulebook.customRules.unshift(newRule);
    this.saveRulebook();
    return newRule;
  }

  toggleCustomRule(id, enabled) {
    const rule = this.rulebook.customRules.find((r) => r.id === id);
    if (rule) {
      rule.enabled = Boolean(enabled);
      this.saveRulebook();
    }
    return rule;
  }

  deleteCustomRule(id) {
    this.rulebook.customRules = this.rulebook.customRules.filter((r) => r.id !== id);
    this.saveRulebook();
  }

  addSensitiveKeyword(keyword) {
    const clean = String(keyword || '').trim();
    if (!clean) return this.rulebook.sensitiveKeywords;
    if (!this.rulebook.sensitiveKeywords.some((k) => k.toLowerCase() === clean.toLowerCase())) {
      this.rulebook.sensitiveKeywords.push(clean);
      this.saveRulebook();
    }
    return this.rulebook.sensitiveKeywords;
  }

  removeSensitiveKeyword(keyword) {
    this.rulebook.sensitiveKeywords = this.rulebook.sensitiveKeywords.filter(
      (k) => k.toLowerCase() !== String(keyword).toLowerCase()
    );
    this.saveRulebook();
    return this.rulebook.sensitiveKeywords;
  }

  recordTavilyScan() {
    this.state.stats.tavilyScans += 1;
    this.saveState();
  }

  recordEvent({ severity, action, domain, categories = [], maskedSnippet = '', reason = '', recommendation = '', blocked = false, secretsCount = 0, mode = 'LIVE' }) {
    this.state.stats.totalChecks += 1;
    if (blocked) this.state.stats.blockedActions += 1;
    if (secretsCount > 0) this.state.stats.secretsMaskedLocally += secretsCount;

    if (severity === 'LOW' && this.rulebook.settings.suppressLowRiskAlerts) {
      const lowItem = {
        id: `LOW-${this.state.lowCounter++}`,
        timestamp: new Date().toISOString(),
        domain: this.normalizeDomain(domain),
        action,
        reason,
        mode
      };
      this.state.suppressedLowEvents.unshift(lowItem);
      this.state.suppressedLowEvents = this.state.suppressedLowEvents.slice(0, 50);
      this.saveState();
      return { suppressed: true, item: lowItem };
    }

    const alert = {
      id: `ALT-${this.state.auditCounter++}`,
      timestamp: new Date().toISOString(),
      severity,
      action,
      domain: this.normalizeDomain(domain),
      employee: 'current.employee (synthetic)',
      categories,
      maskedSnippet,
      reason,
      recommendation,
      blocked,
      status: 'OPEN',
      mode
    };
    this.state.alerts.unshift(alert);
    this.state.alerts = this.state.alerts.slice(0, 100);
    this.saveState();
    return { suppressed: false, item: alert };
  }

  updateAlertStatus(id, status) {
    const alert = this.state.alerts.find((a) => a.id === id);
    if (alert && ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'].includes(status)) {
      alert.status = status;
      this.saveState();
    }
    return alert;
  }

  getDashboardData() {
    const alerts = this.state.alerts;
    const suppressed = this.state.suppressedLowEvents;
    const openAlerts = alerts.filter((a) => a.status === 'OPEN');
    const highCount = alerts.filter((a) => a.severity === 'HIGH').length;
    const medCount = alerts.filter((a) => a.severity === 'MEDIUM').length;
    const totalEvents = alerts.length + suppressed.length;
    const noiseReductionPct = totalEvents > 0 ? Math.round((suppressed.length / totalEvents) * 100) : 0;

    return {
      rulebook: this.rulebook,
      alerts,
      suppressedLowEvents: suppressed,
      summary: {
        toolsTracked: this.rulebook.tools.length,
        autoDiscovered: this.rulebook.tools.filter((t) => t.source === 'tavily-auto').length,
        openAlertCount: openAlerts.length,
        highCount,
        medCount,
        lowSuppressedCount: suppressed.length,
        noiseReductionPct,
        ...this.state.stats
      }
    };
  }

  resetDemoData() {
    this.rulebook = readJson(DEFAULT_RULEBOOK_PATH, {});
    this.state = seedInitialRuntimeState();
    this.saveRulebook();
    this.saveState();
    return this.getDashboardData();
  }
}

module.exports = { Store };
