// Container Apps environment + two apps built from the same API image:
//   api    - external HTTPS ingress on 8000, runs migrations on start (image CMD)
//   worker - no ingress, `python -m app.worker`, claims jobs from Postgres
// Secrets come from Key Vault references resolved with the user-assigned
// managed identity; no secret value appears in this template or app settings.

@description('Azure region.')
param location string

@description('Container Apps environment name.')
param environmentName string

@description('API Container App name.')
param apiAppName string

@description('Worker Container App name.')
param workerAppName string

@description('Existing Log Analytics workspace name (same resource group).')
param workspaceName string

@description('Existing Application Insights name (same resource group).')
param appInsightsName string

@description('User-assigned managed identity resource ID.')
param identityId string

@description('User-assigned managed identity client ID (AZURE_CLIENT_ID for DefaultAzureCredential).')
param identityClientId string

@description('ACR login server, e.g. myacr.azurecr.io.')
param registryLoginServer string

@description('Image repository name for the API/worker image.')
param apiImageRepository string = 'invoice-api'

@description('Image tag (the release version).')
param imageTag string

@description('Key Vault URI, e.g. https://kv-name.vault.azure.net/.')
param keyVaultUri string

@description('Blob endpoint, e.g. https://account.blob.core.windows.net/.')
param blobEndpoint string

@description('Blob container name.')
param blobContainerName string

@description('Azure Document Intelligence endpoint.')
param azureDiEndpoint string

@description('Gemini model name.')
param llmModel string

@description('Enable the LLM fallback for missing / low-confidence fields.')
param llmFallback bool

@description('Comma-separated CORS allow-list (the UI origin).')
param allowedOrigins string

@description('Confidence threshold (0-1) as a string, e.g. "0.8".')
param confidenceThreshold string

@description('Auto-approve clean documents.')
param autoApprove bool

@description('Daily spend cap in USD for paid API calls.')
param dailyCostCapUsd string

@description('Google Sheet ID for exports (empty = Sheets export off).')
param googleSheetId string

@description('Webhook URL for exports (empty = webhook export off).')
param webhookUrl string

@description('Sentry DSN (optional, empty = off).')
param sentryDsn string

@description('Reference the google-service-account-json Key Vault secret (it must exist).')
param enableGoogleSheets bool

@description('Reference the webhook-secret Key Vault secret (it must exist).')
param enableWebhook bool

@description('API replica bounds.')
param apiMinReplicas int = 1
param apiMaxReplicas int = 5

@description('Concurrent HTTP requests per API replica before scaling out.')
param apiConcurrentRequests int = 50

@description('Worker replica bounds.')
param workerMinReplicas int = 1
param workerMaxReplicas int = 3

@description('Tags applied to every resource.')
param tags object

resource workspace 'Microsoft.OperationalInsights/workspaces@2022-10-01' existing = {
  name: workspaceName
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' existing = {
  name: appInsightsName
}

var image = '${registryLoginServer}/${apiImageRepository}:${imageTag}'

// Key Vault references. The secret names are fixed; values are set out-of-band.
var kvSecretNames = concat(
  [
    'database-url'
    'azure-di-key'
    'gemini-api-key'
    'session-secret'
  ],
  enableGoogleSheets ? ['google-service-account-json'] : [],
  enableWebhook ? ['webhook-secret'] : []
)

var kvSecrets = [
  for secretName in kvSecretNames: {
    name: secretName
    keyVaultUrl: '${keyVaultUri}secrets/${secretName}'
    identity: identityId
  }
]

var secrets = concat(kvSecrets, [
  {
    name: 'appinsights-connection-string'
    value: appInsights.properties.ConnectionString
  }
])

var commonEnv = concat(
  [
    { name: 'WORKER_MODE', value: 'separate' }
    { name: 'STORAGE_BACKEND', value: 'azure_blob' }
    { name: 'AZURE_BLOB_ACCOUNT_URL', value: blobEndpoint }
    { name: 'AZURE_BLOB_CONTAINER', value: blobContainerName }
    { name: 'AZURE_CLIENT_ID', value: identityClientId }
    { name: 'AZURE_DI_ENDPOINT', value: azureDiEndpoint }
    { name: 'AZURE_DI_KEY', secretRef: 'azure-di-key' }
    { name: 'GEMINI_API_KEY', secretRef: 'gemini-api-key' }
    { name: 'LLM_MODEL', value: llmModel }
    { name: 'LLM_FALLBACK', value: string(llmFallback) }
    { name: 'DATABASE_URL', secretRef: 'database-url' }
    { name: 'SESSION_SECRET', secretRef: 'session-secret' }
    { name: 'ALLOWED_ORIGINS', value: allowedOrigins }
    { name: 'CONFIDENCE_THRESHOLD', value: confidenceThreshold }
    { name: 'AUTO_APPROVE', value: string(autoApprove) }
    { name: 'DEMO_MODE', value: 'false' }
    { name: 'DAILY_COST_CAP_USD', value: dailyCostCapUsd }
    { name: 'COOKIE_SECURE', value: 'true' }
    { name: 'EXTRACTION_MODE', value: 'azure' }
    { name: 'GOOGLE_SHEET_ID', value: googleSheetId }
    { name: 'WEBHOOK_URL', value: webhookUrl }
    { name: 'SENTRY_DSN', value: sentryDsn }
    { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', secretRef: 'appinsights-connection-string' }
  ],
  enableGoogleSheets ? [{ name: 'GOOGLE_SERVICE_ACCOUNT_JSON', secretRef: 'google-service-account-json' }] : [],
  enableWebhook ? [{ name: 'WEBHOOK_SECRET', secretRef: 'webhook-secret' }] : []
)

var registries = [
  {
    server: registryLoginServer
    identity: identityId
  }
]

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: environmentName
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: workspace.properties.customerId
        sharedKey: workspace.listKeys().primarySharedKey
      }
    }
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
    zoneRedundant: false
  }
}

resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: apiAppName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${identityId}': {}
    }
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 8000
        transport: 'auto'
        allowInsecure: false
        traffic: [
          {
            latestRevision: true
            weight: 100
          }
        ]
      }
      registries: registries
      secrets: secrets
    }
    template: {
      terminationGracePeriodSeconds: 60
      containers: [
        {
          name: 'api'
          image: image
          // Default image CMD: alembic upgrade head && uvicorn ... --port 8000
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: concat(commonEnv, [{ name: 'OTEL_SERVICE_NAME', value: 'invoice-api' }])
          probes: [
            {
              // Migrations run before uvicorn starts; allow up to ~5 minutes.
              type: 'Startup'
              httpGet: {
                path: '/health'
                port: 8000
              }
              initialDelaySeconds: 5
              periodSeconds: 10
              failureThreshold: 30
              timeoutSeconds: 3
            }
            {
              type: 'Liveness'
              httpGet: {
                path: '/health'
                port: 8000
              }
              periodSeconds: 30
              failureThreshold: 3
              timeoutSeconds: 3
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/ready'
                port: 8000
              }
              periodSeconds: 15
              failureThreshold: 3
              timeoutSeconds: 5
            }
          ]
        }
      ]
      scale: {
        minReplicas: apiMinReplicas
        maxReplicas: apiMaxReplicas
        rules: [
          {
            name: 'http-concurrency'
            http: {
              metadata: {
                concurrentRequests: string(apiConcurrentRequests)
              }
            }
          }
        ]
      }
    }
  }
}

resource worker 'Microsoft.App/containerApps@2024-03-01' = {
  name: workerAppName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${identityId}': {}
    }
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registries
      secrets: secrets
    }
    template: {
      // In-flight jobs finish or are released back to the queue on SIGTERM.
      terminationGracePeriodSeconds: 120
      containers: [
        {
          name: 'worker'
          image: image
          command: [
            'python'
            '-m'
            'app.worker'
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: concat(commonEnv, [{ name: 'OTEL_SERVICE_NAME', value: 'invoice-worker' }])
        }
      ]
      scale: {
        minReplicas: workerMinReplicas
        maxReplicas: workerMaxReplicas
        rules: [
          {
            name: 'cpu'
            custom: {
              type: 'cpu'
              metadata: {
                type: 'Utilization'
                value: '70'
              }
            }
          }
        ]
      }
    }
  }
}

output environmentName string = environment.name
output apiFqdn string = api.properties.configuration.ingress.fqdn
output apiName string = api.name
output workerName string = worker.name
