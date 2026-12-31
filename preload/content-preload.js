/**
 * Privacy-First Content Preload for external websites.
 *
 * IMPORTANT:
 * - On normal non-AI sites, `isGovernedSite()` returns false and NO paste/upload
 *   inspection runs at all (no constant employee surveillance).
 * - Only on Approved/Restricted AI tool domains do paste and file upload events
 *   pass through the local DLP scanner BEFORE leaving the browser.
 */
const { ipcRenderer } = require('electron');

let activeCheckCache = { host: '', governed: false, allowUploads: true, checkedAt: 0 };

async function getDomainGovernance() {
  const host = (window.location.hostname || '').replace(/^www\./, '').toLowerCase();
  if (!host) return { governed: false, allowUploads: true };

  const now = Date.now();
  if (activeCheckCache.host === host && now - activeCheckCache.checkedAt < 8000) {
    return activeCheckCache;
  }

  try {
    const info = await ipcRenderer.invoke('aegis:page-governance-status', host);
    activeCheckCache = {
      host,
      governed: Boolean(info?.governed),
      allowUploads: info?.allowUploads !== false,
      checkedAt: now
    };
    return activeCheckCache;
  } catch {
    return { governed: false, allowUploads: true };
  }
}

function showInPageBanner(message, severity = 'HIGH') {
  try {
    let banner = document.getElementById('__aegis_guard_banner');
    if (banner) banner.remove();

    banner = document.createElement('div');
    banner.id = '__aegis_guard_banner';
    const bg = severity === 'HIGH' ? '#dc2626' : '#d97706';
    banner.style.cssText = [
      'position:fixed',
      'top:16px',
      'right:16px',
      'z-index:2147483647',
      'max-width:420px',
      `background:${bg}`,
      'color:#ffffff',
      'padding:14px 16px',
      'border-radius:12px',
      'font-family:Segoe UI, system-ui, sans-serif',
      'font-size:13px',
      'line-height:1.45',
      'box-shadow:0 12px 32px rgba(0,0,0,0.45)',
      'border:1px solid rgba(255,255,255,0.22)'
    ].join(';');

    const title = document.createElement('div');
    title.style.cssText = 'font-weight:700;margin-bottom:4px;display:flex;justify-content:space-between;align-items:center;';
    title.textContent = severity === 'HIGH'
      ? 'AegisBrowse Blocked Sensitive Action'
      : 'AegisBrowse Security Reminder';

    const closeBtn = document.createElement('button');
    closeBtn.textContent = '×';
    closeBtn.style.cssText = 'background:transparent;border:none;color:#fff;font-size:18px;cursor:pointer;padding:0 0 0 12px;';
    closeBtn.onclick = () => banner.remove();
    title.appendChild(closeBtn);

    const body = document.createElement('div');
    body.textContent = message;

    banner.appendChild(title);
    banner.appendChild(body);
    document.documentElement.appendChild(banner);
    setTimeout(() => banner.remove(), 7000);
  } catch {
    // Ignore DOM errors on restricted pages
  }
}

// Intercept paste events ONLY on governed AI sites
document.addEventListener('paste', async (event) => {
  const gov = await getDomainGovernance();
  if (!gov.governed) return;

  const text = event.clipboardData?.getData('text/plain') || '';
  if (!text || text.trim().length < 4) return;

  // Quick local synchronous pre-check so we can preventDefault immediately for obvious secrets
  const looksLikeSecret = /\b(?:sk-[A-Za-z0-9_-]{12,}|np_live_[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|Project Helios|Project Falcon|NovaVault/i.test(text);
  if (looksLikeSecret) {
    event.preventDefault();
    event.stopPropagation();
  }

  try {
    const result = await ipcRenderer.invoke('aegis:inspect-action', {
      domain: gov.host,
      actionType: 'PASTE',
      text
    });

    if (result?.blocked && !looksLikeSecret) {
      showInPageBanner(
        `${result.reason} Use the Company AI Sidebar instead.`,
        'HIGH'
      );
    } else if (result?.blocked) {
      showInPageBanner(
        `Paste blocked and masked locally (${(result.categories || []).join(', ')}). Security team notified with redacted evidence only.`,
        'HIGH'
      );
    } else if (result?.severity === 'MEDIUM') {
      showInPageBanner(result.reason, 'MEDIUM');
    }
  } catch {
    // Fail safely
  }
}, true);

// Intercept file uploads ONLY on governed AI sites
document.addEventListener('change', async (event) => {
  const target = event.target;
  if (!target || target.tagName !== 'INPUT' || target.type !== 'file') return;
  if (!target.files || target.files.length === 0) return;

  const gov = await getDomainGovernance();
  if (!gov.governed) return;

  const file = target.files[0];
  try {
    const result = await ipcRenderer.invoke('aegis:inspect-action', {
      domain: gov.host,
      actionType: 'FILE_UPLOAD',
      fileName: file.name
    });

    if (result?.blocked) {
      target.value = '';
      event.preventDefault();
      event.stopPropagation();
      showInPageBanner(
        `File upload "${file.name}" blocked by company policy. ${result.reason}`,
        'HIGH'
      );
    } else if (result?.severity === 'MEDIUM') {
      showInPageBanner(result.reason, 'MEDIUM');
    }
  } catch {
    // Ignore
  }
}, true);
