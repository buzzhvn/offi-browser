# AegisBrowse — AI-Governed Secure Company Browser

**Hack the New Year 2027 · Challenge 2: Shadow AI (Enterprise Governance)**

AegisBrowse is a lightweight Chromium-based enterprise workspace browser built with **Electron**, **Tavily**, and **Nebius AI Token Factory**. It solves the Shadow AI problem **without blocking productivity or spying on employees**.

> **Privacy & Safety First:** 100% synthetic (made-up) data only. All sensitive values (API keys, tokens, emails, phone numbers, payment cards, confidential codenames) are **masked locally** inside the Electron main process **before** any text is sent to Nebius AI or stored in security alerts.

---

## Core Architecture

1. **Tavily — Live Gatekeeper & Auto-Updater (`main/tavily.js`)**
   - When an employee opens an unlisted domain, Tavily automatically researches its privacy policy, data-training terms, and known security risks (`search_depth: "basic"` to stay within free-tier credits).
   - Verdicts are cached in `data/rulebook.json`, dynamically keeping the company tool list updated with zero repeat API cost.
2. **Nebius AI — Company Assistant Sidebar & Smart Risk Tiering (`main/nebius.js`, `main/rag.js`)**
   - **Inbuilt Company AI Sidebar:** Grounded via local zero-dependency RAG over synthetic company docs (`mock-data/company-docs/*.md`) with source citations.
   - **Smart Risk Tiering:** Classifies locally masked events into **LOW** (suppressed silently — no alert fatigue), **MEDIUM** (warning + security alert), or **HIGH** (action blocked locally + redacted alert to Security Team).
3. **Customizable Browser-Level Enterprise Rules (`aegis://rules`)**
   - Manage Allowlists/Blocklists, upload restrictions, custom governance rules (AI and non-AI), and confidential keywords live.
4. **Privacy-First Monitoring (`preload/content-preload.js`)**
   - Regular websites (Wikipedia, GitHub, MDN, etc.) stay in **Privacy Mode · Idle** — zero content inspection.
   - DLP paste and file-upload hooks activate **only** on governed AI tool domains.

---

## Quick Start

1. Open terminal in this folder:
   ```powershell
   npm install
   npm start
   ```
   *(Or double-click `Start-AegisBrowse.bat`.)*

2. **Add API Keys (Optional — works in clearly labeled Demo Fallback mode without keys, switches to LIVE once added):**
   - Option A: Paste keys inside the app via the top-right **Tavily · Nebius ⚙** button → **Save & Go Live** (writes to `.env`).
   - Option B: Edit `.env` directly:
     ```env
     TAVILY_API_KEY=tvly-...
     NEBIUS_API_KEY=...
     NEBIUS_BASE_URL=https://api.tokenfactory.nebius.com/v1
     NEBIUS_MODEL=meta-llama/Meta-Llama-3.1-70B-Instruct
     ```

---

## 3-Minute Judge Demo Flow

1. **Privacy First:** Click **Wikipedia (Private)** → badge stays `Privacy Mode · Idle` (no surveillance).
2. **Tavily Live Gatekeeper:** Click **Poe (Gatekeeper)** or **DeepSeek (Policy Check)** → watch live 4-step Tavily → Nebius → Rule Book auto-update with policy citations.
3. **Productivity Without Shadow AI:** Click **Use Company AI Sidebar Instead** → ask *"What is the delayed UPI refund SOP?"* → instant RAG answer with citations.
4. **Smart Risk Tiering & Zero Secret Leakage:** Open **🧪 Lab** (`aegis://lab`) and run:
   - *Harmless Prompt* → **LOW** (suppressed silently — zero noise!)
   - *Internal Draft* → **MEDIUM** (warning + Security Dashboard alert)
   - *Fake Secret Leak* → **HIGH** (blocked + values masked locally *before* Nebius sees them!)
   - *Sensitive CSV Upload* → **HIGH** (upload blocked instantly)
5. **Security Dashboard & Custom Rules:** Open **🚨 Alerts** (`aegis://admin`) to inspect noise reduction %, redacted alerts, and tool registry; open **📜 Rules** (`aegis://rules`) to add a custom company rule live.

---

## Future Scope (Post-Hackathon)
- Browser-native **agentic AI workflows** operating safely within the Rule Book (human-in-the-loop approvals, scoped tool access, zero secret egress).
- Enterprise SSO, centralized policy sync, and real-time SIEM webhook forwarding (Slack / PagerDuty / Splunk).
