# Novapay Technologies — UPI Refund & Dispute SOP (SYNTHETIC)

**Document ID:** SOP-OPS-2026-11  
**Classification:** Internal Synthetic Demo Document

## Delayed UPI Transaction Refund Flow
1. **0–24 Hours (Pending Settlement):** Inform the customer that UPI switches allow T+1 business day for automatic reversal. Do not issue manual refunds during this window.
2. **24–72 Hours (Auto-Reconciliation):** Trigger a status inquiry in the Merchant Console using the synthetic UTR reference ID. If `STATUS=FAILED_AT_BENEFICIARY`, initiate auto-refund within 2 hours.
3. **Beyond 72 Hours (Escalation):** Raise a Chargeback Ticket under queue `PAY-RECON-L2`. Attach only the masked transaction ID (last 4 digits) — **never** paste full customer phone numbers, emails, or bank details into external AI tools.

## SLA Commitments
- Standard merchant dispute acknowledgement: **4 business hours**
- High-value transaction escalation (> INR 50,000): **1 hour** (route to Duty Manager)
- Compensation coupon (only if delay exceeds 5 business days): INR 150 credit voucher code `SYNTH-DELAY-150`.
