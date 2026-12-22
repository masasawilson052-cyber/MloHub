import * as fs from 'fs';
import * as path from 'path';
import { validateDeployStagingWorkflow } from '../scripts/check-deploy-staging-workflow.mjs';

export function runFix1StagingDeployTests(): { passed: number; failed: number } {
  console.log('\n=== FIX-1: Staging Deploy Workflow Guard Suite ===');
  let passed = 0;
  let failed = 0;

  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  ✓ ${label}`);
    } else {
      failed++;
      console.error(`  ✗ FAIL: ${label}`);
    }
  };

  const errs = validateDeployStagingWorkflow(process.cwd());
  assert(errs.length === 0, `validateDeployStagingWorkflow returns 0 errors (${errs.join('; ')})`);

  const reqSecretsPath = path.resolve(process.cwd(), 'scripts/guards/required-function-secrets.txt');
  assert(fs.existsSync(reqSecretsPath), 'required-function-secrets.txt exists');
  const reqText = fs.readFileSync(reqSecretsPath, 'utf8');
  assert(reqText.includes('MLOHUB_WEB_HOST'), 'required-function-secrets.txt requires MLOHUB_WEB_HOST');

  return { passed, failed };
}
