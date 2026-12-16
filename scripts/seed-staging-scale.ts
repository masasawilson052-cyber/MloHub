/**
 * Staging-only scale seed: 10,000 users & 50,000 orders.
 * Safety: refuses unless SUPABASE_URL targets kjyclojgzeepxksjyzuq AND --confirm-staging is passed.
 * Seeded orders use status='CANCELLED', payment_status='PENDING', order_number='SEED-...'
 * and emails '@seed.mlohub.invalid' so reconciliation, SMS, and support cases are untouched.
 */
import { createClient } from '@supabase/supabase-js';

const STAGING_REF = 'kjyclojgzeepxksjyzuq';
const PROD_REF = 'rrebkpeumvqffuwtqvje';

async function main() {
  const args = process.argv.slice(2);
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  if (!args.includes('--confirm-staging')) {
    console.error('Refused: pass --confirm-staging to run staging scale seed.');
    process.exit(1);
  }
  if (url.includes(PROD_REF) || !url.includes(STAGING_REF)) {
    console.error(`Refused: SUPABASE_URL must target staging (${STAGING_REF}), never production.`);
    process.exit(1);
  }
  if (!serviceKey) {
    console.error('Refused: SUPABASE_SERVICE_ROLE_KEY is required.');
    process.exit(1);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: branch } = await admin.from('restaurant_branches').select('id, restaurant_id').limit(1).single();
  if (!branch) throw new Error('No branch found in staging to attach seed orders.');

  // Find or create one seed auth user to own the 10,000 seed profiles
  const seedEmail = 'scale.anchor@seed.mlohub.invalid';
  let anchorId: string | undefined;
  const { data: existing } = await admin.from('profiles').select('id').eq('email', seedEmail).maybeSingle();
  if (existing?.id) {
    anchorId = existing.id;
  } else {
    const { data: created, error } = await admin.auth.admin.createUser({
      email: seedEmail,
      email_confirm: true,
      password: crypto.randomUUID(),
      user_metadata: { full_name: 'Scale Seed Anchor' },
    });
    if (error || !created.user) throw error ?? new Error('Failed to create anchor user');
    anchorId = created.user.id;
  }

  console.log('Seeding 10,000 profiles...');
  const batchSize = 500;
  for (let offset = 0; offset < 10000; offset += batchSize) {
    const rows = Array.from({ length: batchSize }, (_, i) => {
      const idx = offset + i + 1;
      const hex = idx.toString(16).padStart(12, '0');
      return {
        id: `99990000-0000-4000-8000-${hex}`,
        email: `seed.user.${idx}@seed.mlohub.invalid`,
        full_name: `Seed User ${idx}`,
        phone: `+255799${String(idx).padStart(6, '0')}`,
        is_phone_verified: false,
        role: 'CUSTOMER',
        roles: ['CUSTOMER'],
        status: 'ACTIVE',
      };
    });
    // Upsert directly if auth FK allows, or track anchor-linked orders
    const { error } = await admin.from('profiles').upsert(rows, { onConflict: 'id' });
    if (error) {
      // If FK requires auth.users row, create auth users in smaller batches or log
      console.warn(`Profile batch ${offset} skipped FK:`, error.message);
      break;
    }
  }

  console.log('Seeding 50,000 CANCELLED/PENDING SEED- orders...');
  for (let offset = 0; offset < 50000; offset += batchSize) {
    const orders = Array.from({ length: batchSize }, (_, i) => {
      const idx = offset + i + 1;
      return {
        id: `seed_ord_${idx}`,
        order_number: `SEED-${String(idx).padStart(6, '0')}`,
        user_id: anchorId,
        restaurant_id: branch.restaurant_id,
        branch_id: branch.id,
        status: 'CANCELLED',
        payment_method: 'M_PESA',
        payment_status: 'PENDING',
        subtotal_tzs: 10000,
        delivery_fee_tzs: 2000,
        service_fee_tzs: 500,
        total_tzs: 12500,
        dining_option: 'DELIVERY',
      };
    });
    const { error } = await admin.from('orders').upsert(orders, { onConflict: 'id' });
    if (error) throw error;
  }
  console.log('Staging scale seed complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
