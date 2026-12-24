$ErrorActionPreference = 'Stop'

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $RepoRoot

$EnvFile = Join-Path $RepoRoot '.env.staging'
if (-not (Test-Path $EnvFile)) {
  Write-Error "Missing .env.staging at $EnvFile"
  exit 1
}

$ProdRefPath = Join-Path $RepoRoot 'scripts\guards\production-ref.txt'
if (-not (Test-Path $ProdRefPath)) {
  Write-Error "Missing $ProdRefPath"
  exit 1
}
$ProdRef = (Get-Content $ProdRefPath -Raw).Trim()

$StagingVars = @{}
Get-Content $EnvFile | ForEach-Object {
  if ($_ -match '^\s*([^#=]+?)\s*=\s*(.*)$') {
    $k = $matches[1].Trim()
    $v = $matches[2].Trim().Trim('"').Trim("'").Trim('<').Trim('>')
    if ($k -in @(
      'EXPO_PUBLIC_APP_ENV',
      'EXPO_PUBLIC_SUPABASE_URL',
      'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      'EXPO_PUBLIC_MAPTILER_KEY',
      'STAGING_TEST_PHONE',
      'STAGING_TEST_OTP'
    )) {
      $StagingVars[$k] = $v
    }
  }
}

$StagingUrl = $StagingVars['EXPO_PUBLIC_SUPABASE_URL']
if (-not $StagingUrl -or $StagingUrl.Contains($ProdRef)) {
  Write-Error "Refusing to run: EXPO_PUBLIC_SUPABASE_URL is missing or points to production ($ProdRef)."
  exit 1
}
if (-not $StagingUrl.Contains('kjyclojgzeepxksjyzuq')) {
  Write-Error "Refusing to run: EXPO_PUBLIC_SUPABASE_URL must point to staging (kjyclojgzeepxksjyzuq)."
  exit 1
}

function Invoke-Step {
  param([string]$Label, [scriptblock]$Cmd)
  Write-Host "`n=== $Label ===" -ForegroundColor Cyan
  & $Cmd
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Step failed ($LASTEXITCODE): $Label"
    exit $LASTEXITCODE
  }
}

Invoke-Step 'npm ci --legacy-peer-deps' { npm ci --legacy-peer-deps }
Invoke-Step 'npm run typecheck' { npm run typecheck }
Invoke-Step 'npm run lint' { npm run lint }
Invoke-Step 'npm test' { npm test }

foreach ($kv in $StagingVars.GetEnumerator()) {
  [Environment]::SetEnvironmentVariable($kv.Key, $kv.Value, 'Process')
}
$env:SMOKE_SUPABASE_URL = $env:EXPO_PUBLIC_SUPABASE_URL
$env:SMOKE_SUPABASE_ANON_KEY = $env:EXPO_PUBLIC_SUPABASE_ANON_KEY
Invoke-Step 'expo export dist-staging' { npx expo export --platform web --clear --output-dir dist-staging --source-maps }
Invoke-Step 'ensure-static-route-aliases' { node scripts/ensure-static-route-aliases.cjs dist-staging }
Invoke-Step 'check-bundle-modules' { node scripts/check-bundle-modules.mjs dist-staging }
Invoke-Step 'scan-bundle-for-demo' { node scripts/scan-bundle-for-demo.cjs dist-staging --expect-text kjyclojgzeepxksjyzuq --forbid-text $ProdRef }
Invoke-Step 'npm run smoke:local' { npm run smoke:local }
Invoke-Step 'eas-cli deploy --alias staging' { npx eas-cli deploy --alias staging --export-dir dist-staging --non-interactive }
Invoke-Step 'verify staging HTTP 200' {
  $resp = Invoke-WebRequest -Uri 'https://mlohub--staging.expo.app/' -UseBasicParsing
  Write-Host "HTTP $($resp.StatusCode)"
  if ($resp.StatusCode -ne 200) { exit 1 }
}
Invoke-Step 'npm run smoke:staging' { npm run smoke:staging }

Write-Host "`nStaging web deploy & verification completed (32/32)." -ForegroundColor Green
