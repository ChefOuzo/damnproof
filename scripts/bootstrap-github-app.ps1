param(
  [int]$Port = 8765,
  [switch]$SkipOpenBrowser
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$apiConfig = Join-Path $repo "apps/cloud-api/wrangler.jsonc"
$workerConfig = Join-Path $repo "apps/cloud-worker/wrangler.jsonc"
$state = [guid]::NewGuid().ToString("N")
$callbackUrl = "http://127.0.0.1:$Port/github-app/callback"
$productionApi = "https://damnproof-api.thecanvaplug.workers.dev"
$previewApi = "https://damnproof-api-preview.thecanvaplug.workers.dev"

$manifest = [ordered]@{
  name = "DamnProof"
  url = "https://damnproof.pages.dev"
  hook_attributes = [ordered]@{
    url = "$productionApi/webhooks/github"
    active = $true
  }
  redirect_url = $callbackUrl
  callback_urls = @(
    "$productionApi/auth/github/callback",
    "$previewApi/auth/github/callback"
  )
  setup_url = "$productionApi/auth/github/setup"
  description = "Evidence-aware Markdown report review for GitHub pull requests."
  public = $true
  default_events = @("pull_request")
  default_permissions = [ordered]@{
    contents = "read"
    pull_requests = "read"
    checks = "write"
    issues = "write"
    metadata = "read"
  }
}
$manifestJson = $manifest | ConvertTo-Json -Compress -Depth 10
$encodedManifest = [System.Net.WebUtility]::HtmlEncode($manifestJson)
$encodedState = [System.Net.WebUtility]::HtmlEncode($state)
$startUrl = "http://127.0.0.1:$Port/start"

function Write-HttpResponse($context, [int]$statusCode, [string]$body) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
  $context.Response.StatusCode = $statusCode
  $context.Response.ContentType = "text/html; charset=utf-8"
  $context.Response.ContentLength64 = $bytes.Length
  $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $context.Response.Close()
}

function Set-CloudflareSecret([string]$name, [string]$value, [string]$config, [string[]]$extraArgs) {
  $temp = Join-Path ([System.IO.Path]::GetTempPath()) ("damnproof-secret-" + [guid]::NewGuid().ToString("N") + ".tmp")
  try {
    [System.IO.File]::WriteAllText($temp, $value, [System.Text.UTF8Encoding]::new($false))
    Get-Content -Raw -LiteralPath $temp | & wrangler.cmd secret put $name --config $config @extraArgs | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Wrangler failed to install $name." }
  } finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
  }
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Start()
Write-Host "GitHub App bootstrap is listening at $startUrl"
Write-Host "Complete the GitHub form in the authenticated browser, then return here."

if (-not $SkipOpenBrowser) {
  try { Start-Process $startUrl | Out-Null } catch { Write-Host "Open this URL manually: $startUrl" }
}

$code = $null
try {
  while (-not $code) {
    $context = $listener.GetContext()
    if ($context.Request.Url.AbsolutePath -eq "/start") {
      $body = @"
<!doctype html><meta charset="utf-8"><title>DamnProof GitHub App</title>
<p>Opening the prefilled DamnProof GitHub App registration form…</p>
<form id="register" action="https://github.com/settings/apps/new?state=$encodedState" method="post">
<input type="hidden" name="manifest" value="$encodedManifest">
</form><script>document.getElementById('register').submit();</script>
"@
      Write-HttpResponse $context 200 $body
      continue
    }
    if ($context.Request.Url.AbsolutePath -eq "/github-app/callback") {
      $returnedState = $context.Request.QueryString["state"]
      $code = $context.Request.QueryString["code"]
      if ($returnedState -ne $state -or -not $code) {
        $code = $null
        Write-HttpResponse $context 400 "Invalid GitHub App registration response. You can close this tab."
        continue
      }
      Write-HttpResponse $context 200 "GitHub App registration received. Return to the setup terminal."
      break
    }
    Write-HttpResponse $context 404 "Not found"
  }
} finally {
  $listener.Stop()
  $listener.Close()
}

$headers = @{
  Accept = "application/vnd.github+json"
  "X-GitHub-Api-Version" = "2022-11-28"
  "User-Agent" = "DamnProof-Setup"
}
$app = Invoke-RestMethod -Method Post -Uri "https://api.github.com/app-manifests/$code/conversions" -Headers $headers -Body "{}" -ContentType "application/json"
if (-not $app.id -or -not $app.slug -or -not $app.pem -or -not $app.webhook_secret -or -not $app.client_id -or -not $app.client_secret) {
  throw "GitHub returned an incomplete App configuration. No Worker secrets were changed."
}

$installUrl = "https://github.com/apps/$($app.slug)/installations/new"
$productionArgs = @()
$previewArgs = @("--env", "preview")
$apiValues = @{
  GITHUB_WEBHOOK_SECRET = [string]$app.webhook_secret
  GITHUB_OAUTH_CLIENT_ID = [string]$app.client_id
  GITHUB_OAUTH_CLIENT_SECRET = [string]$app.client_secret
  GITHUB_APP_INSTALL_URL = $installUrl
  APP_ORIGIN = "https://damnproof.pages.dev"
}
foreach ($entry in $apiValues.GetEnumerator()) {
  Set-CloudflareSecret $entry.Key $entry.Value $apiConfig $productionArgs
  Set-CloudflareSecret $entry.Key $entry.Value $apiConfig $previewArgs
}
Set-CloudflareSecret "GITHUB_OAUTH_REDIRECT_URI" "$productionApi/auth/github/callback" $apiConfig $productionArgs
Set-CloudflareSecret "GITHUB_OAUTH_REDIRECT_URI" "$previewApi/auth/github/callback" $apiConfig $previewArgs
Set-CloudflareSecret "GITHUB_APP_ID" ([string]$app.id) $workerConfig $productionArgs
Set-CloudflareSecret "GITHUB_APP_ID" ([string]$app.id) $workerConfig $previewArgs
Set-CloudflareSecret "GITHUB_PRIVATE_KEY" ([string]$app.pem) $workerConfig $productionArgs
Set-CloudflareSecret "GITHUB_PRIVATE_KEY" ([string]$app.pem) $workerConfig $previewArgs

Write-Host "DamnProof GitHub App configured on production and preview Workers."
Write-Host "App slug: $($app.slug)"
Write-Host "App ID and private key were not displayed."
Write-Host "Square configuration remains a separate billing step; see docs/handoff/square.md."
