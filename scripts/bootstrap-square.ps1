param(
  [ValidateSet("production", "preview")]
  [string]$Environment = "preview"
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$apiConfig = Join-Path $repo "apps/cloud-api/wrangler.jsonc"
$names = @(
  "SQUARE_ACCESS_TOKEN",
  "SQUARE_WEBHOOK_SIGNATURE_KEY",
  "SQUARE_LOCATION_ID",
  "SQUARE_PLAN_PERSONAL",
  "SQUARE_PLAN_TEAMS",
  "SQUARE_PLAN_AGENCY",
  "SQUARE_AMOUNT_PERSONAL_CENTS",
  "SQUARE_AMOUNT_TEAMS_CENTS",
  "SQUARE_AMOUNT_AGENCY_CENTS"
)

Write-Host "Square secret bootstrap: $Environment"
Write-Host "Wrangler will prompt for each value. Values are never written to this repository or printed by this script."
Write-Host "Use production credentials only for production and Sandbox credentials/variation IDs for preview."

$scope = @("--config", $apiConfig)
if ($Environment -eq "preview") { $scope += @("--env", "preview") }

foreach ($name in $names) {
  Write-Host "Setting $name"
  & wrangler.cmd secret put $name @scope
  if ($LASTEXITCODE -ne 0) { throw "Wrangler failed while setting $name" }
}

Write-Host "Square names were submitted. Run scripts/verify-production-config.ps1 -Environment $Environment to verify names only."
