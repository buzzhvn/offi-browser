/**
 * Single Source of Truth: Strict 3 Green Flags + 9 Red Flags Rule Book
 *
 * RULE:
 *   IF (All 3 Green Flags == TRUE) AND (All 9 Red Flags == FALSE) -> ALLOW (APPROVED)
 *   ELSE -> BLOCK IMMEDIATELY (BLOCKED)
 */

const GREEN_FLAGS = [
  {
    id: 'gf-https-tls',
    num: 1,
    name: 'Valid HTTPS/TLS & Secure Connection',
    titleHi: 'Valid HTTPS/TLS और सुरक्षित कनेक्शन',
    desc: 'Data is protected from interception in transit and the website SSL certificate is verified.'
  },
  {
    id: 'gf-verified-identity-policy',
    num: 2,
    name: 'Verified Identity & Clear Privacy Policy',
    titleHi: 'वेरिफाइड पहचान और साफ़ प्राइवेसी पॉलिसी',
    desc: 'Belongs to a real company, official organization, or government/educational domain (.gov.in, .nic.in, .edu) with clear data-handling terms.'
  },
  {
    id: 'gf-data-control',
    num: 3,
    name: 'Data Control & Privacy Guarantee',
    titleHi: 'डेटा कंट्रोल और प्राइवेसी गारंटी (Zero Data Training / Compliance)',
    desc: 'No AI model training (or clear Opt-Out available) and option to delete data. Automatically PASSES for government portals and standard non-AI websites.'
  }
];

const RED_FLAGS = [
  { id: 'rf-insecure-http', num: 1, name: 'Insecure Connection (http:// or invalid SSL)', desc: 'High risk of data being intercepted in transit.' },
  { id: 'rf-missing-policy', num: 2, name: 'Missing Privacy Policy', desc: 'If it is not clear how data will be handled, the tool cannot be trusted.' },
  { id: 'rf-no-identity', num: 3, name: 'No Company Identity', desc: 'Missing official company name, physical address, or support email.' },
  { id: 'rf-suspicious-domain', num: 4, name: 'Fake / Suspicious New Domain', desc: 'Lookalike spelling of a known brand, unusual domain (.xyz, .top, .click), or registered only a few days ago.' },
  { id: 'rf-data-selling', num: 5, name: 'Data Selling or Third-Party Sharing Clause', desc: 'Policy states user data or uploaded files can be sold or shared with third parties, advertisers, or brokers.' },
  { id: 'rf-no-deletion', num: 6, name: 'No Data Deletion Option', desc: 'No way to permanently delete uploaded files or chat history.' },
  { id: 'rf-breaches-scams', num: 7, name: 'Reports of Data Breaches or Scams', desc: 'Confirmed online reports of recent data leaks, malware, or phishing tied to the app/domain.' },
  { id: 'rf-ai-training', num: 8, name: 'AI Training Enabled Without Opt-Out', desc: 'User files or prompts are used to train AI models with no option to opt out.' },
  { id: 'rf-public-outputs', num: 9, name: 'Public Outputs or Links by Default', desc: 'Chats or uploaded file links become public without permission or appear on search engines like Google.' }
];

const SUSPICIOUS_TLDS = ['.xyz', '.top', '.click', '.tk', '.ml', '.ga', '.cf', '.gq', '.zip', '.mov', '.rest', '.icu', '.buzz'];

function isTrustedPublicDomain(domain) {
  const d = String(domain || '').toLowerCase().replace(/^www\./, '');
  return /\.(gov|gov\.in|nic\.in|edu|edu\.in|ac\.in)$/i.test(d)
    || d === 'digilocker.gov.in'
    || d.endsWith('.digilocker.gov.in');
}

function hasSuspiciousTld(domain) {
  const d = String(domain || '').toLowerCase().replace(/^www\./, '');
  return SUSPICIOUS_TLDS.some((tld) => d.endsWith(tld));
}

function buildPolicyPromptBlock() {
  const greens = GREEN_FLAGS.map((g) => `${g.num}. [id: "${g.id}"] ${g.name}: ${g.desc}`).join('\n');
  const reds = RED_FLAGS.map((r) => `${r.num}. [id: "${r.id}"] ${r.name}: ${r.desc}`).join('\n');
  return [
    '## Decision Formula (STRICT)',
    'IF (All 3 Green Flags == TRUE) AND (All 9 Red Flags == FALSE) -> ALLOW (APPROVED)',
    'ELSE -> BLOCK IMMEDIATELY (BLOCKED)',
    '',
    '## 3 Green Flags (ALL 3 must be TRUE)',
    greens,
    '',
    '## 9 Red Flags (ALL 9 must be FALSE — ANY single TRUE blocks immediately)',
    reds
  ].join('\n');
}

/**
 * Strict deterministic evaluation:
 *   IF (all 3 Green Flags == TRUE) AND (all 9 Red Flags == FALSE) => ALLOW
 *   ELSE => BLOCK IMMEDIATELY
 */
function applyDecisionLogic({
  greenFlags = {},   // { 'gf-https-tls': bool, 'gf-verified-identity-policy': bool, 'gf-data-control': bool }
  redFlags = {},     // { 'rf-insecure-http': bool, ... }
  redFlagReasons = {},
  greenFlagReasons = {},
  isHttpInsecure = false,
  isAiTool = true,
  domain = ''
}) {
  const trustedPublic = isTrustedPublicDomain(domain);
  const suspiciousTld = hasSuspiciousTld(domain);

  // Normalize all 3 Green Flags strictly as booleans
  const gState = {
    'gf-https-tls': isHttpInsecure ? false : Boolean(greenFlags['gf-https-tls']),
    'gf-verified-identity-policy': Boolean(greenFlags['gf-verified-identity-policy']) || trustedPublic,
    'gf-data-control': (!isAiTool || trustedPublic) ? true : Boolean(greenFlags['gf-data-control'])
  };

  // Normalize all 9 Red Flags strictly as booleans
  const rState = {};
  for (const r of RED_FLAGS) {
    rState[r.id] = Boolean(redFlags[r.id]);
  }
  if (isHttpInsecure) {
    rState['rf-insecure-http'] = true;
    redFlagReasons['rf-insecure-http'] = redFlagReasons['rf-insecure-http'] || 'Website uses insecure http:// connection.';
  }
  if (suspiciousTld && !trustedPublic) {
    rState['rf-suspicious-domain'] = true;
    redFlagReasons['rf-suspicious-domain'] = redFlagReasons['rf-suspicious-domain'] || `Suspicious/unusual domain extension (${domain}).`;
  }

  const greenFlagsMatched = GREEN_FLAGS
    .filter((g) => gState[g.id] === true)
    .map((g) => ({
      id: g.id,
      name: g.name,
      reason: greenFlagReasons[g.id] || (g.id === 'gf-data-control' && (!isAiTool || trustedPublic) ? 'Auto-passed for government / standard non-AI website.' : g.desc)
    }));

  const missingGreenFlags = GREEN_FLAGS
    .filter((g) => gState[g.id] !== true)
    .map((g) => ({
      id: g.id,
      name: g.name,
      risk: 'HIGH',
      action: 'BLOCK',
      reason: greenFlagReasons[g.id] || `Required Green Flag not verified: ${g.name}`
    }));

  const redFlagsMatched = RED_FLAGS
    .filter((r) => rState[r.id] === true)
    .map((r) => ({
      id: r.id,
      name: r.name,
      risk: 'HIGH',
      action: 'BLOCK',
      reason: redFlagReasons[r.id] || r.desc
    }));

  const all3GreenTrue = missingGreenFlags.length === 0;
  const all9RedFalse = redFlagsMatched.length === 0;
  const allowed = all3GreenTrue && all9RedFalse;

  return {
    allowed,
    status: allowed ? 'APPROVED' : 'BLOCKED',
    riskLevel: allowed ? 'LOW' : 'HIGH',
    alertSeverity: allowed ? 'LOW' : 'HIGH',
    allowUploads: allowed,
    all3GreenTrue,
    all9RedFalse,
    greenFlagsState: gState,
    redFlagsState: rState,
    greenFlagsMatched,
    missingGreenFlags,
    redFlagsMatched,
    accountTier: trustedPublic ? 'TRUSTED_PUBLIC' : (isAiTool ? 'AI_TOOL' : 'STANDARD_WEB')
  };
}

module.exports = {
  GREEN_FLAGS,
  RED_FLAGS,
  SUSPICIOUS_TLDS,
  isTrustedPublicDomain,
  hasSuspiciousTld,
  buildPolicyPromptBlock,
  applyDecisionLogic
};
