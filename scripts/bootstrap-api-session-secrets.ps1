param(
  [switch]$PreviewOnly
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$config = Join-Path $repo "apps/cloud-api/wrangler.jsonc"

function Set-GeneratedSessionSecret([string[]]$extraArgs) {
  $bytes = New-Object byte[] 64
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  $value = [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
  $temp = Join-Path ([System.IO.Path]::GetTempPath()) ("damnproof-session-" + [guid]::NewGuid().ToString("N") + ".tmp")
  try {
    [System.IO.File]::WriteAllText($temp, $value, [System.Text.UTF8Encoding]::new($false))
    Get-Content -Raw -LiteralPath $temp | & wrangler.cmd secret put AUTH_SESSION_SECRET --config $config @extraArgs | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Wrangler failed to install AUTH_SESSION_SECRET." }
  } finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
    [Array]::Clear($bytes, 0, $bytes.Length)
  }
}

if (-not $PreviewOnly) {
  Set-GeneratedSessionSecret @()
  Write-Host "Installed a new production API session secret. The value was not displayed."
}

Set-GeneratedSessionSecret @("--env", "preview")
Write-Host "Installed a new preview API session secret. The value was not displayed."
