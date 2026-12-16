import {
  renderTemplate,
  renderBilingualTemplates,
  selectTemplateEventKey,
  TemplateRow,
} from '../supabase/functions/process-notification-outbox/render';
import { buildTargetUrl } from '../supabase/functions/process-notification-outbox/route';
import {
  buildExpoDeliveryIdempotencyKey,
  buildExpoHeaders,
  chunkExpoMessages,
  mapExpoTicketToDeliveryStatus,
} from '../supabase/functions/process-notification-outbox/channels/pushLogic';
import {
  chunkReceiptIds,
  mapReceiptOutcome,
} from '../supabase/functions/check-push-receipts/receiptLogic';

export async function runNotificationsCommunicationTestSuite() {
  let passed = 0;
  let failed = 0;

  const assert = (condition: boolean, testName: string) => {
    if (condition) {
      console.log(`  ✓ ${testName}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${testName}`);
      failed++;
    }
  };

  console.log('\n================================================================');
  console.log('🧪 P6-0: NOTIFICATION WORKER & EXPO RECEIPTS UNIT TESTS');
  console.log('================================================================\n');

  // 1. 250 tokens -> 3 chunks (100, 100, 50)
  const tokens = Array.from({ length: 250 }, (_, i) => ({ to: `ExponentPushToken[t_${i}]` }));
  const chunks = chunkExpoMessages(tokens, 100);
  assert(
    chunks.length === 3 && chunks[0].length === 100 && chunks[1].length === 100 && chunks[2].length === 50,
    '250 Expo tokens split into 3 chunks (100, 100, 50)',
  );

  // 2. Expo headers include Bearer token when set
  const withAuth = buildExpoHeaders('expo_secret_123');
  const withoutAuth = buildExpoHeaders(null);
  assert(
    withAuth.Authorization === 'Bearer expo_secret_123' && !withoutAuth.Authorization,
    'Expo headers include Bearer token only when EXPO_ACCESS_TOKEN is set',
  );

  // 3. Delivery idempotency key format
  assert(
    buildExpoDeliveryIdempotencyKey('evt_1', 'usr_1', 'tok_1') === 'evt_1:usr_1:PUSH:tok_1',
    'Expo delivery idempotency key follows <event_id>:<user_id>:PUSH:<token_id>',
  );

  // 4. Ticket status mapping
  const okTicket = mapExpoTicketToDeliveryStatus({ status: 'ok', id: 'ticket_1' });
  const unregisteredTicket = mapExpoTicketToDeliveryStatus({
    status: 'error',
    details: { error: 'DeviceNotRegistered' },
  });
  assert(
    okTicket.status === 'PROVIDER_ACCEPTED' && okTicket.providerMessageId === 'ticket_1' && !okTicket.revokeToken,
    'OK Expo ticket maps to PROVIDER_ACCEPTED and keeps token',
  );
  assert(
    unregisteredTicket.status === 'FAILED_PERMANENT' && unregisteredTicket.revokeToken,
    'DeviceNotRegistered Expo ticket maps to FAILED_PERMANENT and revokes token',
  );

  // 5. Receipt chunking (1000) & outcome mapping
  const receiptChunks = chunkReceiptIds(Array.from({ length: 1200 }, (_, i) => `r_${i}`), 1000);
  assert(receiptChunks.length === 2 && receiptChunks[0].length === 1000 && receiptChunks[1].length === 200, 'Receipt IDs chunk at 1,000');

  const okReceipt = mapReceiptOutcome({ status: 'ok' });
  const badReceipt = mapReceiptOutcome({ status: 'error', details: { error: 'DeviceNotRegistered' } });
  assert(okReceipt?.status === 'PROVIDER_DELIVERED' && !okReceipt.revokeToken, 'OK receipt -> PROVIDER_DELIVERED, keeps token');
  assert(badReceipt?.status === 'FAILED_PERMANENT' && badReceipt.revokeToken, 'DeviceNotRegistered receipt -> FAILED_PERMANENT, revokes token');

  // 6. Bilingual rendering (en and sw differ) & NOT_ACCEPTED_IN_TIME template variant
  const sampleRows: TemplateRow[] = [
    {
      event_type: 'ORDER_READY',
      channel: 'PUSH',
      locale: 'en',
      title_template: '{{restaurant_name}}: your order is ready, {{ready_time_eat}}',
      body_template: 'Order #{{order_number}} is packed and ready.',
    },
    {
      event_type: 'ORDER_READY',
      channel: 'PUSH',
      locale: 'sw',
      title_template: '{{restaurant_name}}: oda yako iko tayari, {{ready_time_eat}}',
      body_template: 'Oda #{{order_number}} imefungwa na iko tayari.',
    },
  ];
  const rendered = renderBilingualTemplates(sampleRows, 'PUSH', {
    restaurant_name: 'Mama Ntilie',
    ready_time_eat: '13:40',
    order_number: 'MLO-101',
  });
  assert(
    rendered.titleEn === 'Mama Ntilie: your order is ready, 13:40' &&
      rendered.titleSw === 'Mama Ntilie: oda yako iko tayari, 13:40' &&
      rendered.titleEn !== rendered.titleSw,
    'en and sw rendered titles differ and use server-formatted EAT time',
  );

  assert(
    selectTemplateEventKey('ORDER_CANCELLED', { cancellation_reason: 'NOT_ACCEPTED_IN_TIME' }) ===
      'ORDER_CANCELLED_NOT_ACCEPTED_IN_TIME',
    'NOT_ACCEPTED_IN_TIME selects dedicated template variant',
  );

  // 7. URL builder from SQL route template
  assert(
    buildTargetUrl('/restaurant-portal?order={{order_number}}', { order_number: 'MLO-77' }) ===
      '/restaurant-portal?order=MLO-77',
    'buildTargetUrl interpolates SQL route url_template',
  );

  console.log(`\n✅ P6-0 Notification Worker Suite Complete: ${passed} Passed | ${failed} Failed`);
  return { passed, failed };
}
