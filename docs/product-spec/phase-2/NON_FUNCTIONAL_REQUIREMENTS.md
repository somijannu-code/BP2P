# Non-Functional Requirements & Engineering Targets

**Document Reference:** `docs/product-spec/phase-2/NON_FUNCTIONAL_REQUIREMENTS.md`  
**Classification:** Enterprise Engineering, SRE & Resiliency Specification  
**Governing Standard:** RBI Master Direction on IT Governance, Risk, Controls and Assurance Practices (2023)  
**Design Mandate:** High Availability; Sub-Second Latency; Zero Financial Data Loss (RPO = 0); 100% Audit Traceability

---

## 1. Engineering Targets vs. Regulatory Standards

In fintech architecture, service-level objectives must be divided into:
1. **Statutory Mandates:** Legal constraints explicitly enforced by RBI (e.g., Disaster Recovery drills, data retention periods, audit trails).
2. **Internal Engineering Targets:** Performance and scalability objectives designed by the engineering team to deliver a premium customer experience under expected market load.

---

## 2. Comprehensive Non-Functional Requirements Matrix

| Dimension | Engineering Metric / Target | Basis / Workload Assumption | Statutory Baseline vs. Engineering Objective |
|:---|:---|:---|:---:|
| **Availability** | **99.95% Uptime** (excl. scheduled maintenance) | Multi-AZ deployment across Mumbai cloud zones | Engineering Target |
| **API Latency (P95)** | **< 200 ms** for cached reads<br/>**< 500 ms** for core financial mutations | Peak load assumption: 500 requests/sec | Engineering Target |
| **Marketplace Match Time**| **< 1.0 second** to generate basket recommendation | Allocation pool size: 10,000 active loans | Engineering Target |
| **Financial Integrity** | **Zero Precision Drift** (Paise minor units)<br/>**Strict Double-Entry Ledger** | ACID transactions; immutable general ledger | Statutory & Financial Invariant |
| **Idempotency** | **100% Exactly-Once Execution** | Distributed locking on `X-Idempotency-Key` | Statutory & Financial Invariant |
| **Recovery Point Objective (RPO)**| **RPO = 0** for general ledger & transactions<br/>**RPO < 15 minutes** for non-financial state | Synchronous multi-AZ WAL replication (PostgreSQL) | Statutory Requirement (RBI IT 2023) |
| **Recovery Time Objective (RTO)**| **RTO < 4 Hours** for full disaster recovery failover | Automated Infrastructure-as-Code failover | Statutory Requirement (RBI IT 2023) |
| **Data Retention** | **7 Years** minimum retention for all loan records, ledger journals, and eSign packets | Statutory requirement under PMLA and RBI Directions | Statutory Requirement (PMLA / RBI) |
| **Accessibility** | **WCAG 2.1 Level AA Compliance** | Responsive Web & Mobile for all Indian demographics | Engineering Target / Fair Practices |
| **Audit Traceability** | **100% Immutable Append-Only Logs** | WORM object storage; hash-chained events | Statutory Requirement (RBI IT 2023) |
| **Disaster Recovery Drills** | **Bi-Annual Live DR Failover Drill** | Simulation of primary data center disruption | Statutory Requirement (RBI IT 2023) |

---

## 3. Workload Assumptions & Capacity Planning

The initial production architecture is sized to support the following business scale during Year 1–2 of operations:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       YEAR 1 PRODUCTION SCALE TARGETS                       │
├─────────────────────────────────────────┬───────────────────────────────────┤
│ Active Registered Lenders               │ 50,000 participants               │
│ Monthly Active Borrowers                │ 20,000 applicants                 │
│ Active Disbursed Loans in Portfolio     │ 15,000 loans                      │
│ Daily Financial Inflow / Outflow Volume │ ₹5,00,00,000 (₹5 Crore)           │
│ Peak Web API Request Volume             │ 500 requests / second             │
│ Batch Presentation Volume (Daily EMI)   │ 15,000 NACH records / 30 minutes  │
│ Monthly Credit Bureau Export Volume     │ 25,000 tradeline records          │
└─────────────────────────────────────────┴───────────────────────────────────┘
```

---

## 4. Scalability & Architectural Elasticity

1. **Horizontal Scaling of Stateless Tiers:**
   - Next.js Web Presentation Tier and P2P Orchestration Gateway run as containerized micro-tasks behind an Application Load Balancer (ALB).
   - Auto-scaling policies scale out dynamically when CPU utilization exceeds 65% or active connection pools hit 70% capacity.
2. **Database Read/Write Splitting:**
   - PostgreSQL 16 primary instance handles all write mutations (loan allocations, disbursements, repayments).
   - Read replicas handle heavy queries: marketplace filtering, borrower search, analytics, and admin audit dashboards.
3. **Queue-Based Asynchronous Decoupling:**
   - Background tasks (Bureau API queries, SMS/Email dispatches, PDF generation, NACH presentation file generation) are offloaded to **BullMQ** workers backed by Redis.
   - Core API threads return sub-200ms responses without blocking on third-party vendor latencies.

---

## 5. Business Continuity, Backup & Disaster Recovery (BCP/DR)

In strict adherence to the **RBI Master Direction on IT Governance, Risk, Controls and Assurance Practices (2023)**:

### 5.1 Redundancy Topology
- **Primary Data Center (DC):** AWS Asia Pacific (Mumbai) `ap-south-1a` and `ap-south-1b`.
- **Disaster Recovery Site (DR):** Geographically isolated secondary Indian region: AWS Asia Pacific (Hyderabad) `ap-south-2`.
- **Replication Strategy:**
  - PostgreSQL database: Asynchronous streaming replication to Hyderabad DR region with continuous WAL archiving to S3.
  - S3 Object Storage: Cross-region replication (CRR) to secondary bucket with versioning and object lock enabled.

### 5.2 Backup Schedule & Retention
- **Continuous Backups:** PostgreSQL Write-Ahead Logs (WAL) archived every 5 minutes.
- **Daily Snapshot:** Automated full database snapshot executed at 02:00 IST every night; retained for 30 days.
- **Monthly Archival Snapshot:** Retained in cold storage (AWS S3 Glacier Flexible Retrieval) for 7 years.
- **Backup Verification:** Automated weekly restore test into an isolated staging environment verifying database consistency and checksum integrity.

### 5.3 Disaster Recovery Drills
- Conducted at least **twice annually** under the supervision of the Chief Information Security Officer (CISO).
- Simulates sudden primary DC failure; verifies that DNS failover, database promotion, and application routing complete within the statutory **RTO of < 4 hours** with **zero data loss for completed financial transactions**.

---

## 6. Observability, Telemetry & Incident Management

1. **Distributed Tracing & Metrics:**
   - Full OpenTelemetry auto-instrumentation across frontend, gateway, and core banking.
   - Prometheus metrics exporter scraping business KPIs: Active Unallocated Escrow Float, Delinquent Loan Count, P2P Matching Latency, and Failed Webhook Counts.
2. **Centralized Structured Logging:**
   - All logs formatted in structured JSON containing `timestamp`, `service`, `correlation_id`, `actor_id`, and `level`.
   - Sensitive PII (Aadhaar, PAN, passwords) automatically masked before log output.
3. **Incident Response Severity Matrix:**
   - **SEV-0 (Critical):** Escrow reconciliation break, core banking outage, or suspected data breach. Immediate page to CTO/CISO; resolution SLA < 1 hour.
   - **SEV-1 (High):** Marketplace matching degraded, third-party KYC or eSign down. Response SLA < 2 hours.
   - **SEV-2 (Medium):** Admin dashboard latency, non-critical reporting delay. Response SLA < 8 hours.
