param(
  [ValidateSet("production", "preview")]
  [string]$Environment = "production"
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$apiConfig = Join-Path $repo "apps/cloud-api/wrangler.jsonc"
$workerConfig = Join-Path $repo "apps/cloud-worker/wrangler.jsonc"
$apiRequired = @("GITHUB_WEBHOOK_SECRET", "AUTH_SESSION_SECRET", "GITHUB_OAUTH_CLIENT_SECRET", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_PERSONAL", "STRIPE_PRICE_TEAMS", "STRIPE_PRICE_AGENCY")
$workerRequired = @("GITHUB_APP_ID", "GITHUB_PRIVATE_KEY")

function Get-SecretNames([string]$config) {
  $args = @("secret", "list", "--config", $config)
  if ($Environment -eq "preview") { $args += @("--env", "preview") }
  $raw = & wrangler.cmd @args | Out-String
  if ($LASTEXITCODE -ne 0) { throw "Wrangler secret list failed for $config" }
  try { return @($raw | ConvertFrom-Json | ForEach-Object { $_.name }) } catch { throw "Wrangler returned non-JSON output; no secret values were read." }
}

$apiNames = Get-SecretNames $apiConfig
$workerNames = Get-SecretNames $workerConfig
$missingApi = $apiRequired | Where-Object { $_ -notin $apiNames }
$missingWorker = $workerRequired | Where-Object { $_ -notin $workerNames }
Write-Host "Environment: $Environment"
Write-Host "API secret names present: $($apiNames.Count)"
Write-Host "Evaluator secret names present: $($workerNames.Count)"
if ($missingApi) { Write-Host "Missing API names: $($missingApi -join ', ')" }
if ($missingWorker) { Write-Host "Missing evaluator names: $($missingWorker -join ', ')" }
if ($missingApi -or $missingWorker) { exit 2 }
Write-Host "Required secret names are present. Values were not displayed."
