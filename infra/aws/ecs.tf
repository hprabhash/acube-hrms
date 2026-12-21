resource "aws_ecr_repository" "image" {
  for_each             = toset(["web", "api", "migrate", "clamav"])
  name                 = "${local.name}/${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = aws_kms_key.main.arn
  }
}

resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

# Private DNS for the API and ClamAV: api.<name>.internal and clamav.<name>.internal.
resource "aws_service_discovery_private_dns_namespace" "internal" {
  name = "${local.name}.internal"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "svc" {
  for_each = toset(["api", "clamav"])
  name     = each.key
  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.internal.id
    dns_records {
      type = "A"
      ttl  = 10
    }
  }
  health_check_custom_config {
    failure_threshold = 1
  }
}

data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# The execution role pulls images, writes logs and reads the secrets into the containers.
resource "aws_iam_role" "execution" {
  name               = "${local.name}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "execution_secrets" {
  name = "read-settings"
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [for s in aws_secretsmanager_secret.setting : s.arn] },
      { Effect = "Allow", Action = ["kms:Decrypt"], Resource = [aws_kms_key.main.arn] },
    ]
  })
}

# The API and the worker read and write uploaded files; nothing else.
resource "aws_iam_role" "app" {
  name               = "${local.name}-app"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy" "app_files" {
  name = "files"
  role = aws_iam_role.app.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.files.arn}/*" },
      { Effect = "Allow", Action = ["s3:ListBucket"], Resource = aws_s3_bucket.files.arn },
      { Effect = "Allow", Action = ["kms:Decrypt", "kms:GenerateDataKey"], Resource = [aws_kms_key.main.arn] },
    ]
  })
}

resource "aws_iam_role" "plain" {
  name               = "${local.name}-plain"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

locals {
  registry = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${var.region}.amazonaws.com"
  common_env = [
    { name = "ACUBE_ENV", value = "production" },
    { name = "ACUBE_PUBLIC_ORIGIN", value = "https://${var.domain_name}" },
    { name = "ACUBE_STORAGE_PROVIDER", value = "s3" },
    { name = "ACUBE_S3_BUCKET", value = aws_s3_bucket.files.bucket },
    { name = "ACUBE_S3_REGION", value = var.region },
    { name = "ACUBE_CLAMAV_ADDR", value = "clamav.${local.name}.internal:3310" },
  ]
  api_env = concat(local.common_env, [
    { name = "ACUBE_HTTP_ADDR", value = ":8080" },
    { name = "ACUBE_TRUSTED_PROXY_CIDRS", value = aws_vpc.main.cidr_block },
    { name = "ACUBE_EMAIL_PROVIDER", value = "smtp" },
    { name = "ACUBE_SMTP_HOST", value = "email-smtp.${var.region}.amazonaws.com" },
    { name = "ACUBE_SMTP_PORT", value = "587" },
    { name = "ACUBE_SMTP_TLS", value = "starttls" },
    { name = "ACUBE_SMTP_FROM", value = "no-reply@${var.email_domain}" },
    { name = "ACUBE_SMTP_FROM_DOMAINS", value = var.email_domain },
  ])
  log = { for k, g in aws_cloudwatch_log_group.service : k => {
    logDriver = "awslogs"
    options   = { "awslogs-group" = g.name, "awslogs-region" = var.region, "awslogs-stream-prefix" = k }
  } }
  hardened = {
    readonlyRootFilesystem = true
    user                   = "65532:65532"
    linuxParameters        = { initProcessEnabled = true }
  }
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.app.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([merge(local.hardened, {
    name             = "api"
    image            = "${local.registry}/${local.name}/api:${var.image_tag}"
    essential        = true
    portMappings     = [{ containerPort = 8080, protocol = "tcp" }]
    environment      = local.api_env
    secrets          = [for k in local.api_secrets : { name = k, valueFrom = aws_secretsmanager_secret.setting[k].arn }]
    logConfiguration = local.log["api"]
  })])
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${local.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.app.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([merge(local.hardened, {
    name             = "worker"
    image            = "${local.registry}/${local.name}/api:${var.image_tag}"
    command          = ["worker"]
    essential        = true
    environment      = local.common_env
    secrets          = [for k in local.worker_secrets : { name = k, valueFrom = aws_secretsmanager_secret.setting[k].arn }]
    logConfiguration = local.log["worker"]
  })])
}

resource "aws_ecs_task_definition" "web" {
  family                   = "${local.name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.plain.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([merge(local.hardened, {
    name         = "web"
    image        = "${local.registry}/${local.name}/web:${var.image_tag}"
    essential    = true
    portMappings = [{ containerPort = 3000, protocol = "tcp" }]
    environment = [
      { name = "ACUBE_API_INTERNAL_URL", value = "http://api.${local.name}.internal:8080" },
      { name = "NODE_ENV", value = "production" },
      # The browser uploads straight to the bucket: its origin joins the page's CSP (Z-57).
      { name = "ACUBE_STORAGE_ORIGIN", value = "https://${aws_s3_bucket.files.bucket}.s3.${var.region}.amazonaws.com" },
    ]
    readonlyRootFilesystem = false # Next.js writes its cache under .next
    logConfiguration       = local.log["web"]
  })])
}

resource "aws_ecs_task_definition" "clamav" {
  family                   = "${local.name}-clamav"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 1024
  memory                   = 3072 # clamd holds the signature database in memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.plain.arn
  runtime_platform {
    cpu_architecture        = "X86_64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([{
    name             = "clamav"
    image            = "${local.registry}/${local.name}/clamav:${var.image_tag}"
    essential        = true
    portMappings     = [{ containerPort = 3310, protocol = "tcp" }]
    logConfiguration = local.log["clamav"]
  }])
}

# The migration step: a one-off task the operator runs before each deploy (runbook step 8).
resource "aws_ecs_task_definition" "migrate" {
  family                   = "${local.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.plain.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([merge(local.hardened, {
    name             = "migrate"
    image            = "${local.registry}/${local.name}/migrate:${var.image_tag}"
    essential        = true
    secrets          = [{ name = "GOOSE_DBSTRING", valueFrom = aws_secretsmanager_secret.owner_url.arn }]
    logConfiguration = local.log["worker"]
  })])
}

resource "aws_secretsmanager_secret" "owner_url" {
  name                    = "${local.name}/ACUBE_DB_OWNER_URL"
  kms_key_id              = aws_kms_key.main.arn
  recovery_window_in_days = 30
}

resource "aws_iam_role_policy" "execution_owner_url" {
  name = "read-owner-url"
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [aws_secretsmanager_secret.owner_url.arn] }]
  })
}

locals {
  services = {
    api    = { task = aws_ecs_task_definition.api.arn, count = var.api_count, sg = aws_security_group.api.id, discovery = "api" }
    worker = { task = aws_ecs_task_definition.worker.arn, count = var.worker_count, sg = aws_security_group.worker.id, discovery = null }
    clamav = { task = aws_ecs_task_definition.clamav.arn, count = 1, sg = aws_security_group.clamav.id, discovery = "clamav" }
  }
}

resource "aws_ecs_service" "internal" {
  for_each               = local.services
  name                   = each.key
  cluster                = aws_ecs_cluster.main.id
  task_definition        = each.value.task
  desired_count          = each.value.count
  launch_type            = "FARGATE"
  enable_execute_command = false
  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [each.value.sg]
    assign_public_ip = false
  }
  dynamic "service_registries" {
    for_each = each.value.discovery == null ? [] : [each.value.discovery]
    content {
      registry_arn = aws_service_discovery_service.svc[service_registries.value].arn
    }
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
}

resource "aws_ecs_service" "web" {
  name            = "web"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.web.arn
  desired_count   = var.web_count
  launch_type     = "FARGATE"
  network_configuration {
    subnets          = aws_subnet.private[*].id
    security_groups  = [aws_security_group.web.id]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.web.arn
    container_name   = "web"
    container_port   = 3000
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  depends_on = [aws_lb_listener.https]
}
