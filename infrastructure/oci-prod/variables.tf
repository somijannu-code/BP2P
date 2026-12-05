variable "tenancy_ocid" {
  type        = string
  description = "OCI tenancy OCID"
}

variable "region" {
  type    = string
  default = "ap-hyderabad-1"
}

variable "availability_domain" {
  type        = string
  description = "OCI availability domain (e.g. rBvc:AP-HYDERABAD-1-AD-1)"
}

variable "oracle_linux_9_image_ocid" {
  type        = string
  description = "Oracle Linux 9.x platform image OCID in ap-hyderabad-1"
}

variable "object_storage_namespace" {
  type        = string
  description = "OCI Object Storage namespace"
}

variable "app_ocpus" {
  type    = number
  default = 2
}

variable "app_memory_gb" {
  type    = number
  default = 4
}

variable "admin_ssh_cidr" {
  type        = string
  description = "Verified static admin/VPN CIDR (never 0.0.0.0/0)"
}

variable "admin_ssh_public_key" {
  type        = string
  description = "Admin ED25519 SSH public key"
}

variable "main_domain" {
  type    = string
  default = "app.bankscart.in"
}

variable "pg_admin_username" {
  type    = string
  default = "bankscart_pg_admin"
}

variable "pg_admin_secret_ocid" {
  type        = string
  description = "OCI Vault Secret OCID for production PostgreSQL 16 admin password"
}
