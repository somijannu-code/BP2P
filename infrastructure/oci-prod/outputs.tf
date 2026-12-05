output "prod_compartment_id" {
  value = oci_identity_compartment.bankscart_prod.id
}

output "prod_vcn_id" {
  value = oci_core_vcn.prod_vcn.id
}

output "prod_reserved_ip" {
  value = oci_core_public_ip.prod_reserved_ip.ip_address
}

output "prod_worm_bucket_name" {
  value = oci_objectstorage_bucket.prod_worm_backups.name
}

output "prod_vault_id" {
  value = oci_kms_vault.prod_vault.id
}

output "prod_bastion_id" {
  value = oci_bastion_bastion.prod_bastion.id
}

output "prod_pg16_id" {
  value = oci_psql_db_system.prod_pg16.id
}

output "prod_redis_cluster_id" {
  value = oci_redis_redis_cluster.prod_redis.id
}
