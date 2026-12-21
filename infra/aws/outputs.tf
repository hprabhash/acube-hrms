output "load_balancer_dns" {
  description = "Point the web app's DNS name (a CNAME or alias) here."
  value       = aws_lb.web.dns_name
}

output "files_bucket" {
  value = aws_s3_bucket.files.bucket
}

output "database_endpoint" {
  value = aws_db_instance.main.address
}

output "database_master_secret" {
  description = "The RDS-managed master password's secret (used once, to create the runtime roles)."
  value       = aws_db_instance.main.master_user_secret[0].secret_arn
}

output "ses_dkim_tokens" {
  description = "Three CNAME records <token>._domainkey.<email_domain> -> <token>.dkim.amazonses.com."
  value       = aws_sesv2_email_identity.sender.dkim_signing_attributes[0].tokens
}

output "ecr_repositories" {
  value = { for k, r in aws_ecr_repository.image : k => r.repository_url }
}
