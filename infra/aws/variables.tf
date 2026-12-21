variable "region" {
  description = "AWS region. D-35: Mumbai, so personal data stays in India."
  type        = string
  default     = "ap-south-1"
  validation {
    condition     = var.region == "ap-south-1"
    error_message = "D-35 places ACUBE HRMS in ap-south-1 (Mumbai) only."
  }
}

variable "environment" {
  description = "staging or production. Staging never holds production personal data."
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment is staging or production."
  }
}

variable "domain_name" {
  description = "The web app's host name, for example hrms.example.in (owner's choice)."
  type        = string
}

variable "certificate_arn" {
  description = "ACM certificate for domain_name in ap-south-1, issued and DNS-validated by the operator."
  type        = string
}

variable "email_domain" {
  description = "The domain SES sends from; its DKIM, SPF and DMARC records are the operator's DNS (runbook step 6)."
  type        = string
}

variable "postgres_engine_version" {
  description = "RDS PostgreSQL version. Development and tests run 19; D-35: use 19 when RDS offers it, otherwise 18 after the suites pass on 18."
  type        = string
  default     = "18"
}

variable "db_instance_class" {
  description = "RDS instance class. A DEFAULT sized for the first companies; review against the cost estimate."
  type        = string
  default     = "db.t4g.medium"
}

variable "db_allocated_storage_gb" {
  type    = number
  default = 50
}

variable "backup_retention_days" {
  description = "RDS automated backups and point-in-time recovery window (NFR-005: RPO 15 minutes)."
  type        = number
  default     = 14
}

variable "image_tag" {
  description = "The commit the images were built from (CI tags each image with it)."
  type        = string
}

variable "api_count" {
  type    = number
  default = 2
}

variable "web_count" {
  type    = number
  default = 2
}

variable "worker_count" {
  description = "Background workers. River coordinates more than one safely."
  type        = number
  default     = 1
}

variable "alarm_email" {
  description = "Where CloudWatch alarms are sent (the operator's on-call address)."
  type        = string
}
