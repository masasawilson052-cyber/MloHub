export { RealtimeEventEngine } from '../realtime/eventEngine';
export { resolvePortalAccess } from '../portalAccess';

export const CryptoEngine = {
  hashPassword: () => '',
  verifyPassword: () => false,
};

const createNoopDb = (): any =>
  new Proxy(
    {},
    {
      get: () => () => Promise.resolve(null),
    },
  );

export const MloHubDB: any = createNoopDb();
