export interface SuiteResult {
  passed: number;
  failed: number;
}

export interface TestFailure {
  name: string;
  error: string;
}

export interface TestHarness {
  test: (name: string, fn: () => void) => void;
  testAsync: (name: string, fn: () => Promise<void>) => Promise<void>;
  summary: () => SuiteResult & { failures: TestFailure[] };
}

export function createTestHarness(suiteTitle: string): TestHarness {
  let passed = 0;
  let failed = 0;
  const failures: TestFailure[] = [];

  console.log(`\n--- ${suiteTitle} ---`);

  return {
    test(name: string, fn: () => void) {
      try {
        fn();
        passed += 1;
        console.log(`  ✓ ${name}`);
      } catch (err: unknown) {
        failed += 1;
        const msg = err instanceof Error ? err.message : String(err);
        failures.push({ name, error: msg });
        console.error(`  ✗ ${name}: ${msg}`);
      }
    },

    async testAsync(name: string, fn: () => Promise<void>) {
      try {
        await fn();
        passed += 1;
        console.log(`  ✓ ${name}`);
      } catch (err: unknown) {
        failed += 1;
        const msg = err instanceof Error ? err.message : String(err);
        failures.push({ name, error: msg });
        console.error(`  ✗ ${name}: ${msg}`);
      }
    },

    summary() {
      console.log(`${suiteTitle}: ${passed} passed, ${failed} failed.`);
      return { passed, failed, failures };
    },
  };
}
