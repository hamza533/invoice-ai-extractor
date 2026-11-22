// Example parameters for the production profile. No secrets here:
// the Postgres admin password and the image tag come from environment
// variables at deploy time; app secrets live in Key Vault.
//   export POSTGRES_ADMIN_PASSWORD='<strong password>'
//   export IMAGE_TAG='1.0.0'
//   export DEPLOY_APPS='false'   # first deployment only
using 'main.bicep'

param namePrefix = 'invoiceai'
param environmentName = 'prod'

param deployApps = bool(readEnvironmentVariable('DEPLOY_APPS', 'true'))
param imageTag = readEnvironmentVariable('IMAGE_TAG', 'latest')

param postgresAdminLogin = 'invoiceadmin'
param postgresAdminPassword = readEnvironmentVariable('POSTGRES_ADMIN_PASSWORD', '')
param postgresSkuName = 'Standard_B1ms'
param postgresStorageGB = 32
param postgresBackupRetentionDays = 7
param postgresGeoRedundantBackup = 'Disabled'
param postgresAllowAzureServices = true

// Object ID of the person or group who will set the Key Vault secrets (optional).
param keyVaultAdminPrincipalId = ''

param azureDiEndpoint = 'https://example-docintel.cognitiveservices.azure.com/'
param llmModel = 'gemini-2.5-flash'
param llmFallback = true
param allowedOrigins = 'https://invoices.example.com'
param confidenceThreshold = '0.8'
param autoApprove = false
param dailyCostCapUsd = '25'

param googleSheetId = ''
param webhookUrl = ''
param sentryDsn = ''
param enableGoogleSheets = false
param enableWebhook = false

param apiMinReplicas = 1
param apiMaxReplicas = 5
param workerMinReplicas = 1
param workerMaxReplicas = 3

param extraTags = {
  owner: 'platform-team'
}
