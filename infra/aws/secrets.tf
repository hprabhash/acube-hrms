# One Secrets Manager secret per secret setting. Terraform creates the empty secrets only; the
# operator sets each value once (runbook step 7), so no secret ever passes through Terraform state.
locals {
  api_secrets = [
    "ACUBE_DB_APP_URL", "ACUBE_DB_AUTH_URL", "ACUBE_DB_PLATFORM_URL", "ACUBE_DB_MAILER_URL",
    "ACUBE_CSRF_KEY_HEX", "ACUBE_RATE_LIMIT_KEY_HEX", "ACUBE_ASSERTION_KEY_HEX", "ACUBE_FIELD_KEK_HEX",
    "ACUBE_MAILER_PRIVATE_KEY_PEM", "ACUBE_MAILER_PRIVATE_KEY_PASSPHRASE", "ACUBE_SMTP_PASSWORD",
    "ACUBE_SMTP_USERNAME", "ACUBE_OIDC_GOOGLE_CLIENT_SECRET",
  ]
  worker_secrets = ["ACUBE_DB_WORKER_URL", "ACUBE_FIELD_KEK_HEX"]
  all_secrets    = distinct(concat(local.api_secrets, local.worker_secrets))
}

resource "aws_secretsmanager_secret" "setting" {
  for_each                = toset(local.all_secrets)
  name                    = "${local.name}/${each.key}"
  kms_key_id              = aws_kms_key.main.arn
  recovery_window_in_days = 30
}
