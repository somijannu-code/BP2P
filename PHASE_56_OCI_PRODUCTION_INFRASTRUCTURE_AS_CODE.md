# PHASE 56 — OCI PRODUCTION INFRASTRUCTURE AS CODE

**IaC Directory:** [infrastructure/oci-prod/](file:///Users/apple/Downloads/lendenclub-p2p-platform/infrastructure/oci-prod/main.tf)  
**Apply State:** **UNAPPLIED** (Prepared for owner review; zero paid resources created)

---

## 1. Defined Resources (`main.tf`, `variables.tf`, `outputs.tf`, `terraform.tfvars.example`)

- **Isolation:** Dedicated `bankscart-prod` compartment (`oci_identity_compartment.bankscart_prod`) and `bankscart-prod-vcn` (`10.20.0.0/16`) with public edge subnet (`10.20.1.0/24`) and private app subnet (`10.20.2.0/24`). Never shares `subnet-crm-server` or staging Neon DB.
- **Compute & Network:** `VM.Standard.E4.Flex` (`2` OCPUs / `4` GiB RAM), `oci_core_public_ip.prod_reserved_ip` (`RESERVED`), NSG allowing TCP `443` (`0.0.0.0/0`) and TCP `22` (`var.admin_ssh_cidr` only).
- **Security & Storage:** `oci_kms_vault` + `oci_kms_key` (AES-256), `oci_objectstorage_bucket` (`NoPublicAccess`, versioned, KMS-encrypted) + 30-day `oci_objectstorage_retention_rule`, and `oci_bastion_bastion` targeting the private subnet.
- **External Dependencies (Variables / Secrets):** Production PostgreSQL 16 (`PROD_DATABASE_URL` with `sslmode=verify-full`), dedicated TLS Redis, DNS (`app.bankscart.in`), and TLS 1.2/1.3 Nginx/LB termination.

*Note:* `terraform` binary is not installed in the local macOS environment; review & `terraform plan` should run in CI or owner workstation once approved.
