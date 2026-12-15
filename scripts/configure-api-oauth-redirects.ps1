$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$config = Join-Path $repo "apps/cloud-api/wrangler.jsonc"

function Set-Redirect([string]$value, [string[]]$extraArgs) {
  $temp = Join-Path ([System.IO.Path]::GetTempPath()) ("damnproof-redirect-" + [guid]::NewGuid().ToString("N") + ".tmp")
  try {
    [System.IO.File]::WriteAllText($temp, $value, [System.Text.UTF8Encoding]::new($false))
    Get-Content -Raw -LiteralPath $temp | & wrangler.cmd secret put GITHUB_OAUTH_REDIRECT_URI --config $config @extraArgs | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Wrangler failed to install GITHUB_OAUTH_REDIRECT_URI." }
  } finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
  }
}

function Set-AppInstallUrl([string]$value, [string[]]$extraArgs) {
  $temp = Join-Path ([System.IO.Path]::GetTempPath()) ("damnproof-install-url-" + [guid]::NewGuid().ToString("N") + ".tmp")
  try {
    [System.IO.File]::WriteAllText($temp, $value, [System.Text.UTF8Encoding]::new($false))
    Get-Content -Raw -LiteralPath $temp | & wrangler.cmd secret put GITHUB_APP_INSTALL_URL --config $config @extraArgs | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Wrangler failed to install GITHUB_APP_INSTALL_URL." }
  } finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
  }
}

Set-Redirect "https://damnproof-api.thecanvaplug.workers.dev/auth/github/callback" @()
Set-Redirect "https://damnproof-api-preview.thecanvaplug.workers.dev/auth/github/callback" @("--env", "preview")
Set-AppInstallUrl "https://github.com/apps/damnproof/installations/new" @()
Set-AppInstallUrl "https://github.com/apps/damnproof/installations/new" @("--env", "preview")
Write-Host "OAuth redirect URIs and App installation URLs configured for production and preview."
