# Azure production profile

Infrastructure as code (Bicep) for running Invoice AI Extractor in a client's Azure
subscription. It is **validated in CI** (`az bicep build` + `az bicep lint`) but is
**not deployed by the project maintainers**. The deploy workflow
(`.github/workflows/deploy-azure.yml`) is disabled until the repository variable
`ENABLE_AZURE_DEPLOY` is set to `true`.

The free public demo uses Render + Neon + Vercel instead (`render.yaml`, SPEC 7a).

## Architecture

```mermaid
flowchart LR
  user[Reviewer browser] -->|HTTPS| ui[Next.js UI<br/>client's Vercel plan or<br/>Azure Static Web Apps]
  ui -->|HTTPS| api
  subgraph rg[Resource group]
    subgraph cae[Container Apps environment]
      api[api<br/>ingress :8000<br/>1-5 replicas]
      worker[worker<br/>python -m app.worker<br/>1-3 replicas]
    end
    mi[User-assigned<br/>managed identity]
    kv[(Key Vault<br/>RBAC, purge protection)]
    st[(Blob Storage<br/>container: invoices<br/>no public access)]
    pg[(PostgreSQL Flexible Server 16<br/>jobs queue + data)]
    acr[(Container Registry<br/>Basic)]
    law[(Log Analytics)]
    ai[Application Insights]
  end
  api & worker -. identity .-> mi
  mi -->|AcrPull| acr
  mi -->|Key Vault Secrets User| kv
  mi -->|Storage Blob Data Contributor| st
  api & worker -->|TLS, sslmode=require| pg
  api & worker --> st
  worker -->|prebuilt-invoice| adi[Azure Document Intelligence]
  worker -->|fallback only| llm[Gemini API paid tier / Vertex AI]
  api & worker -->|logs, traces| ai --> law
  cae -->|console logs| law
```

| File | Creates |
|---|---|
| `main.bicep` | Wires the modules; outputs `apiFqdn`, ACR, Key Vault, Postgres and storage names |
| `modules/identity.bicep` | User-assigned managed identity |
| `modules/monitoring.bicep` | Log Analytics workspace + workspace-based Application Insights |
| `modules/keyvault.bicep` | Key Vault (RBAC mode, soft delete 90 days, purge protection) + Key Vault Secrets User for the identity |
| `modules/storage.bicep` | StorageV2, TLS 1.2, HTTPS only, no public blob access, shared-key auth disabled, blob soft delete, container `invoices`, Storage Blob Data Contributor for the identity |
| `modules/postgres.bicep` | PostgreSQL Flexible Server 16 (Burstable B1ms default), database `invoice`, `require_secure_transport=on`, 7-day backups, optional geo-redundant backups, Azure-services firewall rule |
| `modules/registry.bicep` | ACR Basic, admin user disabled, AcrPull for the identity |
| `modules/containerapps.bicep` | Container Apps environment (Consumption profile) + `api` and `worker` apps |
| `main.bicepparam` | Example parameters (no secrets) |
| `bicepconfig.json` | Linter rules (security rules raised to errors) |

### What the apps receive

Both apps run the same image (`<acr>/invoice-api:<version>`); the worker overrides
the command with `python -m app.worker`. The API image CMD runs
`alembic upgrade head` before uvicorn, so migrations apply on every deploy.

| Variable | Source |
|---|---|
| `WORKER_MODE=separate`, `DEMO_MODE=false`, `COOKIE_SECURE=true`, `EXTRACTION_MODE=azure` | fixed |
| `STORAGE_BACKEND=azure_blob`, `AZURE_BLOB_ACCOUNT_URL`, `AZURE_BLOB_CONTAINER=invoices` | storage module (managed identity, no connection string) |
| `AZURE_CLIENT_ID` | identity client ID, so `DefaultAzureCredential` picks the user-assigned identity |
| `AZURE_DI_ENDPOINT`, `LLM_MODEL`, `LLM_FALLBACK`, `ALLOWED_ORIGINS`, `CONFIDENCE_THRESHOLD`, `AUTO_APPROVE`, `DAILY_COST_CAP_USD`, `GOOGLE_SHEET_ID`, `WEBHOOK_URL`, `SENTRY_DSN` | parameters |
| `DATABASE_URL`, `AZURE_DI_KEY`, `GEMINI_API_KEY`, `SESSION_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON`*, `WEBHOOK_SECRET`* | **Key Vault references** (secret names below) |
| `APPLICATIONINSIGHTS_CONNECTION_STRING` | Container Apps secret, read from the App Insights resource at deploy time |
| `OTEL_SERVICE_NAME` | `invoice-api` / `invoice-worker` (cloud role name in App Insights) |

\* only when `enableGoogleSheets` / `enableWebhook` is `true`.

`NEXT_PUBLIC_API_URL` belongs to the UI deployment, not to these apps: set it to
`https://<apiFqdn>` on the UI host, and put the UI origin in `allowedOrigins`.

## Key Vault secrets (set out-of-band)

The template creates the vault but never writes secret values. Set these names:

| Secret name | Value |
|---|---|
| `database-url` | `postgresql+psycopg://invoiceadmin:<password>@<postgresFqdn>:5432/invoice?sslmode=require` (URL-encode the password) |
| `azure-di-key` | Document Intelligence key |
| `gemini-api-key` | **Paid** Gemini API key (or switch `app/llm.py` to Vertex AI) |
| `session-secret` | `openssl rand -base64 48` |
| `google-service-account-json` | Service-account JSON (only if `enableGoogleSheets=true`) |
| `webhook-secret` | HMAC secret shared with the receiver (only if `enableWebhook=true`) |

> **Client data must not go through the Gemini free tier.** Free-tier prompts may be
> used by Google to improve its products. Production uses the paid Gemini API or
> Vertex AI (CONVENTIONS section 9/10).

## How to deploy

Prerequisites: Azure CLI 2.60+ with Bicep, Docker, rights to create role
assignments on the resource group (Owner, or Contributor + User Access Administrator),
and an Azure Document Intelligence resource (S0) in the same region.

```bash
RG=rg-invoiceai-prod
LOCATION=westeurope
az group create --name "$RG" --location "$LOCATION"

# 1) Infrastructure only (no Container Apps yet: no image or secrets exist)
export POSTGRES_ADMIN_PASSWORD='<strong-password>'
export DEPLOY_APPS=false
# edit main.bicepparam first: azureDiEndpoint, allowedOrigins, and your object ID
# in keyVaultAdminPrincipalId (az ad signed-in-user show --query id -o tsv)
az deployment group create -g "$RG" --name main --parameters deploy/azure/main.bicepparam \
  --query properties.outputs

# 2) Secrets
KV=$(az deployment group show -g "$RG" -n main --query properties.outputs.keyVaultName.value -o tsv)
PGHOST=$(az deployment group show -g "$RG" -n main --query properties.outputs.postgresFqdn.value -o tsv)
az keyvault secret set --vault-name "$KV" --name database-url \
  --value "postgresql+psycopg://invoiceadmin:<url-encoded-password>@$PGHOST:5432/invoice?sslmode=require"
az keyvault secret set --vault-name "$KV" --name azure-di-key   --value '<key>'
az keyvault secret set --vault-name "$KV" --name gemini-api-key --value '<paid key>'
az keyvault secret set --vault-name "$KV" --name session-secret --value "$(openssl rand -base64 48)"

# 3) Image
ACR=$(az deployment group show -g "$RG" -n main --query properties.outputs.registryName.value -o tsv)
export IMAGE_TAG=1.0.0
az acr build --registry "$ACR" --image "invoice-api:$IMAGE_TAG" .

# 4) Apps
export DEPLOY_APPS=true
az deployment group create -g "$RG" --name main --parameters deploy/azure/main.bicepparam \
  --query properties.outputs.apiFqdn.value -o tsv

# 5) First admin
az containerapp exec -g "$RG" -n ca-invoiceai-api \
  --command "python -m app.cli create-admin --email admin@client.com --password '<pw>'"
```

Role assignments can take a few minutes to propagate. If the first revision of
step 4 fails to pull the image or read a secret, re-run step 4.

### CI/CD deployment

After the first manual deployment, `.github/workflows/deploy-azure.yml` builds and
pushes `invoice-api:<version>` (and optionally `invoice-ui:<version>`) to ACR on each
published GitHub release and runs `az deployment group create` with `IMAGE_TAG` set
to the release version. It signs in with **OIDC workload identity federation**: no
client secret is stored in GitHub. The variables and the one secret it needs are
listed at the top of the workflow file.

### Front end

The `ui` app is intentionally not part of this template. Host the Next.js UI on the
client's own **Vercel** plan (Vercel Hobby is non-commercial) or on **Azure Static
Web Apps** / a third Container App using the `invoice-ui` image. Point it at
`https://<apiFqdn>` and add its origin to `allowedOrigins`.

## Backups and restore

- **Automated backups:** daily full + continuous WAL, kept for
  `postgresBackupRetentionDays` (default **7**, up to 35). Backup storage up to the
  provisioned size is included in the price.
- **Point-in-time restore (PITR):** any second inside the retention window, into a
  new server:
  `az postgres flexible-server restore -g $RG --name <new-server> --source-server <server> --restore-time 2026-01-31T13:10:00Z`.
  Then update the `database-url` secret and restart the apps.
- **Geo-redundant backup:** `postgresGeoRedundantBackup=Enabled` enables geo-restore
  to the paired region. It **can only be chosen at server creation**.
- **Blobs:** soft delete for blobs and containers (7 days). Originals follow the
  app's retention/purge job; switch `skuName` to `Standard_ZRS`/`GZRS` for zone or
  geo redundancy.
- **Key Vault:** soft delete (90 days) + purge protection, so secrets cannot be
  permanently deleted by mistake.

## Scaling notes

- **API:** 1-5 replicas, HTTP rule at 50 concurrent requests per replica. `minReplicas=1`
  avoids cold starts; set it to 0 for a dev/staging environment.
- **Worker:** 1-3 replicas, CPU rule at 70%. Jobs are claimed with
  `SELECT ... FOR UPDATE SKIP LOCKED`, so replicas never double-process a document;
  extraction throughput is bounded mainly by Azure DI latency and its transactions-
  per-second limit (S0: 15 TPS by default), not by worker CPU.
- **Postgres:** B1ms handles ~1k invoices/month comfortably; move to **B2s** around
  10k/month or when CPU credits run low (`postgresSkuName`, online resize with a
  short restart). Use General Purpose (`Standard_D2ds_v5`) when you need zone-redundant HA.
- **Graceful shutdown:** 60 s (api) / 120 s (worker) termination grace, so in-flight
  jobs finish or are released back to the queue on scale-in and deploys.
- **Network hardening (optional next step):** move the environment into a VNet,
  use Postgres private access and private endpoints for Key Vault, Storage and ACR
  (ACR Premium), then set `postgresAllowAzureServices=false`.

## Security summary

- **Managed identity everywhere:** image pulls (AcrPull), secrets (Key Vault Secrets
  User), blobs (Storage Blob Data Contributor). ACR admin user and storage
  shared-key access are disabled; no keys or passwords in app settings.
- **Key Vault** in RBAC mode with purge protection; apps use Key Vault references, so
  rotating a secret needs only a new revision (`az containerapp revision restart`).
- **Private storage:** no anonymous blob access, HTTPS only, TLS 1.2 minimum.
- **Database:** TLS enforced (`require_secure_transport=on`, `sslmode=require`);
  admin password supplied at deploy time from an environment variable / pipeline secret.
- **HTTPS only:** Container Apps ingress with `allowInsecure=false` and a managed
  certificate; session cookies are `Secure` (`COOKIE_SECURE=true`).
- **Containers:** non-root users and pinned base images (see the Dockerfiles);
  images are scanned with Trivy in CI and tagged by release version.
- **CI/CD:** OIDC federation, least-privilege workflow permissions, actions pinned
  by commit SHA, Dependabot + CodeQL.
- **Observability:** JSON logs and traces to Application Insights / Log Analytics;
  no secrets or document content are logged.

### Linter notes

`az bicep lint` passes with no errors or warnings. Security-relevant rules
(`outputs-should-not-contain-secrets`, `secure-parameter-default`,
`no-hardcoded-env-urls`, unused params/vars, ...) are raised to `error` in
`bicepconfig.json`, so CI fails if they regress.

## Monthly cost estimate

> **All numbers are estimates from public list prices**, to be confirmed with the
> [Azure pricing calculator](https://azure.microsoft.com/pricing/calculator/) and
> Google's Gemini pricing page before quoting a client.
> **Price basis:** USD, pay-as-you-go list prices for East US as published by
> Microsoft and Google in 2025, compiled 2026-11-19. Prices vary by region,
> currency and agreement (EA/CSP), and change over time. Taxes excluded.

**Assumptions**

- 1.3 pages per invoice → 1,300 pages (1k) / 13,000 pages (10k) per month.
- Azure Document Intelligence `prebuilt-invoice` (S0): **$10 per 1,000 pages**. The
  F0 free tier (500 pages, first 2 pages only) is not for production.
- Gemini Flash **paid tier** fallback on ~30% of documents, ~2,000 input + 300 output
  tokens each. Assumed Gemini 2.5 Flash prices: **$0.30 per 1M input tokens, $2.50 per
  1M output tokens**.
- Container Apps consumption: api + worker at 0.5 vCPU / 1 GiB each, 1 replica each
  24/7 (730 h), billed at the **active** rate as an upper bound ($0.000024 per vCPU-s,
  $0.000003 per GiB-s) minus the monthly free grant (180,000 vCPU-s, 360,000 GiB-s).
  At 10k, the API runs a second replica 10% of the month. Requests stay inside the
  2M free requests.
- PostgreSQL Flexible Server: B1ms ≈ $12.41/month, B2s ≈ $49.64/month, plus 32 GB
  storage at $0.115/GB-month ($3.68). Backups up to the provisioned size included.
- Blob Storage (Hot LRS, ~$0.018/GB-month): ~300 KB per document kept 12 months, plus
  transactions.
- Log Analytics ingestion at $2.30/GB: ~2 GB (1k) / ~5 GB (10k) per month; the
  5 GB/month free allowance per billing account is **not** deducted.
- ACR Basic ≈ $0.167/day; Key Vault ≈ $0.03 per 10,000 operations. Egress under the
  free 100 GB.

| Item | 1,000 invoices / month | 10,000 invoices / month |
|---|---:|---:|
| Azure Document Intelligence (1,300 / 13,000 pages) | $13.00 | $130.00 |
| Gemini Flash fallback (300 / 3,000 calls) | $0.41 | $4.05 |
| Container Apps (api + worker) | $73.44 | $77.38 |
| PostgreSQL B1ms + 32 GB | $16.09 | $16.09 |
| *or* PostgreSQL B2s + 32 GB | *$53.32* | *$53.32* |
| Blob Storage | $0.10 | $1.00 |
| Log Analytics / App Insights ingestion | $4.60 | $11.50 |
| Key Vault | $0.05 | $0.05 |
| Container Registry Basic | $5.00 | $5.00 |
| **Total with B1ms** | **≈ $113** ($112.69) | **≈ $245** ($245.07) |
| **Total with B2s** | **≈ $150** ($149.92) | **≈ $282** ($282.30) |
| Per invoice (recommended tier) | ≈ $0.11 (B1ms) | ≈ $0.028 (B2s) |

Recommended: **B1ms at 1,000/month, B2s at 10,000/month.**

How to lower it:
- Container Apps is the largest fixed cost. Replicas that stay idle are billed at the
  much lower idle rate (≈ $12/month per replica instead of ≈ $39), and a 0.25 vCPU /
  0.5 GiB worker halves the worker line. Realistic bills at 1k/month are often
  $40-60 lower than the upper bound above.
- Use the Log Analytics free 5 GB if nothing else in the billing account consumes it,
  and set `dailyQuotaGb` in `modules/monitoring.bicep`.
- Document Intelligence commitment tiers become cheaper than pay-as-you-go well
  above 10k invoices/month.
- The UI on the client's Vercel Pro plan or Azure Static Web Apps (Standard ≈ $9/month)
  is not included.
