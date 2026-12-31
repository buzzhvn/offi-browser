/**
 * OpenAI-compatible AI Client (Nebius Token Factory / Google Gemini).
 * Strictly enforces the 3 Green Flags + 9 Red Flags boolean Rule Book:
 *   IF (All 3 Green Flags == TRUE) AND (All 9 Red Flags == FALSE) -> ALLOW
 *   ELSE -> BLOCK IMMEDIATELY
 */

const { buildPolicyPromptBlock, applyDecisionLogic, RED_FLAGS } = require('./policy-rules');

function extractJsonObject(text) {
  const raw = String(text || '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return JSON.parse(candidate.slice(start, end + 1));
  }
  return JSON.parse(candidate);
}

class NebiusClient {
  constructor(config) {
    this.updateConfig(config);
  }

  updateConfig({ apiKey, baseUrl, model }) {
    this.apiKey = String(apiKey || '').trim();
    this.baseUrl = String(baseUrl || 'https://api.tokenfactory.nebius.com/v1').trim().replace(/\/+$/, '');
    this.model = String(model || 'meta-llama/Meta-Llama-3.1-70B-Instruct').trim();
  }

  hasKey() {
    return Boolean(this.apiKey);
  }

  async chatCompletion(messages, { temperature = 0.2, maxTokens = 900, jsonMode = false } = {}) {
    if (!this.apiKey) throw new Error('NO_API_KEY');

    const body = { model: this.model, messages, temperature, max_tokens: maxTokens };
    if (jsonMode) body.response_format = { type: 'json_object' };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    try {
      let res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!res.ok && jsonMode && res.status === 400) {
        delete body.response_format;
        res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(body),
          signal: controller.signal
        });
      }

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`API HTTP ${res.status}: ${text.slice(0, 180)}`);
      }

      const data = await res.json();
      return data.choices?.[0]?.message?.content || '';
    } finally {
      clearTimeout(timeout);
    }
  }

  async listModels() {
    if (!this.apiKey) return [];
    const res = await fetch(`${this.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${this.apiKey}` }
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.data || []).map((m) => m.id).slice(0, 40);
  }

  /**
   * 1. Evaluate domain strictly against 3 Green Flags + 9 Red Flags.
   */
  async evaluateToolPolicy(domain, tavilyData, rulebook, { rawUrl = '' } = {}) {
    const isHttpInsecure = /^http:\/\//i.test(String(rawUrl || ''));
    const policyBlock = buildPolicyPromptBlock();

    const evidenceText = [
      tavilyData.answer ? `Tavily Summary: ${tavilyData.answer}` : '',
      ...(tavilyData.results || []).map((r, i) => `Source ${i + 1} (${r.title} - ${r.url}): ${r.content}`)
    ].filter(Boolean).join('\n\n') || (tavilyData.demoHints?.summary || 'No external evidence returned.');

    if (this.apiKey && (tavilyData.results?.length > 0 || tavilyData.answer)) {
      try {
        const content = await this.chatCompletion([
          {
            role: 'system',
            content:
              'You are a strict Enterprise Browser Rule-Book Evaluator.\n' +
              'Evaluate the website ONLY using the exact 3 Green Flags and 9 Red Flags below.\n' +
              'Be honest and conservative: set a Green Flag to true ONLY if supported by evidence, official/gov identity, or standard non-AI rule. ' +
              'Set a Red Flag to true ONLY if there is real evidence/concern for it.\n' +
              'Remember: For government portals (.gov.in, .nic.in, .edu) and standard non-AI websites, Green Flag 3 (gf-data-control) is automatically TRUE.\n' +
              'Respond ONLY with valid JSON matching this EXACT schema:\n' +
              '{\n' +
              '  "name": "Tool or Website name",\n' +
              '  "isAiTool": true,\n' +
              '  "trainsOnData": "short answer",\n' +
              '  "dataRetention": "short answer",\n' +
              '  "summary": "1-2 concise sentences",\n' +
              '  "greenFlags": {\n' +
              '    "gf-https-tls": true,\n' +
              '    "gf-verified-identity-policy": true,\n' +
              '    "gf-data-control": true\n' +
              '  },\n' +
              '  "greenFlagReasons": {"gf-https-tls": "...", "gf-verified-identity-policy": "...", "gf-data-control": "..."},\n' +
              '  "redFlags": {\n' +
              '    "rf-insecure-http": false,\n' +
              '    "rf-missing-policy": false,\n' +
              '    "rf-no-identity": false,\n' +
              '    "rf-suspicious-domain": false,\n' +
              '    "rf-data-selling": false,\n' +
              '    "rf-no-deletion": false,\n' +
              '    "rf-breaches-scams": false,\n' +
              '    "rf-ai-training": false,\n' +
              '    "rf-public-outputs": false\n' +
              '  },\n' +
              '  "redFlagReasons": {"rf-id": "short reason only for true flags"}\n' +
              '}\n\n' +
              policyBlock
          },
          {
            role: 'user',
            content:
              `Domain: ${domain}\n` +
              `Protocol: ${isHttpInsecure ? 'INSECURE HTTP' : 'HTTPS/TLS'}\n\n` +
              `Tavily Research Evidence:\n${evidenceText}`
          }
        ], { temperature: 0.1, maxTokens: 1100, jsonMode: true });

        const parsed = extractJsonObject(content);
        const decision = applyDecisionLogic({
          greenFlags: parsed.greenFlags || {},
          redFlags: parsed.redFlags || {},
          greenFlagReasons: parsed.greenFlagReasons || {},
          redFlagReasons: parsed.redFlagReasons || {},
          isHttpInsecure,
          isAiTool: Boolean(parsed.isAiTool),
          domain
        });

        return {
          mode: 'LIVE',
          domain,
          name: parsed.name || domain,
          isAiTool: Boolean(parsed.isAiTool),
          status: decision.status,
          riskLevel: decision.riskLevel,
          alertSeverity: decision.alertSeverity,
          allowUploads: decision.allowUploads,
          accountTier: decision.accountTier,
          all3GreenTrue: decision.all3GreenTrue,
          all9RedFalse: decision.all9RedFalse,
          trainsOnData: parsed.trainsOnData || 'Unknown',
          dataRetention: parsed.dataRetention || 'Unknown',
          summary: parsed.summary || (decision.allowed ? 'Passed all 3 Green Flags and 0 Red Flags.' : 'Blocked by Rule Book.'),
          greenFlagsMatched: decision.greenFlagsMatched,
          missingGreenFlags: decision.missingGreenFlags,
          redFlagsMatched: decision.redFlagsMatched,
          securityRisks: [...decision.redFlagsMatched, ...decision.missingGreenFlags].map((r) => `${r.name}: ${r.reason}`),
          ruleConflicts: [...decision.redFlagsMatched, ...decision.missingGreenFlags].map((r) => r.name),
          citations: (tavilyData.results || []).slice(0, 5).map((r) => ({ title: r.title, url: r.url })),
          source: 'tavily-auto'
        };
      } catch (err) {
        console.warn('[nebius] evaluateToolPolicy failed, using deterministic rule engine:', err.message);
      }
    }

    // Deterministic fallback strictly enforcing 3 Green + 9 Red rule formula
    const hints = tavilyData.demoHints || {};
    const combined = `${tavilyData.answer || ''} ${evidenceText}`.toLowerCase();
    const isAi = hints.isAiToolHint !== undefined
      ? hints.isAiToolHint
      : /(ai assistant|chatbot|language model|generative ai|llm|paraphras)/i.test(combined);

    let greenFlags = hints.greenFlags ? { ...hints.greenFlags } : {
      'gf-https-tls': !isHttpInsecure,
      'gf-verified-identity-policy': /privacy policy|official|terms|government/i.test(combined) || (tavilyData.results || []).some((r) => /privacy/i.test(r.url || r.title)),
      'gf-data-control': !isAi || /(does not train|do not train|no model training|opt-out|zero data)/i.test(combined)
    };
    let redFlags = hints.redFlags ? { ...hints.redFlags } : {};
    let redFlagReasons = hints.redFlagReasons ? { ...hints.redFlagReasons } : {};

    if (!hints.redFlags && tavilyData.results?.length > 0) {
      if (isAi && /(train(?:s|ing)? (?:our |the )?(?:ai )?models? (?:on|with|using)|no opt-out)/i.test(combined) && !/(does not train|do not train|opt-out available)/i.test(combined)) {
        redFlags['rf-ai-training'] = true;
        redFlagReasons['rf-ai-training'] = 'Policy text indicates AI training without clear opt-out.';
      }
      if (/(sell(?:s|ing)? (?:your |user |personal )?data|data broker)/i.test(combined) && !/(do not sell|does not sell|never sell)/i.test(combined)) {
        redFlags['rf-data-selling'] = true;
        redFlagReasons['rf-data-selling'] = 'Policy indicates third-party data selling/sharing.';
      }
      if (/(data breach|leaked|malware|phishing|scam report)/i.test(combined)) {
        redFlags['rf-breaches-scams'] = true;
        redFlagReasons['rf-breaches-scams'] = 'Reports of breaches, leaks, or scams found.';
      }
      if (/(public by default|indexed by search engines|publicly crawlable)/i.test(combined)) {
        redFlags['rf-public-outputs'] = true;
        redFlagReasons['rf-public-outputs'] = 'Outputs or shared links appear public by default.';
      }
      if (!greenFlags['gf-verified-identity-policy']) {
        redFlags['rf-missing-policy'] = true;
        redFlagReasons['rf-missing-policy'] = 'No clear privacy policy verified in results.';
      }
    }

    const decision = applyDecisionLogic({
      greenFlags,
      redFlags,
      redFlagReasons,
      isHttpInsecure,
      isAiTool: isAi,
      domain
    });

    const prettyName = domain.split('.')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      mode: this.apiKey ? 'FALLBACK' : 'DEMO_FALLBACK',
      domain,
      name: prettyName,
      isAiTool: isAi,
      status: decision.status,
      riskLevel: decision.riskLevel,
      alertSeverity: decision.alertSeverity,
      allowUploads: decision.allowUploads,
      accountTier: decision.accountTier,
      all3GreenTrue: decision.all3GreenTrue,
      all9RedFalse: decision.all9RedFalse,
      trainsOnData: hints.trainsOnData || (redFlags['rf-ai-training'] ? 'Yes (no opt-out)' : 'No / N/A'),
      dataRetention: hints.dataRetention || 'See policy',
      summary: hints.summary || (decision.allowed ? 'Passed all 3 Green Flags and 0 Red Flags.' : 'Blocked by strict Rule Book.'),
      greenFlagsMatched: decision.greenFlagsMatched,
      missingGreenFlags: decision.missingGreenFlags,
      redFlagsMatched: decision.redFlagsMatched,
      securityRisks: [...decision.redFlagsMatched, ...decision.missingGreenFlags].map((r) => `${r.name}: ${r.reason}`),
      ruleConflicts: [...decision.redFlagsMatched, ...decision.missingGreenFlags].map((r) => r.name),
      citations: (tavilyData.results || []).slice(0, 5).map((r) => ({ title: r.title, url: r.url })),
      source: 'tavily-auto'
    };
  }

  /**
   * 2. Company AI Sidebar (RAG grounded on synthetic internal docs).
   */
  async answerCompanyQuestion(question, retrievedChunks, rulebook, history = []) {
    const context = retrievedChunks
      .map((c, i) => `[Doc ${i + 1}: ${c.docTitle} — ${c.section}]\n${c.text}`)
      .join('\n\n---\n\n');
    const citations = retrievedChunks.map((c) => ({ file: c.file, title: c.docTitle, section: c.section }));

    if (this.apiKey) {
      try {
        const recent = (history || []).slice(-6).map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content || '').slice(0, 600)
        }));
        const reply = await this.chatCompletion([
          {
            role: 'system',
            content:
              `You are the official internal AI assistant for ${rulebook.company?.name || 'the company'}. ` +
              'Answer concisely using ONLY the provided synthetic internal company documents for company policy questions. ' +
              'If not covered, say so honestly instead of guessing.\n\n' +
              `INTERNAL COMPANY CONTEXT:\n${context || 'No matching docs found.'}`
          },
          ...recent,
          { role: 'user', content: question }
        ], { temperature: 0.25, maxTokens: 550 });

        return { mode: 'LIVE', model: this.model, reply: reply.trim(), citations };
      } catch (err) {
        console.warn('[nebius] Sidebar chat failed:', err.message);
      }
    }

    let reply = retrievedChunks.length > 0
      ? `Based on **${retrievedChunks[0].docTitle}** (${retrievedChunks[0].section}):\n\n${retrievedChunks[0].text.replace(/^#{1,3}\s+/gm, '').replace(/\*\*/g, '').trim().slice(0, 540)}`
      : `Ask about our **3 Green Flags / 9 Red Flags Rule Book**, **UPI refunds**, or **incident response**.`;
    return { mode: 'DEMO_FALLBACK', model: 'local-rag-demo', reply, citations };
  }

  /**
   * 3. Smart Risk Tiering on locally-masked DLP events.
   */
  async classifyRisk({ domain, toolStatus, actionType, maskedSnippet, categories, hasSensitiveData, hasInternalSignals, fileFlag }) {
    if (this.apiKey) {
      try {
        const content = await this.chatCompletion([
          {
            role: 'system',
            content:
              'You are an Enterprise Shadow AI Risk Classifier. Inputs are ALREADY masked locally ([REDACTED_*]). ' +
              'Classify into LOW, MEDIUM, or HIGH risk:\n' +
              '- LOW: Harmless general question/code/grammar with no internal data or sensitive categories.\n' +
              '- MEDIUM: Internal non-sensitive draft without credentials/PII.\n' +
              '- HIGH: Exposed credentials/API keys, customer PII, payment cards, confidential codenames, or blocked file upload.\n' +
              'Respond ONLY with JSON: {"severity":"LOW"|"MEDIUM"|"HIGH","blocked":true|false,"reason":"1-2 sentences","recommendation":"1 sentence"}'
          },
          {
            role: 'user',
            content: `Tool: ${domain} (${toolStatus})\nAction: ${actionType}\nCategories: ${categories.join(', ') || 'None'}\nFile: ${fileFlag ? JSON.stringify(fileFlag) : 'None'}\nMasked: ${maskedSnippet || '[none]'}`
          }
        ], { temperature: 0.1, maxTokens: 450, jsonMode: true });

        const parsed = extractJsonObject(content);
        const sev = ['LOW', 'MEDIUM', 'HIGH'].includes(String(parsed.severity).toUpperCase())
          ? String(parsed.severity).toUpperCase()
          : (hasSensitiveData ? 'HIGH' : hasInternalSignals ? 'MEDIUM' : 'LOW');
        return {
          mode: 'LIVE',
          severity: hasSensitiveData ? 'HIGH' : sev,
          blocked: sev === 'HIGH' || hasSensitiveData || Boolean(fileFlag?.flagged && toolStatus !== 'APPROVED'),
          reason: parsed.reason || 'Classified by AI Risk Engine.',
          recommendation: parsed.recommendation || 'Follow Rule Book.'
        };
      } catch (err) {
        console.warn('[nebius] classifyRisk failed:', err.message);
      }
    }

    if (hasSensitiveData || (fileFlag?.flagged && toolStatus !== 'APPROVED')) {
      return {
        mode: this.apiKey ? 'FALLBACK' : 'DEMO_FALLBACK',
        severity: 'HIGH',
        blocked: true,
        reason: fileFlag?.flagged
          ? `Blocked upload of "${fileFlag.fileName}" (${fileFlag.categories.join(', ')}) to ${domain}.`
          : `Detected sensitive data (${categories.join(', ')}) targeting ${domain}. Masked locally.`,
        recommendation: 'Blocked immediately.'
      };
    }
    if (hasInternalSignals || toolStatus === 'BLOCKED') {
      return {
        mode: this.apiKey ? 'FALLBACK' : 'DEMO_FALLBACK',
        severity: 'MEDIUM',
        blocked: toolStatus === 'BLOCKED',
        reason: `Policy event on ${domain} (${categories.join(', ') || toolStatus}).`,
        recommendation: 'Review in Security Alerts.'
      };
    }
    return {
      mode: this.apiKey ? 'FALLBACK' : 'DEMO_FALLBACK',
      severity: 'LOW',
      blocked: false,
      reason: `Harmless general interaction on ${domain}.`,
      recommendation: 'Ignored automatically (no alert noise).'
    };
  }
}

module.exports = { NebiusClient };
