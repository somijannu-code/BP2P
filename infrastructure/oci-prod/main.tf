# =============================================================================
# Bankscart Production Infrastructure as Code (OCI ap-hyderabad-1)
# UNAPPLIED REFERENCE ARCHITECTURE — DO NOT APPLY WITHOUT OWNER APPROVAL.
# Completely isolated from staging (bankscart-staging-vcn) and crm-server.
# =============================================================================

terraform {
  required_version = ">= 1.6.0"
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = ">= 5.0.0"
    }
  }
}

provider "oci" {
  region = var.region
}

resource "oci_identity_compartment" "bankscart_prod" {
  compartment_id = var.tenancy_ocid
  name           = "bankscart-prod"
  description    = "Isolated production compartment for Bankscart P2P platform"
  enable_delete  = false
}

resource "oci_core_vcn" "prod_vcn" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  cidr_blocks    = ["10.20.0.0/16"]
  display_name   = "bankscart-prod-vcn"
  dns_label      = "bankscartprod"
}

resource "oci_core_internet_gateway" "prod_igw" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  vcn_id         = oci_core_vcn.prod_vcn.id
  display_name   = "bankscart-prod-igw"
  enabled        = true
}

resource "oci_core_nat_gateway" "prod_nat" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  vcn_id         = oci_core_vcn.prod_vcn.id
  display_name   = "bankscart-prod-nat"
}

resource "oci_core_route_table" "public_rt" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  vcn_id         = oci_core_vcn.prod_vcn.id
  display_name   = "bankscart-prod-public-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    network_entity_id = oci_core_internet_gateway.prod_igw.id
  }
}

resource "oci_core_route_table" "private_rt" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  vcn_id         = oci_core_vcn.prod_vcn.id
  display_name   = "bankscart-prod-private-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    network_entity_id = oci_core_nat_gateway.prod_nat.id
  }
}

resource "oci_core_network_security_group" "app_nsg" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  vcn_id         = oci_core_vcn.prod_vcn.id
  display_name   = "bankscart-prod-app-nsg"
}

resource "oci_core_network_security_group_security_rule" "https_ingress" {
  network_security_group_id = oci_core_network_security_group.app_nsg.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "0.0.0.0/0"
  source_type               = "CIDR_BLOCK"
  tcp_options {
    destination_port_range {
      min = 443
      max = 443
    }
  }
}

resource "oci_core_network_security_group_security_rule" "admin_ssh_ingress" {
  network_security_group_id = oci_core_network_security_group.app_nsg.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = var.admin_ssh_cidr
  source_type               = "CIDR_BLOCK"
  tcp_options {
    destination_port_range {
      min = 22
      max = 22
    }
  }
}

resource "oci_core_subnet" "public_edge_subnet" {
  compartment_id             = oci_identity_compartment.bankscart_prod.id
  vcn_id                     = oci_core_vcn.prod_vcn.id
  cidr_block                 = "10.20.1.0/24"
  display_name               = "bankscart-prod-edge-subnet"
  dns_label                  = "prodedge"
  route_table_id             = oci_core_route_table.public_rt.id
  prohibit_public_ip_on_vnic = false
}

resource "oci_core_subnet" "private_app_subnet" {
  compartment_id             = oci_identity_compartment.bankscart_prod.id
  vcn_id                     = oci_core_vcn.prod_vcn.id
  cidr_block                 = "10.20.2.0/24"
  display_name               = "bankscart-prod-app-subnet"
  dns_label                  = "prodapp"
  route_table_id             = oci_core_route_table.private_rt.id
  prohibit_public_ip_on_vnic = true
}

resource "oci_core_public_ip" "prod_reserved_ip" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  lifetime       = "RESERVED"
  display_name   = "bankscart-prod-reserved-ip"
}

resource "oci_core_instance" "prod_app" {
  compartment_id      = oci_identity_compartment.bankscart_prod.id
  availability_domain = var.availability_domain
  display_name        = "bankscart-prod-app-01"
  shape               = "VM.Standard.E4.Flex"

  shape_config {
    ocpus         = var.app_ocpus
    memory_in_gbs = var.app_memory_gb
  }

  source_details {
    source_type = "image"
    source_id   = var.oracle_linux_9_image_ocid
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.public_edge_subnet.id
    assign_public_ip = false
    nsg_ids          = [oci_core_network_security_group.app_nsg.id]
    hostname_label   = "bankscart-prod-app-01"
  }

  metadata = {
    ssh_authorized_keys = var.admin_ssh_public_key
  }
}

resource "oci_kms_vault" "prod_vault" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  display_name   = "bankscart-prod-vault"
  vault_type     = "DEFAULT"
}

resource "oci_kms_key" "backup_evidence_key" {
  compartment_id      = oci_identity_compartment.bankscart_prod.id
  display_name        = "bankscart-prod-backup-evidence-key"
  management_endpoint = oci_kms_vault.prod_vault.management_endpoint
  key_shape {
    algorithm = "AES"
    length    = 32
  }
}

resource "oci_objectstorage_bucket" "prod_worm_backups" {
  compartment_id = oci_identity_compartment.bankscart_prod.id
  namespace      = var.object_storage_namespace
  name           = "bankscart-prod-backups-worm"
  access_type    = "NoPublicAccess"
  versioning     = "Enabled"
  kms_key_id     = oci_kms_key.backup_evidence_key.id
}

resource "oci_objectstorage_retention_rule" "prod_worm_retention" {
  bucket       = oci_objectstorage_bucket.prod_worm_backups.name
  namespace    = var.object_storage_namespace
  display_name = "bankscart-prod-30d-worm-lock"

  duration {
    time_amount = 30
    time_unit   = "DAYS"
  }
}

resource "oci_bastion_bastion" "prod_bastion" {
  compartment_id               = oci_identity_compartment.bankscart_prod.id
  bastion_type                 = "STANDARD"
  target_subnet_id             = oci_core_subnet.private_app_subnet.id
  name                         = "bankscart-prod-bastion"
  client_cidr_block_allow_list = [var.admin_ssh_cidr]
}
