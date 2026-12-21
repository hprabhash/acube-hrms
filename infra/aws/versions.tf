# ACUBE HRMS on AWS Mumbai (ap-south-1), owner decision D-35 (2026-12-20). PREPARED ONLY: nothing
# here has been applied. Applying it creates billable resources and needs the owner's separate,
# explicit go-ahead, an AWS account and an approved budget (D-35). See
# docs/operations/AWS_DEPLOYMENT_RUNBOOK.md.
terraform {
  required_version = ">= 1.9.0, < 2.0.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.80.0, < 7.0.0"
    }
  }
  # State lives in an S3 bucket with locking, created once by hand (runbook step 2); the values are
  # given at `terraform init -backend-config=backend.hcl`, never committed.
  backend "s3" {}
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project     = "acube-hrms"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
