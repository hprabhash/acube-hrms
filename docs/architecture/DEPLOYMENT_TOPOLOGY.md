# Deployment Topology

- **Date:** 2026-12-05
- **Status:** Accepted by the project owner, 2026-12-05. **Nothing is provisioned. Provider, region and cost need the owner's approval.**
- **Decision:** [ADR-012](../../.project/decisions/ADR-012-deployment-topology.md)

## 1. Proposed production layout

```mermaid
flowchart TB
  subgraph Region[Proposed: AWS Mumbai ap-south-1]
    LB[Load balancer, TLS]
    subgraph Public subnets
      LB
    end
    subgraph Private subnets
      W1[web containers]
      A1[api containers]
      K1[worker containers]
    end
    RDS[(RDS PostgreSQL, multi-AZ)]
    S3[(S3 bucket, private)]
    SM[Secrets manager]
  end
  Users --> LB --> W1 --> A1
  A1 --> RDS
  K1 --> RDS
  A1 --> S3
  K1 --> S3
  K1 --> SES[Email provider]
  A1 --> SM
  K1 --> SM
```

## 2. Environments

| Environment | Purpose                               | Data                                                | Runs on                                                                                                                                                          |
| ----------- | ------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local       | Development                           | Seeded synthetic data                               | No Docker: native PostgreSQL 19 ([LOCAL_DATABASE.md](../development/LOCAL_DATABASE.md)), Go API and Next.js run directly, filesystem storage adapter, email fake |
| CI          | Automated tests                       | Synthetic, created per run                          | GitHub Actions with PostgreSQL 19 installed on the runner                                                                                                        |
| Staging     | Manual testing and approval of slices | Synthetic or masked; never production personal data | Same images and layout as production, smaller                                                                                                                    |
| Production  | Live use                              | Real data                                           | Proposed layout above                                                                                                                                            |

## 3. Release and rollback

1. CI builds images once, tagged with the commit.
2. Migrations run as a separate, authorised step, written as expand and contract (ADR-005).
3. Deploy the API and worker, then the web app.
4. Rollback: redeploy the previous images. The database stays on the new schema, which the previous version supports.
5. Production deploys and production migrations need the owner's explicit authorisation (`prompts/00`). Details in Prompt 13.

## 4. Recovery targets

Proposed in the non-functional requirements: availability 99.5%, RPO 15 minutes, RTO 4 hours. Managed PostgreSQL point-in-time recovery and multi-zone standby meet these. Restores are rehearsed before go-live.

## 5. Decisions needed from the owner

- Hosting provider and account, and monthly budget
- Region, which depends on `BR-DATA-001`
- Email provider account and verified sending domain
- Domain names for the web app
