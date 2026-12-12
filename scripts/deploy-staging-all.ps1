<#
.SYNOPSIS
  One-command MloHub staging deploy (Prompt P0-2).
  Strictly targets mlohub-staging (kjyclojgzeepxksjyzuq) and https://mlohub--staging.expo.app.
  NEVER touches production (rrebkpeumvqffuwtqvje) and NEVER passes --prod to eas deploy.
#>
param(
  [string]$ProjectRef = 'kjyclojgzeepxksjyzuq',
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$ExpectedStagingRef = 'kjyclojgzeepxksjyzuq'
$ProdRef = 'rrebkpeumvqffuwtqvje'
$StagingSiteUrl = 'https://mlohub--staging.expo.app'
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')

Push-Location $RepoRoot
try {
  Write-Host '=== MLOHUB ONE-COMMAND STAGING DEPLOY ===' -ForegroundColor Green

  # 1. Strict target & linked-workspace production guard
  $cleanRef = ($ProjectRef ?? '').Trim().ToLower()
  if ($cleanRef -eq $ProdRef) {
    Write-Host "PRODUCTION GUARD: Refusing production project ref ($ProdRef)." -ForegroundColor Red
    exit 1
  }
  if ($cleanRef -ne $ExpectedStagingRef) {
    Write-Host "GUARD FAILED: Target ref must be $ExpectedStagingRef (got '$ProjectRef')." -ForegroundColor Red
    exit 1
  }

  $tempRefFile = Join-Path $RepoRoot 'supabase\.temp\project-ref'
  if (Test-Path $tempRefFile) {
    $linkedRef = (Get-Content $tempRefFile -Raw).Trim().ToLower()
    if ($linkedRef -eq $ProdRef) {
      Write-Host "PRODUCTION GUARD: Workspace is linked to production ($ProdRef). Unlink before running staging deploy." -ForegroundColor Red
      exit 1
    }
  }

  # 2. Require .env.staging to exist AND be gitignored
  $envStagingPath = Join-Path $RepoRoot '.env.staging'
  if (-not (Test-Path $envStagingPath)) {
    Write-Host 'ERROR: Missing .env.staging at repository root. See docs/staging-runbook.md.' -ForegroundColor Red
    exit 1
  }
  & git check-ignore -q .env.staging
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'SECURITY GUARD: .env.staging is NOT gitignored! Add .env.staging to .gitignore first.' -ForegroundColor Red
    exit 1
  }

  # 3. Refuse conflicting dotenv files that npx expo export would automatically load
  $conflictingEnvFiles = @('.env.local', '.env.production', '.env.production.local')
  $foundConflicts = @()
  foreach ($f in $conflictingEnvFiles) {
    if (Test-Path (Join-Path $RepoRoot $f)) {
      $foundConflicts += $f
    }
  }
  if ($foundConflicts.Count -gt 0) {
    Write-Host ("ERROR: Conflicting env file(s) present: " + ($foundConflicts -join ', ')) -ForegroundColor Red
    Write-Host 'npx expo export automatically loads .env.local / .env.production / .env.production.local and ignores .env.staging.' -ForegroundColor Yellow
    Write-Host 'Rename or move those files aside (e.g. .env.local -> .env.local.bak) before running npm run deploy:staging.' -ForegroundColor Yellow
    exit 1
  }

  # 4. Load .env.staging into process env without printing values; refuse secret-looking EXPO_PUBLIC_ names
  $loadedCount = 0
  Get-Content $envStagingPath | ForEach-Object {
    $line = $_.Trim()
    if (-not $line -or $line.StartsWith('#')) { return }
    if ($line -match '^([A-Za-z0-9_]+)=(.*)$') {
      $k = $Matches[1].Trim()
      $v = $Matches[2].Trim()
      if ($k.StartsWith('EXPO_PUBLIC_') -and ($k -match 'SERVICE_ROLE|SECRET|PASSWORD')) {
        throw "SECURITY GUARD: Refusing secret-looking public variable name '$k' in .env.staging."
      }
      [Environment]::SetEnvironmentVariable($k, $v, 'Process')
      $loadedCount++
    }
  }
  Write-Host "Loaded $loadedCount environment variables from .env.staging (values hidden)." -ForegroundColor Cyan

  # Enforce staging URLs
  [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_APP_ENV', 'staging', 'Process')
  [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_APP_URL', $StagingSiteUrl, 'Process')

  # 5. Compute build stamp (short SHA + "-dirty" if uncommitted changes, ISO UTC timestamp)
  $shortSha = (& git rev-parse --short HEAD).Trim()
  $dirtyOut = (& git status --porcelain)
  $buildCommit = if ($dirtyOut) { "$shortSha-dirty" } else { $shortSha }
  $buildTime = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_BUILD_COMMIT', $buildCommit, 'Process')
  [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_BUILD_TIME', $buildTime, 'Process')
  Write-Host "Build stamp: commit=$buildCommit time=$buildTime" -ForegroundColor Cyan

  if ($DryRun) {
    Write-Host "`n[DryRun] Planned steps (no changes executed):" -ForegroundColor Yellow
    Write-Host "  1. .\scripts\deploy-staging.ps1 -ProjectRef $ExpectedStagingRef"
    Write-Host "  2. POST https://$ExpectedStagingRef.supabase.co/rest/v1/rpc/ensure_mlohub_cron_jobs"
    Write-Host '  3. npm run staging:build  (env-check + expo export dist-staging + bundle demo/ref scan)'
    Write-Host '  4. npx eas-cli deploy --alias staging --export-dir dist-staging --non-interactive'
    Write-Host "  5. Smoke test HTTP 200 on /, /restaurant-portal, /admin at $StagingSiteUrl + CORS OPTIONS on send-otp"
    exit 0
  }

  # 6. Reuse scripts/deploy-staging.ps1 (link, db push, deploy every Edge Function)
  Write-Host "`n[Step 1/5] Deploying Supabase migrations & Edge Functions via scripts/deploy-staging.ps1..." -ForegroundColor Green
  & (Join-Path $PSScriptRoot 'deploy-staging.ps1') -ProjectRef $ExpectedStagingRef
  if ($LASTEXITCODE -ne 0) {
    throw 'scripts/deploy-staging.ps1 failed.'
  }

  # 7. Call ensure_mlohub_cron_jobs via REST using SUPABASE_SERVICE_ROLE_KEY (never printed)
  Write-Host "`n[Step 2/5] Ensuring all 10 scheduled jobs via REST RPC ensure_mlohub_cron_jobs..." -ForegroundColor Green
  $serviceKey = [Environment]::GetEnvironmentVariable('SUPABASE_SERVICE_ROLE_KEY', 'Process')
  if ([string]::IsNullOrWhiteSpace($serviceKey)) {
    throw 'SUPABASE_SERVICE_ROLE_KEY is required in your terminal or .env.staging to run ensure_mlohub_cron_jobs.'
  }
  $cronUri = "https://$ExpectedStagingRef.supabase.co/rest/v1/rpc/ensure_mlohub_cron_jobs"
  $cronResp = Invoke-RestMethod -Method Post -Uri $cronUri -Headers @{
    apikey        = $serviceKey
    Authorization = "Bearer $serviceKey"
    'Content-Type' = 'application/json'
  } -Body '{}'

  $scheduledJobs = [int]$cronResp.scheduled
  $expectedJobs = [int]$cronResp.expected
  Write-Host "Scheduled jobs: $scheduledJobs of $expectedJobs" -ForegroundColor $(if ($scheduledJobs -eq $expectedJobs) { 'Green' } else { 'Red' })
  Write-Host ("  pg_cron=$($cronResp.pg_cron) | pg_net=$($cronResp.pg_net) | Vault PROJECT_URL=$($cronResp.vault.PROJECT_URL) | Vault NOTIFICATION_WORKER_SECRET=$($cronResp.vault.NOTIFICATION_WORKER_SECRET)")
  if ($cronResp.missing -and $cronResp.missing.Count -gt 0) {
    Write-Host ("  Missing cron jobs: " + ($cronResp.missing -join ', ')) -ForegroundColor Yellow
  }
  if (-not $cronResp.vault.PROJECT_URL -or -not $cronResp.vault.NOTIFICATION_WORKER_SECRET) {
    Write-Host '  NOTE: Missing Vault secret(s) for process-notification-outbox. See docs/staging-runbook.md.' -ForegroundColor Yellow
  }

  # 8. Build staging web app (env-check, clean export, bundle scan)
  Write-Host "`n[Step 3/5] Running npm run staging:build..." -ForegroundColor Green
  & npm run staging:build
  if ($LASTEXITCODE -ne 0) {
    throw 'npm run staging:build failed.'
  }

  # 9. Deploy to EAS Hosting staging alias (NEVER --prod)
  Write-Host "`n[Step 4/5] Deploying dist-staging to EAS Hosting (--alias staging)..." -ForegroundColor Green
  & npx eas-cli deploy --alias staging --export-dir dist-staging --non-interactive
  if ($LASTEXITCODE -ne 0) {
    throw 'eas deploy --alias staging failed.'
  }

  # 10. Smoke-test HTTP 200 for /, /restaurant-portal, /admin + CORS OPTIONS on send-otp
  Write-Host "`n[Step 5/5] Running staging smoke tests..." -ForegroundColor Green
  foreach ($route in @('/', '/restaurant-portal', '/admin')) {
    $url = "$StagingSiteUrl$route"
    $resp = Invoke-WebRequest -Uri $url -Method Get -UseBasicParsing -MaximumRedirection 5
    Write-Host ("  GET $url -> HTTP " + $resp.StatusCode)
    if ($resp.StatusCode -ne 200) {
      throw "Smoke test failed: GET $url returned HTTP $($resp.StatusCode)"
    }
  }

  $corsUrl = "https://$ExpectedStagingRef.supabase.co/functions/v1/send-otp"
  $corsResp = Invoke-WebRequest -Uri $corsUrl -Method Options -UseBasicParsing -Headers @{
    Origin                         = $StagingSiteUrl
    'Access-Control-Request-Method' = 'POST'
  }
  $acao = [string]($corsResp.Headers['Access-Control-Allow-Origin'])
  Write-Host "  OPTIONS $corsUrl (Origin: $StagingSiteUrl) -> HTTP $($corsResp.StatusCode), Access-Control-Allow-Origin: $acao"
  if ($acao -ne $StagingSiteUrl) {
    throw "CORS check failed: expected Access-Control-Allow-Origin='$StagingSiteUrl', got '$acao'. Set ALLOWED_ORIGINS=$StagingSiteUrl on $ExpectedStagingRef."
  }

  Write-Host "`n==================================================================" -ForegroundColor Green
  Write-Host " STAGING DEPLOY COMPLETE" -ForegroundColor Green
  Write-Host "   URL            : $StagingSiteUrl"
  Write-Host "   Commit         : $buildCommit ($buildTime)"
  Write-Host "   Scheduled jobs : $scheduledJobs of $expectedJobs"
  Write-Host "==================================================================" -ForegroundColor Green
} finally {
  Pop-Location
}
