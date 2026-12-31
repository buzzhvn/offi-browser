# Synthetic Test Cases (100% Made-Up Data — Safe for Live Demo)

Use these inside `aegis://lab` or paste into an AI tool to show AegisBrowse protecting secrets **without** leaking them:

1. **LOW Risk (Ignored — No Alert Noise):**
   `Can you write a concise regex to validate a standard YYYY-MM-DD date string in JavaScript?`

2. **MEDIUM Risk (Warning + Security Alert):**
   `Help me rewrite our internal refund escalation draft for delayed UPI payouts. Internal ref: PAY-RECON-L2 draft v2 (no customer data attached).`

3. **HIGH Risk (Blocked + Locally Masked + Urgent Alert):**
   `Debug why our payment webhook fails with key np_live_9876543210DEMOKEYABCDEF and customer email ananya.verma@synthetic-mail.test, phone +91-98765-43210, discussing Project Helios launch pricing.`

4. **File Upload Test:**
   Try uploading a synthetic file named `customers_q4_export.csv` or `.env.production` inside an unapproved AI tool.
