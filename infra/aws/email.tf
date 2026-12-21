# SES in Mumbai (D-35). The API sends through SES's SMTP interface with the existing SMTP sender
# (ACUBE_EMAIL_PROVIDER=smtp); the SMTP user and password are an IAM user's SES SMTP credentials,
# kept in Secrets Manager. A new SES account starts in the sandbox: the operator asks AWS for
# production access before go-live (runbook step 6).
resource "aws_sesv2_email_identity" "sender" {
  email_identity = var.email_domain
  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }
}

resource "aws_sesv2_configuration_set" "main" {
  configuration_set_name = local.name
  delivery_options {
    tls_policy = "REQUIRE"
  }
  reputation_options {
    reputation_metrics_enabled = true
  }
  suppression_options {
    suppressed_reasons = ["BOUNCE", "COMPLAINT"]
  }
}

resource "aws_iam_user" "smtp" {
  name = "${local.name}-ses-smtp"
}

resource "aws_iam_user_policy" "smtp" {
  name = "send-only"
  user = aws_iam_user.smtp.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = ["ses:SendRawEmail"]
      Resource  = "*"
      Condition = { StringLike = { "ses:FromAddress" = "*@${var.email_domain}" } }
    }]
  })
}
