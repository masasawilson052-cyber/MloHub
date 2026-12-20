import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROD_VERIFY_CODES = {
  MIGRATIONS_MISSING: 'ERR_PROD_MIGRATIONS_MISSING',
  CRON_MISMATCH: 'ERR_PROD_CRON_MISMATCH',
  RLS_DISABLED: 'ERR_PROD_RLS_DISABLED',
  RLS_NO_POLICY: 'ERR_PROD_RLS_NO_POLICY',
  PLATFORM_SETTINGS: 'ERR_PROD_PLATFORM_SETTINGS',
  SANDBOX_PAYMENT: 'ERR_PROD_SANDBOX_PAYMENT',
  STUB_FISCAL: 'ERR_PROD_STUB_FISCAL',
};

export const VERIFY_SQL_QUERY = `
SELECT json_build_object(
  'rls_disabled', COALESCE((
    SELECT json_agg(tablename ORDER BY tablename)
    FROM pg_tables
    WHERE schemaname = 'public' AND rowsecurity = FALSE
  ), '[]'::json),
  'rls_no_policy', COALESCE((
    SELECT json_agg(t.tablename ORDER BY t.tablename)
    FROM pg_tables t
    WHERE t.schemaname = 'public'
      AND t.rowsecurity = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = t.tablename
      )
  ), '[]'::json),
  'missing_crons', COALESCE((
    SELECT json_agg(d.job_name ORDER BY d.job_name)
    FROM public.mlohub_cron_job_definitions() d
    WHERE NOT EXISTS (
      SELECT 1 FROM cron.job j WHERE j.jobname = d.job_name
    )
  ), '[]'::json),
  'expected_cron_count', (SELECT COUNT(*)::INTEGER FROM public.mlohub_cron_job_definitions()),
  'has_fin_settings', EXISTS (SELECT 1 FROM public.platform_financial_settings),
  'has_ops_settings', EXISTS (SELECT 1 FROM public.platform_operational_settings)
)::text;
`;

export function runPsqlJson(sql, dbUrl, useDocker = false) {
  const args = useDocker
    ? ['exec', '-i', 'supabase_db_MloHub_Expo', 'psql', '-U', 'postgres', '-d', 'postgres', '-t', '-A', '-v', 'ON_ERROR_STOP=1']
    : [dbUrl, '-t', '-A', '-v', 'ON_ERROR_STOP=1'];
  const cmd = useDocker ? 'docker' : 'psql';
  const out = execFileSync(cmd, args, { input: sql, encoding: 'utf8' }).trim();
  const lines = out.split(/\r?\n/).filter(Boolean);
  const lastJson = [...lines].reverse().find((l) => l.trim().startsWith('{')) ?? lines[lines.length - 1];
  return JSON.parse(lastJson);
}

export function evaluateProductionSnapshot(snapshot, options = {}) {
  const allowSandboxEnv = Boolean(options.allowSandboxEnv);
  const paymentProvider = String(options.paymentProvider ?? process.env.PAYMENT_PROVIDER ?? '').toUpperCase();
  const fiscalProvider = String(options.fiscalProvider ?? process.env.FISCAL_PROVIDER ?? '').toUpperCase();

  const failures = [];

  if (!snapshot || typeof snapshot.expected_cron_count !== 'number' || snapshot.expected_cron_count < 20) {
    failures.push({ code: PROD_VERIFY_CODES.MIGRATIONS_MISSING, detail: 'Missing expected migrations/cron definitions' });
  }
  if (Array.isArray(snapshot?.missing_crons) && snapshot.missing_crons.length > 0) {
    failures.push({ code: PROD_VERIFY_CODES.CRON_MISMATCH, detail: `Unscheduled crons: ${snapshot.missing_crons.join(', ')}` });
  }
  if (Array.isArray(snapshot?.rls_disabled) && snapshot.rls_disabled.length > 0) {
    failures.push({ code: PROD_VERIFY_CODES.RLS_DISABLED, detail: `RLS disabled on: ${snapshot.rls_disabled.join(', ')}` });
  }
  if (Array.isArray(snapshot?.rls_no_policy) && snapshot.rls_no_policy.length > 0) {
    failures.push({ code: PROD_VERIFY_CODES.RLS_NO_POLICY, detail: `No policies on: ${snapshot.rls_no_policy.join(', ')}` });
  }
  if (!snapshot?.has_fin_settings || !snapshot?.has_ops_settings) {
    failures.push({ code: PROD_VERIFY_CODES.PLATFORM_SETTINGS, detail: 'Missing platform_financial_settings or platform_operational_settings row' });
  }
  if (!allowSandboxEnv && paymentProvider === 'SANDBOX') {
    failures.push({ code: PROD_VERIFY_CODES.SANDBOX_PAYMENT, detail: 'PAYMENT_PROVIDER must not be SANDBOX in production' });
  }
  if (!allowSandboxEnv && fiscalProvider === 'VFD_STUB') {
    failures.push({ code: PROD_VERIFY_CODES.STUB_FISCAL, detail: 'FISCAL_PROVIDER must not be VFD_STUB in production' });
  }

  return { ok: failures.length === 0, failures };
}

export function verifyProductionDatabase(options = {}) {
  const dbUrl = options.dbUrl || process.env.PROD_DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
  const useDocker = Boolean(options.useDocker);
  const migCount = fs.readdirSync(path.join(process.cwd(), 'supabase', 'migrations')).filter((f) => f.endsWith('.sql')).length;
  if (migCount === 0) {
    return { ok: false, failures: [{ code: PROD_VERIFY_CODES.MIGRATIONS_MISSING, detail: 'No migrations found' }] };
  }
  const sql = options.preSql
    ? `BEGIN;\n${options.preSql}\n${VERIFY_SQL_QUERY}\nROLLBACK;`
    : VERIFY_SQL_QUERY;
  const snapshot = runPsqlJson(sql, dbUrl, useDocker);
  return evaluateProductionSnapshot(snapshot, options);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const dbUrl = args.find((a) => !a.startsWith('--'));
  const allowSandboxEnv = args.includes('--allow-sandbox-env');
  const useDocker = args.includes('--docker');
  const res = verifyProductionDatabase({ dbUrl, allowSandboxEnv, useDocker });
  if (!res.ok) {
    for (const f of res.failures) {
      console.error(`❌ ${f.code}: ${f.detail}`);
    }
    process.exit(1);
  }
  console.log('✅ Production verification PASSED.');
}
