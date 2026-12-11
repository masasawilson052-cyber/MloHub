<#
.SYNOPSIS
  Deploys MloHub database migrations and all Edge Functions to the mlohub-staging Supabase project.
  Strictly refuses to run if the target or linked project ref is production (rrebkpeumvqffuwtqvje).
#>
param(
  [string]$ProjectRef = $env:SUPABASE_STAGING_PROJECT_REF,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$ProdRef = 'rrebkpeumvqffuwtqvje'
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')

if ([string]::IsNullOrWhiteSpace($ProjectRef)) {
  Write-Host 'ERROR: Missing staging project ref.' -ForegroundColor Red
  Write-Host 'Pass -ProjectRef <mlohub-staging-ref> or set $env:SUPABASE_STAGING_PROJECT_REF in your terminal.'
  exit 1
}

if ($ProjectRef.Trim().ToLower() -eq $ProdRef) {
  Write-Host "PRODUCTION GUARD TRIGGERED: Refusing to deploy staging to production ref ($ProdRef)." -ForegroundColor Red
  exit 1
}

$TempRefFile = Join-Path $RepoRoot 'supabase\.temp\project-ref'
if (Test-Path $TempRefFile) {
  $LinkedRef = (Get-Content $TempRefFile -Raw).Trim().ToLower()
  if ($LinkedRef -eq $ProdRef) {
    Write-Host "PRODUCTION GUARD TRIGGERED: Workspace is currently linked to production ($ProdRef)." -ForegroundColor Red
    Write-Host 'Unlink or remove supabase/.temp/project-ref before running deploy-staging.ps1.'
    exit 1
  }
}

$SupabaseCmd = Get-Command supabase -ErrorAction SilentlyContinue
$UseWsl = $false
if (-not $SupabaseCmd) {
  $UseWsl = $true
}

function Invoke-Supabase {
  param([string[]]$ArgsList)
  $joined = $ArgsList -join ' '
  Write-Host ">> supabase $joined" -ForegroundColor Cyan
  if ($DryRun) {
    Write-Host '   (DryRun: skipped execution)' -ForegroundColor Yellow
    return
  }
  if ($UseWsl) {
    $wslPath = ($RepoRoot.Path -replace '\\', '/' -replace '^([A-Za-z]):', { '/mnt/' + $_.Groups[1].Value.ToLower() })
    & wsl -d Ubuntu-24.04 -u root -- /usr/local/bin/supabase @ArgsList --workdir $wslPath
  } else {
    & supabase @ArgsList
  }
  if ($LASTEXITCODE -ne 0) {
    throw "supabase $joined failed with exit code $LASTEXITCODE"
  }
}

Push-Location $RepoRoot
try {
  Write-Host "=== MLOHUB STAGING DEPLOY (Project Ref: $ProjectRef) ===" -ForegroundColor Green

  # 1. Link to staging project
  Invoke-Supabase @('link', '--project-ref', $ProjectRef)

  # 2. Push all database migrations
  Invoke-Supabase @('db', 'push')

  # 3. Deploy every Edge Function (excluding _shared)
  $FunctionsDir = Join-Path $RepoRoot 'supabase\functions'
  $Functions = Get-ChildItem -Path $FunctionsDir -Directory | Where-Object { $_.Name -ne '_shared' } | Sort-Object Name

  Write-Host "`nDeploying $($Functions.Count) Edge Functions to $ProjectRef..." -ForegroundColor Green
  foreach ($fn in $Functions) {
    Invoke-Supabase @('functions', 'deploy', $fn.Name, '--project-ref', $ProjectRef)
  }

  # 4. Print Staging Post-Deploy Checklist (secrets, Vault, pg_cron, pg_net)
  Write-Host "`n==================================================================" -ForegroundColor Yellow
  Write-Host ' STAGING CHECKLIST: Verify these on mlohub-staging (Dashboard / CLI)' -ForegroundColor Yellow
  Write-Host '==================================================================' -ForegroundColor Yellow
  Write-Host '1. Edge Function Secrets (set in your own terminal via supabase secrets set):'
  Write-Host '   - APP_ENV=staging'
  Write-Host '   - PAYMENT_PROVIDER=sandbox'
  Write-Host '   - MLOHUB_ALLOW_SANDBOX_PAYMENTS=true'
  Write-Host '   - STAGING_TEST_PAYMENT_ENABLED=true'
  Write-Host '   - SMS_ORDER_UPDATES_ENABLED=false   (or true with SMS_TEST_ALLOWLIST=+255...)'
  Write-Host '   - ALLOWED_ORIGINS=https://mlohub-staging.expo.app,https://mlohub.expo.app'
  Write-Host ''
  Write-Host '2. Postgres Extensions (Dashboard -> Database -> Extensions):'
  Write-Host '   - pg_cron   (required for auto-cancel, daily summary, reconciliation, settlements, health)'
  Write-Host '   - pg_net    (required for outbox worker HTTP dispatch)'
  Write-Host '   - pg_trgm   (required for duplicate restaurant name checks)'
  Write-Host ''
  Write-Host '3. Supabase Vault Entries (SQL Editor on mlohub-staging):'
  Write-Host "   - project_url       = https://$ProjectRef.supabase.co"
  Write-Host '   - service_role_key  = <mlohub-staging service_role key>'
  Write-Host ''
  Write-Host '4. Seed Demo Data & Build Staging Web App:'
  Write-Host '   - Set SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY in your terminal'
  Write-Host '   - npx tsx scripts/seed-demo.ts'
  Write-Host '   - EXPO_PUBLIC_APP_ENV=staging EXPO_PUBLIC_SUPABASE_URL=... npx tsx scripts/env-check.ts'
  Write-Host '==================================================================' -ForegroundColor Yellow
} finally {
  Pop-Location
}
