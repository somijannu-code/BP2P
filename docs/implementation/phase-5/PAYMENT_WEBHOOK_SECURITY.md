# Payment Webhook Security & Replay Prevention

**Module:** `src/lib/repayment/webhook.ts`  
**Table:** `payment_webhooks`  
**Security Standard:** HMAC-SHA256, Constant-Time Verification & Timestamp Drift Gates  

---

## 1. Webhook Attack Vectors & Defenses

Payment webhooks originate from external payment gateways (e.g. Razorpay, Cashfree, Setu BBPS) and NPCI sponsor banks. They notify the platform of asynchronous payment clearing, debit success, and bounces.

Because webhooks execute financial state changes, they present critical attack surfaces:
1. **Payload Forgery (Man-in-the-Middle):** Attacker synthesizes a fake successful debit notification.
   - *Defense:* Mandatory cryptographic HMAC-SHA256 signature verification over `timestamp.payload` using a high-entropy secret.
   - *Timing Attacks:* Signatures are compared using Node.js `crypto.timingSafeEqual` to prevent timing-based byte extraction.
2. **Replay Attacks:** Attacker intercepts a valid previous successful webhook and replays it to double-credit repayments.
   - *Defense 1:* Timestamp freshness gate rejecting any webhook whose timestamp drifts more than 5 minutes ($300\text{ seconds}$) from the current system time.
   - *Defense 2:* SHA-256 digest of `signature.payload` persisted in `payment_webhooks.webhook_uuid` as a unique primary key. Duplicate deliveries return an idempotent `DUPLICATE` response without re-executing business logic.
3. **Database Race Conditions:** Concurrent identical callbacks arriving simultaneously.
   - *Defense:* Database unique constraints and transactional row locking on `payment_webhooks` and `repayment_schedules`.

---

## 2. Event Sourcing & Transactional Outbox Queuing

Upon successful verification and settlement of a repayment webhook:
1. The installment status in `repayment_schedules` transitions to `PAID`.
2. Actual realized principal and interest amounts are updated.
3. An event `REPAYMENT_COLLECTED` is atomically appended to `transactional_outbox` in the same database transaction, ensuring guaranteed eventual consistency with Apache Fineract core banking.
