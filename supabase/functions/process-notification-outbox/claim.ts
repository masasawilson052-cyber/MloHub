export async function claimOutboxBatch(
  admin: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> },
  workerId: string,
  requestedBatchSize?: number,
) {
  const batchSize = Math.min(Math.max(Number(requestedBatchSize) || 100, 1), 200);
  const { data, error } = await admin.rpc('claim_outbox_events_secure', {
    p_worker_id: workerId,
    p_batch_size: batchSize,
    p_lease_seconds: 60,
  });
  return { events: (Array.isArray(data) ? data : []) as Record<string, any>[], error, batchSize };
}
