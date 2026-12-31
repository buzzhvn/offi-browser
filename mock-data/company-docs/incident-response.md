# Novapay Technologies — Incident Response & Secret Handling (SYNTHETIC)

**Document ID:** SEC-IR-2026-02  
**Classification:** Internal Synthetic Demo Document

## What to Do If a Secret Is Accidentally Exposed
1. **Do not panic or delete logs.** Local DLP inside AegisBrowse masks detected secrets before alerting.
2. **Rotate immediately:** If a real API key (in production) is pasted into an external tool, revoke it from the Cloud Console within 15 minutes and generate a replacement key.
3. **Notify Security:** Open an internal ticket referencing the Alert ID shown in the Security Dashboard (`#ALT-xxxx`). Do **not** email or Slack the raw key.
4. **Post-Incident Review:** Within 24 hours, update the Company Rule Book if a new unapproved AI tool was involved.

## Internal Security Contacts (Synthetic)
- SecOps Hotline: `secops@novapay-demo.local`
- Compliance Lead: Priya Nair (synthetic persona)
- Engineering On-Call: Rotate weekly via internal portal `aegis://home`
