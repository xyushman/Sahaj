# Ops & Infrastructure — Sahaj (Task 6)

## 1. Environments
| Env | Purpose | Notes |
|-----|---------|-------|
| `dev` | per-dev/branch previews | small RDS, mocked LLM option, crawl 50-page subset |
| `staging` | integration, benchmark, load tests | prod-like, full crawl, real Bedrock |
| `prod` | demo/judging | multi-AZ, autoscaling, alarms |
Separate AWS accounts/sandboxes where allowed; otherwise separate VPC + tag-based IAM boundaries. Config via SSM Parameter Store; secrets via Secrets Manager (rotation on); temp credentials only for CI (OIDC role assumption, no long-lived keys).

## 2. AWS layout
- **Edge:** Route 53 → CloudFront (widget JS, config, static admin) → WAF.
- **Compute:** ECS Fargate services — `api` (autoscale 2→20 on CPU 60% + ALB requests/target + active SSE), `worker` (crawler/indexer, scale on SQS depth), `admin-web` (static S3+CloudFront). ALB with health checks, connection draining ≥ 60 s for SSE.
- **Data:** Aurora PostgreSQL (multi-AZ, pgvector), ElastiCache Redis (rate limit, cache, session ctx), S3 (raw snapshots, eval reports; versioned, lifecycle to IA), SQS (+DLQ) for crawl/index jobs, EventBridge Scheduler for daily crawl.
- **AI:** Bedrock (LLM + embeddings + rerank), Transcribe/Polly optional; ChatGPT API for judge only.
- **Network:** private subnets for tasks/DB, VPC endpoints (Bedrock, S3, SQS, Secrets), NAT only for crawl egress (fixed EIPs so AU can allow-list our crawler; custom UA `SahajBot/1.0 (+contact)`).
- **IaC:** AWS CDK (TypeScript) or Terraform using provided templates; one stack per env; drift check in CI.

## 3. CI/CD
GitHub Actions → lint/typecheck/unit → build images (ECR, Trivy scan) → deploy dev → contract tests → **Sahaj-Bench smoke (50 cases)** → deploy staging → full bench + k6 → manual approval → prod (rolling/blue-green via CodeDeploy). Rollback: previous task definition + `index`/`config` pointer flips (documented runbook).

## 4. Observability
- **Logs:** structured JSON (requestId, sessionId-hash, stage timings, verdict); no PII.
- **Metrics (CloudWatch EMF):** QPS, p50/p95/p99 per stage, TTFT, 4xx/5xx, 429s, cache hit-rate, verifier-reject rate, cannot-find rate, handoff rate, Bedrock throttles, token usage, queue depth, crawl freshness lag.
- **Tracing:** OpenTelemetry → X-Ray (one trace across guard→retrieve→LLM→verify).
- **Dashboards:** *Service health*, *Quality (live)*, *Crawl*, *Cost*.
- **Alarms → SNS (email/Slack):** 5xx > 1%, p95 > 6 s, DLQ > 0, crawl not succeeded in 26 h, Bedrock throttling, spend > 80% daily budget, injection-score spike, WAF block spike.
- **Synthetic canary:** every 5 min asks 3 canned questions and checks citations present.

## 5. Cost model & cost per interaction (CPI)
`CPI = Σ(tokens_in×p_in + tokens_out×p_out per model call) + embedding/rerank calls + (infra_monthly / interactions_monthly)`
- Track per message in `messages.est_cost_usd`; dashboard shows CPI by intent, language, cache hit vs miss.
- Levers: semantic cache, small models for guard/intent/verify, prompt compression (top-6 chunks), skip generation for templated intents, incremental embedding on crawl.
- AWS Budgets + Cost Anomaly Detection + per-site-key daily token cap.
- Fill in real $ numbers from the sandbox's Bedrock price list on Day 17; show a table for 10k / 100k / 1M interactions/month.

## 6. Availability & DR
- Multi-AZ everywhere; ≥ 2 tasks per service; health-checked ALB.
- Targets: **RTO 30 min, RPO 15 min**. Aurora PITR + automated snapshots, cross-region snapshot copy; S3 CRR for snapshots; IaC re-deploys stack in secondary region; Route 53 failover record (pilot-light). Quarterly restore drill — for the hackathon, run **one real restore drill** and record the timing.
- Degradation ladder: full answer → search-only → static FAQ page + support contact (CDN-hosted).

## 7. Load & resilience tests to demo
1. k6 ramp to 500 concurrent, 10× spike → show autoscaling + p95.
2. Kill a task mid-stream → client auto-retries; no errors surfaced beyond 1 retry.
3. Throttle Bedrock (fault injection) → circuit opens → search-only mode, alarms fire.
4. Crawl a broken page + 404 + redirect loop → shows in console, run = `partial`.
5. Roll back index & config via admin console in < 1 minute.
