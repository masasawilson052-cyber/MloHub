import assert from 'node:assert/strict';
import { createTestHarness, SuiteResult } from './harness';
import { scrubPii } from '../utils/scrubPii';
import {
  createMonitoringOptions,
  getTracesSampleRate,
  sanitizeSentryBreadcrumb,
  sanitizeSentryEvent,
} from '../lib/monitoring';
import { translate } from '../i18n/translate';
import { loadAreaDictionary } from '../i18n/loader';

export async function runP82MonitoringTests(): Promise<SuiteResult> {
  const h = createTestHarness('P8-2 Monitoring, PII Scrub & ErrorBoundary');

  h.test('1. scrubPii removes +255712345678, 0712 345 678, emails, and JWT', () => {
    const sampleJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMSJ9.sig1234567890';
    const input = `Call +255712345678 or 0712 345 678, email test.user@mlohub.co.tz with token ${sampleJwt}`;
    const out = scrubPii(input);

    assert.equal(out.includes('+255712345678'), false);
    assert.equal(out.includes('0712 345 678'), false);
    assert.equal(out.includes('test.user@mlohub.co.tz'), false);
    assert.equal(out.includes(sampleJwt), false);
    assert.equal(out.includes('[phone]'), true);
    assert.equal(out.includes('[email]'), true);
    assert.equal(out.includes('[token]'), true);
  });

  h.test('2. beforeSend & beforeBreadcrumb scrub PII and remove request bodies', () => {
    const sampleJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcDEF123';
    const opts = createMonitoringOptions('https://public@o1.ingest.sentry.io/1');

    const scrubbedEvent = opts.beforeSend({
      message: 'Failed for +255712345678',
      extra: {
        phone: '0712 345 678',
        email: 'neema@example.com',
        token: sampleJwt,
      },
      request: {
        url: 'https://api.mlohub.co.tz/orders',
        data: { password: 'secret', payerPhone: '+255712345678' },
        cookies: { session: sampleJwt },
        headers: {
          authorization: `Bearer ${sampleJwt}`,
          'x-custom': 'ok',
        },
      },
      user: {
        id: 'hashed_uid_abc',
        email: 'neema@example.com',
      },
    });

    assert.equal(JSON.stringify(scrubbedEvent).includes('+255712345678'), false);
    assert.equal(JSON.stringify(scrubbedEvent).includes('0712 345 678'), false);
    assert.equal(JSON.stringify(scrubbedEvent).includes('neema@example.com'), false);
    assert.equal(JSON.stringify(scrubbedEvent).includes(sampleJwt), false);
    assert.equal(scrubbedEvent.request.data, undefined, 'request.data must be removed');
    assert.equal(scrubbedEvent.request.cookies, undefined, 'request.cookies must be removed');
    assert.deepEqual(scrubbedEvent.user, { id: 'hashed_uid_abc' });

    const scrubbedCrumb = opts.beforeBreadcrumb({
      message: 'User neema@example.com tapped pay with 0712 345 678',
      data: { jwt: sampleJwt },
    });
    assert.equal(JSON.stringify(scrubbedCrumb).includes('neema@example.com'), false);
    assert.equal(JSON.stringify(scrubbedCrumb).includes('0712 345 678'), false);
    assert.equal(JSON.stringify(scrubbedCrumb).includes(sampleJwt), false);
    assert.equal(typeof sanitizeSentryEvent, 'function');
    assert.equal(typeof sanitizeSentryBreadcrumb, 'function');
  });

  h.test('3. tracesSampleRate is 1.0 on staging and 0.1 on production', () => {
    assert.equal(getTracesSampleRate('staging'), 1.0);
    assert.equal(getTracesSampleRate('production'), 0.1);
  });

  await h.testAsync('4. Swahili ErrorBoundary translations and retry state recovery', async () => {
    await loadAreaDictionary('customer', 'sw');
    assert.equal(translate('common.errorBoundary.title', 'sw'), 'Kuna hitilafu imetokea');
    assert.equal(translate('common.errorBoundary.tryAgain', 'sw'), 'Jaribu tena');
    assert.equal(translate('common.errorBoundary.goHome', 'sw'), 'Rudi nyumbani');

    // Simulate ReactErrorBoundary error -> retry lifecycle
    let shouldThrow = true;
    const renderChild = () => {
      if (shouldThrow) throw new Error('Render crash');
      return 'Child recovered';
    };

    let capturedError: Error | null = null;
    const renderTree = () => {
      if (capturedError) {
        return {
          title: translate('common.errorBoundary.title', 'sw'),
          retryLabel: translate('common.errorBoundary.tryAgain', 'sw'),
          retry: () => {
            capturedError = null;
          },
        };
      }
      try {
        return renderChild();
      } catch (err) {
        capturedError = err as Error;
        return {
          title: translate('common.errorBoundary.title', 'sw'),
          retryLabel: translate('common.errorBoundary.tryAgain', 'sw'),
          retry: () => {
            capturedError = null;
          },
        };
      }
    };

    const first = renderTree() as { title: string; retryLabel: string; retry: () => void };
    assert.equal(first.title, 'Kuna hitilafu imetokea');
    assert.equal(first.retryLabel, 'Jaribu tena');

    shouldThrow = false;
    first.retry();
    const second = renderTree();
    assert.equal(second, 'Child recovered');
  });

  return h.summary();
}
