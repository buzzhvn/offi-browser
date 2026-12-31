/**
 * Local-only Data Loss Prevention (DLP) scanner & redactor.
 *
 * CRITICAL SECURITY GUARANTEE:
 * Everything in this file executes 100% locally inside the Electron main process.
 * Raw secrets are replaced with safe [REDACTED_*] tokens BEFORE any text is ever
 * sent to Nebius AI or saved into the Security Dashboard.
 */

function luhnCheck(numStr) {
  const digits = numStr.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits[i], 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

const REGEX_PATTERNS = [
  {
    category: 'API Key',
    token: '[REDACTED_API_KEY]',
    severityWeight: 3,
    regex: /\b(?:sk-[A-Za-z0-9_-]{12,}|np_live_[A-Za-z0-9_-]{8,}|np_test_[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|tvly-[A-Za-z0-9_-]{10,})\b/g
  },
  {
    category: 'Private Key',
    token: '[REDACTED_PRIVATE_KEY]',
    severityWeight: 3,
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g
  },
  {
    category: 'JWT / Bearer Token',
    token: '[REDACTED_TOKEN]',
    severityWeight: 3,
    regex: /\b(?:eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/g
  },
  {
    category: 'Password / Secret Assignment',
    token: '$1[REDACTED_SECRET]',
    severityWeight: 3,
    regex: /((?:password|passwd|pwd|secret|api_key|apikey|access_token)\s*[:=]\s*["']?)[^\s"',;]{4,}/gi
  },
  {
    category: 'Email',
    token: '[REDACTED_EMAIL]',
    severityWeight: 2,
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
  },
  {
    category: 'Phone Number',
    token: '[REDACTED_PHONE]',
    severityWeight: 2,
    regex: /(?:\+91[-\s]?|\b)[6-9]\d{4}[-\s]?\d{5}\b|\+\d{1,3}[-\s]?\(?\d{3}\)?[-\s]?\d{3}[-\s]?\d{4}\b/g
  },
  {
    category: 'SSN / Gov ID',
    token: '[REDACTED_GOV_ID]',
    severityWeight: 3,
    regex: /\b\d{3}-\d{2}-\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b/g
  }
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scanAndMask(text, options = {}) {
  const raw = String(text || '');
  const customKeywords = options.sensitiveKeywords || [];
  let masked = raw;
  const counts = {};
  let maxWeight = 0;
  let totalMatches = 0;

  const bump = (category, amount, weight) => {
    counts[category] = (counts[category] || 0) + amount;
    totalMatches += amount;
    if (weight > maxWeight) maxWeight = weight;
  };

  for (const rule of REGEX_PATTERNS) {
    let matches = 0;
    masked = masked.replace(rule.regex, (...args) => {
      matches += 1;
      if (rule.token.includes('$1') && args[1]) {
        return rule.token.replace('$1', args[1]);
      }
      return rule.token;
    });
    if (matches > 0) bump(rule.category, matches, rule.severityWeight);
  }

  // Credit card detection (with Luhn validation to reduce false positives)
  let cardMatches = 0;
  masked = masked.replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
    if (luhnCheck(match)) {
      cardMatches += 1;
      return '[REDACTED_CARD]';
    }
    return match;
  });
  if (cardMatches > 0) bump('Payment Card', cardMatches, 3);

  // Company-configured confidential keywords / unreleased codenames
  for (const keyword of customKeywords) {
    const clean = String(keyword || '').trim();
    if (!clean) continue;
    const kwRegex = new RegExp(`\\b${escapeRegex(clean)}\\b`, 'gi');
    let kwHits = 0;
    masked = masked.replace(kwRegex, () => {
      kwHits += 1;
      return '[REDACTED_CONFIDENTIAL]';
    });
    if (kwHits > 0) {
      const isCodename = /project|vault|confidential|internal/i.test(clean);
      bump(isCodename ? 'Confidential Keyword' : 'Internal Reference', kwHits, isCodename ? 3 : 2);
    }
  }

  // Internal ticket / draft references (medium signal, not secret)
  const internalRefRegex = /\b(?:SOP|POL|SEC|HR)-[A-Z]+-\d{4}-\d{2}\b|\bPAY-RECON-L\d\b/gi;
  const internalRefs = raw.match(internalRefRegex);
  if (internalRefs && internalRefs.length > 0 && !counts['Internal Reference']) {
    counts['Internal Reference'] = internalRefs.length;
    totalMatches += internalRefs.length;
    if (maxWeight < 2) maxWeight = 2;
  }

  const categories = Object.keys(counts);
  // Keep snippet concise before sending anywhere
  const maskedSnippet = masked.length > 320 ? `${masked.slice(0, 320)}…` : masked;

  return {
    hasSensitiveData: maxWeight >= 3 || categories.some((c) => ['API Key', 'Private Key', 'JWT / Bearer Token', 'Password / Secret Assignment', 'Payment Card', 'SSN / Gov ID', 'Email', 'Phone Number', 'Confidential Keyword'].includes(c)),
    hasInternalSignals: maxWeight >= 2,
    categories,
    counts,
    totalMatches,
    maxWeight,
    maskedText: masked,
    maskedSnippet
  };
}

function scanFileUpload(fileName, rulebook) {
  const name = String(fileName || '').trim();
  const lower = name.toLowerCase();
  const blockedExts = rulebook.blockedUploadExtensions || ['.csv', '.xlsx', '.env', '.json', '.pdf'];
  const matchedExt = blockedExts.find((ext) => lower.endsWith(ext.toLowerCase())) || null;
  const sensitiveName = /(secret|credential|password|customer|export|payroll|prod|env|key|helios|falcon|dump|backup)/i.test(lower);

  const categories = [];
  if (matchedExt) categories.push(`File Type (${matchedExt})`);
  if (sensitiveName) categories.push('Sensitive Filename');

  return {
    fileName: name,
    matchedExt,
    sensitiveName,
    flagged: Boolean(matchedExt || sensitiveName),
    categories
  };
}

module.exports = { scanAndMask, scanFileUpload };
