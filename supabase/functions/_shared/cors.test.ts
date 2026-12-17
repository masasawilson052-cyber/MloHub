import { corsHeadersFor, parseAllowedOriginsEnv } from './cors.ts';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

Deno.test('corsHeadersFor allows native requests without Origin header', () => {
  const req = new Request('https://example.com', { method: 'POST' });
  const headers = corsHeadersFor(req, { appEnv: 'production' });
  assert(headers['Access-Control-Allow-Origin'] === '*', 'Expected wildcard for native request');
});

Deno.test('corsHeadersFor allows built-in MloHub origin and rejects foreign origin', () => {
  const okReq = new Request('https://example.com', {
    headers: { origin: 'https://mlohub.co.tz' },
  });
  const okHeaders = corsHeadersFor(okReq, { appEnv: 'production', allowedOrigins: '' });
  assert(okHeaders['Access-Control-Allow-Origin'] === 'https://mlohub.co.tz', 'Built-in origin must echo');

  const badReq = new Request('https://example.com', {
    headers: { origin: 'https://evil.example.com' },
  });
  const badHeaders = corsHeadersFor(badReq, { appEnv: 'production', allowedOrigins: '' });
  assert(badHeaders['Access-Control-Allow-Origin'] === 'https://mlohub.co.tz', 'Foreign origin must fail closed');
});

Deno.test('corsHeadersFor allows localhost only outside production', () => {
  const localReq = new Request('https://example.com', {
    headers: { origin: 'http://localhost:8081' },
  });
  const devHeaders = corsHeadersFor(localReq, { appEnv: 'staging', allowedOrigins: '' });
  assert(devHeaders['Access-Control-Allow-Origin'] === 'http://localhost:8081', 'Staging must allow localhost');

  const prodHeaders = corsHeadersFor(localReq, { appEnv: 'production', allowedOrigins: '' });
  assert(prodHeaders['Access-Control-Allow-Origin'] === 'https://mlohub.co.tz', 'Production must block localhost');
});

Deno.test('parseAllowedOriginsEnv rejects wildcards and non-https schemes', () => {
  const parsed = parseAllowedOriginsEnv('https://mlohub--staging.expo.app, https://*.expo.app, http://insecure.test');
  assert(parsed.length === 1 && parsed[0] === 'https://mlohub--staging.expo.app', 'Only exact https origin allowed');
});
