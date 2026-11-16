# Known Limitations & Phase 6 Integration Boundaries

**Phase:** 5 (Institutional Integrations Foundation)  
**Status:** Pre-Disbursement Lock (Sandbox Simulation Mode)  

---

## 1. Scope Boundaries & What Is Intentionally Not in Phase 5

1. **No Live Monetary Fund Movements:**
   - In accordance with the Phase 5 mandate, all transfers, disbursals, collections, and Fineract journal postings run strictly under the central fail-closed financial execution gate.
   - Live API keys for ICICI Bank Host-to-Host (H2H) banking, NeSL production endpoints, and NPCI NACH clearing switches are intentionally not connected until Phase 6 formal sign-off.
2. **Synthetic Bureau Profiles:**
   - CIBIL, Equifax, and Experian scores are generated via realistic deterministic sandbox profiles rather than live bureau inquiries.
3. **Simulated NetBanking Mandates:**
   - The eNACH mandate authentication utilizes a high-fidelity simulator returning valid UMRNs without redirecting through live bank netbanking portals.
4. **FMPP Status:**
   - Fractional Marginal Peer Pool (FMPP) and automated portfolio pooling are permanently deactivated in active navigation and customer views, preserving Model A manual discovery compliance.
