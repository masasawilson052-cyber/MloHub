import fs from 'node:fs';
import path from 'node:path';

export function validateDeployStagingWorkflow(root = process.cwd()) {
  const wfPath = path.resolve(root, '.github/workflows/deploy-staging.yml');
  const prodRefPath = path.resolve(root, 'scripts/guards/production-ref.txt');
  const wf = fs.readFileSync(wfPath, 'utf8');
  const prodRef = fs.readFileSync(prodRefPath, 'utf8').trim();

  const errors = [];

  if (!wf.includes('(process.env.DB_PASSWORD || "").trim()') || !wf.includes('(process.env.DB_URL || "").trim()')) {
    errors.push('deploy-staging.yml must .trim() DB_PASSWORD and DB_URL before building ENCODED_URL');
  }
  if (!wf.includes('pw !== pw.trim()')) {
    errors.push('deploy-staging.yml must reject DB_PASSWORD with leading/trailing whitespace');
  }

  const connIdx = wf.indexOf('psql "$ENCODED_URL" -c "select 1"');
  const pushIdx = wf.indexOf('supabase db push --db-url "$ENCODED_URL"');
  const cronIdx = wf.indexOf('select public.ensure_mlohub_cron_jobs()');

  if (connIdx < 0) {
    errors.push('deploy-staging.yml must run psql "$ENCODED_URL" -c "select 1" before pushing');
  }
  if (pushIdx < 0) {
    errors.push('deploy-staging.yml must run supabase db push --db-url "$ENCODED_URL"');
  }
  if (cronIdx < 0) {
    errors.push('deploy-staging.yml must run ensure_mlohub_cron_jobs() after db push');
  }
  if (connIdx >= 0 && pushIdx >= 0 && connIdx > pushIdx) {
    errors.push('Connection test (select 1) must run BEFORE supabase db push');
  }
  if (pushIdx >= 0 && cronIdx >= 0 && cronIdx < pushIdx) {
    errors.push('ensure_mlohub_cron_jobs() must run AFTER supabase db push');
  }
  if (!wf.includes('scripts/guards/required-function-secrets.txt')) {
    errors.push('deploy-staging.yml must verify scripts/guards/required-function-secrets.txt before deploying functions');
  }
  if (!wf.includes('npm run smoke:staging')) {
    errors.push('deploy-staging.yml must run npm run smoke:staging');
  }
  if (prodRef && wf.includes(prodRef)) {
    errors.push('deploy-staging.yml must NEVER contain the production project ref');
  }

  return errors;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('check-deploy-staging-workflow.mjs')) {
  const errs = validateDeployStagingWorkflow();
  if (errs.length > 0) {
    console.error('❌ deploy-staging.yml check FAILED:');
    for (const e of errs) console.error('  -', e);
    process.exit(1);
  }
  console.log('✅ deploy-staging.yml workflow check PASSED.');
}
