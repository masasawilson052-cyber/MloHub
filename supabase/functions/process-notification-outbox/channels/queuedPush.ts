import {
  buildExpoHeaders,
  chunkExpoMessages,
  ExpoPushMessage,
  ExpoPushTicket,
  mapExpoTicketToDeliveryStatus,
} from './pushLogic.ts';

export async function drainDueQueuedPushDeliveries(
  admin: any,
  expoAccessToken?: string | null,
): Promise<number> {
  const nowIso = new Date().toISOString();
  const { data: dueRows, error } = await admin
    .from('notification_deliveries')
    .select('id, recipient_address, rendered_title, rendered_body, provider_response, attempt_count')
    .eq('channel', 'PUSH')
    .eq('status', 'QUEUED')
    .lte('next_attempt_at', nowIso)
    .order('next_attempt_at', { ascending: true })
    .limit(100);

  if (error || !dueRows || dueRows.length === 0) return 0;

  const messages: ExpoPushMessage[] = dueRows.map((row: any) => {
    const meta = (row.provider_response || {}) as Record<string, any>;
    return {
      to: row.recipient_address,
      title: row.rendered_title || '',
      body: row.rendered_body || '',
      data: {
        orderId: meta.aggregateId,
        orderNumber: meta.orderNumber,
        eventType: meta.eventType,
        url: meta.targetUrl || '/notifications',
      },
      channelId: meta.channelId || 'staff',
      sound: meta.sound || 'default',
      priority: ['CRITICAL', 'HIGH'].includes(String(meta.priority || '')) ? 'high' : 'default',
    };
  });

  const rowChunks = chunkExpoMessages(dueRows, 100);
  const msgChunks = chunkExpoMessages(messages, 100);
  const headers = buildExpoHeaders(expoAccessToken);
  let sentCount = 0;

  for (let c = 0; c < msgChunks.length; c++) {
    try {
      const pushRes = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers,
        body: JSON.stringify(msgChunks[c]),
      });
      const pushJson = await pushRes.json().catch(() => ({}));
      const tickets: ExpoPushTicket[] = Array.isArray(pushJson?.data)
        ? pushJson.data
        : pushJson?.data
        ? [pushJson.data]
        : [];

      const attemptIso = new Date().toISOString();
      for (let i = 0; i < rowChunks[c].length; i++) {
        const row = rowChunks[c][i] as any;
        const mapped = mapExpoTicketToDeliveryStatus(tickets[i]);
        await admin
          .from('notification_deliveries')
          .update({
            status: mapped.status,
            provider_message_id: mapped.providerMessageId,
            error_code: mapped.errorCode,
            error_message: mapped.errorMessage,
            last_attempt_at: attemptIso,
            attempt_count: Number(row.attempt_count || 0) + 1,
            next_attempt_at: null,
            updated_at: attemptIso,
          })
          .eq('id', row.id)
          .eq('status', 'QUEUED');

        if (mapped.status === 'PROVIDER_ACCEPTED') sentCount += 1;
      }
    } catch {
      // Leave QUEUED for next run if Expo network call fails
    }
  }

  return sentCount;
}
