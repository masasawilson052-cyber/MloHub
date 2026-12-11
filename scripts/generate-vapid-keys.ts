/**
 * Generates a P-256 ECDSA VAPID key pair for Web Push (RFC 8292).
 * NEVER commit the private key! Store VAPID_PRIVATE_KEY ONLY in Supabase secrets.
 */
import crypto from 'node:crypto';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
});

const pubJwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
const privJwk = privateKey.export({ format: 'jwk' }) as { d: string };

const xBuf = Buffer.from(pubJwk.x, 'base64url');
const yBuf = Buffer.from(pubJwk.y, 'base64url');
const rawPublic = Buffer.concat([Buffer.from([0x04]), xBuf, yBuf]);

const vapidPublicKey = rawPublic.toString('base64url');
const vapidPrivateKey = privJwk.d;

console.log('\n=== MLOHUB VAPID KEYS (Web Push, No Firebase Needed) ===\n');
console.log('1) Public key (safe for EXPO_PUBLIC_VAPID_PUBLIC_KEY AND Supabase secret VAPID_PUBLIC_KEY):');
console.log(`   ${vapidPublicKey}\n`);
console.log('2) Private key (SECRET — store ONLY in Supabase Edge Function secret VAPID_PRIVATE_KEY):');
console.log(`   ${vapidPrivateKey}\n`);
console.log('Run in your terminal against staging/production:');
console.log(
  `   supabase secrets set VAPID_PUBLIC_KEY="${vapidPublicKey}" VAPID_PRIVATE_KEY="${vapidPrivateKey}" VAPID_SUBJECT="mailto:support@mlohub.co.tz"\n`
);
