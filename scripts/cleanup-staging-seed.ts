/**
 * Cleanup script for staging scale seed rows.
 */
import { createClient } from '@supabase/supabase-js';

const STAGING_REF = 'kjyclojgzeepxksjyzuq';
const PROD_REF = 'rrebkpeumvqffuwtqvje';

async function main() {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (url.includes(PROD_REF) || !url.includes(STAGING_REF)) {
    console.error(`Refused: must target staging (${STAGING_REF}).`);
    process.exit(1);
  }
  if (!serviceKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY required');

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { error: ordErr } = await admin.from('orders').delete().like('order_number', 'SEED-%');
  if (ordErr) throw ordErr;
  const { error: profErr } = await admin.from('profiles').delete().like('email', '%@seed.mlohub.invalid');
  if (profErr) throw profErr;
  console.log('Staging seed rows cleaned up.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
