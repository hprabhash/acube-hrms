# AWS cost estimate (rough, to be confirmed)

- **Decision:** D-35 set a rough first budget of about USD 200–300 a month and asked for a detailed estimate before any set-up.
- **Status:** a rough, itemised estimate of the layout in `infra/aws`, from approximate public on-demand prices for `ap-south-1` as known in 2026.
  - **The figures are not quotes.** Prices change and vary by region.
  - Before the owner approves any set-up, re-price every line in the AWS Pricing Calculator for `ap-south-1` and record the result here.

## Production layout as written (monthly, USD, approximate)

| Item | Sizing in `infra/aws` | Approx. per month |
| ---- | --------------------- | ----------------- |
| RDS PostgreSQL | db.t4g.medium, Multi-AZ, 50 GB gp3, 14-day backups | 110–150 |
| NAT gateways | 2 (one per zone), plus light data | 70–90 |
| Fargate tasks | api 2 × (0.5 vCPU, 1 GB), web 2 × (0.5 vCPU, 1 GB), worker 1 × (0.5 vCPU, 1 GB), all ARM; clamav 1 × (1 vCPU, 3 GB) | 80–110 |
| Application Load Balancer | 1, light traffic | 20–25 |
| WAF | 1 web ACL, 1 managed rule group, light traffic | 10–15 |
| CloudWatch | logs (90 days), Container Insights, alarms | 15–30 |
| Secrets Manager | about 16 secrets | 6–8 |
| KMS, S3, SES, ECR | 1 key; a few GB of files; a few thousand emails; images | 5–15 |
| **Total** | | **about 315–440** |

## Against the budget

The layout as written is above D-35's rough USD 200–300. Ways to bring it within, for the owner to choose:

| Change | Saves about | Cost to the design |
| ------ | ----------- | ------------------ |
| One NAT gateway instead of two | 35–45 | Outbound traffic (email, signature updates) stops if that zone fails |
| api and web at 1 task each until load needs 2 | 30–40 | No spare task during a deployment or a task failure (a short outage) |
| RDS single-AZ instead of Multi-AZ | 55–75 | A zone failure means restoring, not failing over (RTO hours, still within NFR-005's 4 hours) |
| Container Insights off, logs kept 30 days | 5–15 | Less detail for troubleshooting |

Staging should run smaller: single-AZ RDS, one NAT, one task each. Expect about USD 120–170 a month for staging; stopping it outside testing saves most of that.

## Not included

- Data transfer beyond light use.
- Reserved-instance or savings-plan discounts, which cut RDS and Fargate by roughly a third for a one-year commitment.
- Taxes.
- AWS support plans.
- The domain and DNS.
