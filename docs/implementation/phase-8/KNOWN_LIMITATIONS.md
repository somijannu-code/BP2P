# KNOWN LIMITATIONS & TECHNICAL DEBT REGISTER

**Project:** LenDenClub — Institutional Indian P2P Lending Platform  
**Repository:** `lendenclub-p2p-platform`  
**Phase:** Phase 8 — End-to-End Platform Integration & Workflow Validation  
**Operating Model:** Model A — Manual Marketplace & Explicit Individual Lender Selection  
**Execution Environment:** Google Antigravity Local Development Sandbox  
**Scope:** Architectural Integrity, Sandbox Boundaries & Production Evolution Path

---

## 1. Executive Summary

This document provides a transparent and exhaustive accounting of the architectural limitations, technical debt, and sandbox simplifications currently present in the LenDenClub local development repository.

Identifying these limitations ensures that engineers, auditors, and stakeholders have an accurate baseline for planning production infrastructure hardening without misrepresenting sandbox-tested modules as production-deployed infrastructure.

---

## 2. Technical Limitations & Sandbox Simplifications

### 2.1 Database & Persistence Layer (PGlite vs High-Availability Cluster)
- **Current State:** The local development sandbox and automated test suite utilize `PGlite` (WebAssembly/in-memory PostgreSQL 16) and local SQLite instances.
- **Limitation:** In-memory instances do not provide distributed transactions, multi-AZ high-availability, write read-replicas, point-in-time recovery (PITR), or connection pooling across horizontally scaled stateless web pods.
- **Production Path:** Migrate to managed PostgreSQL (e.g., AWS RDS Aurora PostgreSQL or Google Cloud SQL) with PgBouncer connection pooling and cross-region automated backup replicas.

### 2.2 Core Banking Engine (In-Process GL vs Distributed Apache Fineract 1.10)
- **Current State:** General ledger accounting is implemented using an in-process TypeScript double-entry engine adhering to Fineract 1.10 schema conventions and transaction outbox tables.
- **Limitation:** The current engine runs within the Next.js process family. While mathematically sound (0 paise drift), it lacks the comprehensive multi-currency, multi-branch, and deposit-taking modules of a standalone Apache Fineract cluster.
- **Production Path:** Deploy a dedicated multi-node Apache Fineract 1.10 cluster on Kubernetes, consuming events from the `fineract_outbox_events` table via Kafka or Amazon SQS.

### 2.3 External Registry & Bank Gateway Mocks
- **Current State:** Providers for PAN (NSDL), Bank Penny-Drop (NPCI), Bureau (CIBIL), and Aadhaar (Digilocker) use deterministic internal mock engines.
- **Limitation:** The mocks return immediate synthetic success/failure responses. They do not simulate external network latency (1.5s - 5s), rate limiting (HTTP 429), gateway maintenance windows, or asynchronous webhook retries.
- **Production Path:** Wrap external integrations in robust resilience layers with exponential backoff retries, circuit breakers (e.g., Opossum), and dead-letter queues.

### 2.4 Asynchronous Background Job Scheduling
- **Current State:** Periodic amortisation runs, daily interest accruals, delinquency status classification, and 5-way reconciliation are currently triggered via test invocations or API calls.
- **Limitation:** No production background daemon or cron scheduler (such as Redis BullMQ, Celery, or Temporal) is currently active in the background.
- **Production Path:** Implement Temporal.io or BullMQ workers to orchestrate resilient, durable workflows for daily end-of-day (EOD) financial processing.

### 2.5 Cryptographic Document Signatures (SHA-256 vs Statutory PKI DSC)
- **Current State:** The loan settlement No Objection Certificate (NOC) and lender consent records store SHA-256 cryptographic hashes.
- **Limitation:** While SHA-256 provides internal mathematical tamper-evidence, it does not constitute a legally valid Digital Signature Certificate (DSC) under Section 10A of the Information Technology Act, 2000 or an Aadhaar e-Sign executed through an authorized Certifying Authority (CA) such as eMudhra or NSDL.
- **Production Path:** Integrate an authorized Indian Certifying Authority (ESP - e-Sign Service Provider) to append legally binding Class 3 X.509 PKI signatures to issued NOCs and loan agreements.

### 2.6 Edge Security, DDoS & Rate Limiting
- **Current State:** RBAC, CSRF, and input validation are implemented in Next.js middleware and route handlers.
- **Limitation:** In-process rate limiting does not defend against distributed denial-of-service (DDoS) attacks, brute-force credential stuffing, or network-level IP spoofing across clusters.
- **Production Path:** Place the application behind an enterprise edge Web Application Firewall (WAF) such as Cloudflare Enterprise or AWS CloudFront/WAF with geo-blocking, TLS 1.3 termination, and Bot Management rules.

---

## 3. Technical Debt Management Summary

All architectural patterns implemented in Phase 8 (integer paise arithmetic, dual-entry general ledger, server-side RBAC, maker-checker segregation, and deterministic audit trails) were designed with zero impedance mismatch to production standards. Transitioning to production requires external plumbing and infrastructure provisioning rather than domain redesign.
