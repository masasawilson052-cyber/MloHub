#!/usr/bin/env bash
set -uo pipefail

DB_URL="${1:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
FAILED=0
SUMMARY=""

run_sql() {
  local label="$1"
  local file="$2"
  local t0 t1 elapsed status
  t0=$(date +%s)
  echo ">>> Running $label ..."
  if psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$file"; then
    status="PASS"
  else
    status="FAIL"
    FAILED=1
  fi
  t1=$(date +%s)
  elapsed=$((t1 - t0))
  SUMMARY="${SUMMARY}$(printf "%-52s | %-6s | %ss\n" "$label" "$status" "$elapsed")"$'\n'
}

run_cmd() {
  local label="$1"
  shift
  local t0 t1 elapsed status
  t0=$(date +%s)
  echo ">>> Running $label ..."
  if "$@"; then
    status="PASS"
  else
    status="FAIL"
    FAILED=1
  fi
  t1=$(date +%s)
  elapsed=$((t1 - t0))
  SUMMARY="${SUMMARY}$(printf "%-52s | %-6s | %ss\n" "$label" "$status" "$elapsed")"$'\n'
}

while IFS= read -r file; do
  [ -z "$file" ] && continue
  base=$(basename "$file")
  run_sql "$base" "$file"

  if [ "$base" = "p0_2_cron.sql" ]; then
    psql "$DB_URL" -v ON_ERROR_STOP=1 -c "
      DO \$\$
      DECLARE r RECORD;
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
          FOR r IN SELECT jobid FROM cron.job LOOP
            PERFORM cron.unschedule(r.jobid);
          END LOOP;
        END IF;
      END \$\$;
    "
  fi
  if [ "$base" = "p45_invoicing_tax_accounting.sql" ] && [ -f "scripts/check-definer-guards.sql" ]; then
    run_sql "scripts/check-definer-guards.sql" "scripts/check-definer-guards.sql"
  fi
  if [ "$base" = "p50_money_controls_and_support.sql" ] && [ -f "scripts/verify-guard-only-diff.mjs" ]; then
    run_cmd "scripts/verify-guard-only-diff.mjs" node scripts/verify-guard-only-diff.mjs
  fi
done < <(find supabase/tests -maxdepth 1 -name '*.sql' | sort -V)

echo ""
echo "========================================================================"
printf "%-52s | %-6s | %s\n" "SQL / Guard Check" "Result" "Time"
echo "------------------------------------------------------------------------"
printf "%s" "$SUMMARY"
echo "========================================================================"

if [ "$FAILED" -ne 0 ]; then
  echo "ERROR: One or more SQL tests failed."
  exit 1
fi
