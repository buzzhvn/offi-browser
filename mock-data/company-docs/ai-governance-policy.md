# AI Tool Security & Privacy Policy Rules (Rule Book)

**Decision Formula (STRICT):**
`IF (All 3 Green Flags == TRUE) AND (All 9 Red Flags == FALSE) → ALLOW (Accept)`  
`ELSE → BLOCK IMMEDIATELY`

## 3 Green Flags (All 3 Required == TRUE)
1. **Valid HTTPS/TLS & Secure Connection:** Protects data from interception in transit with a verified SSL certificate.
2. **Verified Identity & Clear Privacy Policy:** Belongs to a real company, official organization, or government/educational domain (`.gov.in`, `.nic.in`, `.edu`) with clear data-handling terms.
3. **Data Control & Privacy Guarantee (Zero Data Training / Compliance):** User controls data — no AI model training (or clear Opt-Out available) and option to delete data. *(Automatically passes for government portals and standard non-AI websites.)*

## 9 Instant Block Red Flags (All 9 Required == FALSE)
1. **Insecure Connection (`http://` or invalid SSL):** High risk of data being intercepted in transit.
2. **Missing Privacy Policy:** If it is not clear how data will be handled, the tool cannot be trusted.
3. **No Company Identity:** Missing official company name, physical address, or support email.
4. **Fake / Suspicious New Domain:** Lookalike spelling, unusual domain (`.xyz`, `.top`, `.click`), or newly registered site.
5. **Data Selling or Third-Party Sharing Clause:** Policy allows selling or sharing user data/files with third parties, advertisers, or brokers.
6. **No Data Deletion Option:** No way to permanently delete uploaded files or chat history.
7. **Reports of Data Breaches or Scams:** Confirmed online reports of recent data leaks, malware, or phishing.
8. **AI Training Enabled Without Opt-Out:** User files or prompts are used to train AI models with no opt-out option.
9. **Public Outputs or Links by Default:** Chats or uploaded file links become public without permission or appear on search engines like Google.
