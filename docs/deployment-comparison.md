# Deployment comparison

One page comparing the current local deployment with two cloud options for the
same PayLink Compose stack. Prices are approximate on-demand list prices for
2026 and exclude VAT; they are estimates for comparison, not quotes.

| | Local laptop (current) | Cloud VM + Compose | Managed containers |
|---|---|---|---|
| **What runs there** | Docker Desktop on the team machine, self-hosted GitHub runner, full Compose stack + mock billers | One Linux VM (2 vCPU / 4 GB) running the same Compose file; optional managed PostgreSQL | Container service (AWS ECS Fargate or Azure Container Apps) for API/worker + managed PostgreSQL + load balancer |
| **Cost / month** | $0 cloud; electricity and an existing laptop | ~$20-40 (VM ~$15-30, disk/backups ~$5-10); add ~$15-30 if PostgreSQL is managed | ~$50-120 (0.5-1 vCPU tasks ~$15-40, managed DB ~$15-30, load balancer ~$18, egress); scale-to-zero can lower idle cost |
| **Scaling** | One machine; vertical only; fine for a demo and the load test | Vertical by resizing the VM, or a second VM behind a proxy (manual) | Horizontal: add tasks/replicas, autoscale on CPU/requests; database scales separately |
| **Availability / risk** | Laptop sleep, power and disk loss take everything down; no HA; secrets live on one machine | Single VM is still a single point of failure unless replicated; you own patching, firewall, backups | Provider handles host failure and patching; risks are vendor lock-in, cold starts, misconfigured security groups, and cost creep |
| **Operational effort** | Low: Docker Desktop + one runner | Medium: OS updates, Docker, TLS, backups, monitoring | Low-to-medium: infrastructure as code, IAM, networking, but less host work |
| **Fit for PayLink** | Best for grading, demos and the 100 payments/s proof against mock billers | Good middle ground: same Compose file, realistic network, rollback stays simple | Best for production, but requires splitting Compose services into task definitions and externalising PostgreSQL/Redis |

**Risk notes.** PayLink holds customer money, so any option must keep the
append-only ledger on durable storage with backups. The local option is
acceptable for development and demonstration only. The VM option keeps the
existing `deploy.sh`/Compose workflow almost unchanged and is the cheapest step
up. The managed option removes host maintenance but needs a migration from
Compose to task definitions and a managed database with point-in-time recovery.

**Recommendation.** Keep the local runner for the course deliverable, use a
small cloud VM for any shared demo, and choose managed containers only if the
project continues beyond the course.
