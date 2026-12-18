import { authStorage } from './authStorage';
import type { SupabaseClient } from '@supabase/supabase-js';
import { runtimeConfig } from './runtimeConfig';

// Demo mode is isolated even if a developer has real credentials in .env.local.
const rawUrl = runtimeConfig.isDemo ? '' : (process.env.EXPO_PUBLIC_SUPABASE_URL || '').trim();
const rawAnonKey = runtimeConfig.isDemo ? '' : (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '').trim();

const PLACEHOLDER_URL_PATTERNS = [
  'your-project',
  'your-supabase-url',
  'sandbox.supabase.co',
  'placeholder.supabase.co',
  'example.supabase.co',
];

const PLACEHOLDER_KEY_PATTERNS = [
  'your-anon-key',
  'sandbox-anon-key',
  'your_local_publishable_key',
  'paste_your_local_publishable_key',
  'paste_your',
  'placeholder',
  'your-key',
];

export const isSupabaseConfigured = (): boolean => {
  if (!rawUrl || !rawAnonKey) return false;

  const lowerUrl = rawUrl.toLowerCase();
  const isHttpOrHttps = lowerUrl.startsWith('http://') || lowerUrl.startsWith('https://');
  if (!isHttpOrHttps) return false;
  if (PLACEHOLDER_URL_PATTERNS.some((pattern) => lowerUrl.includes(pattern))) return false;

  const lowerKey = rawAnonKey.toLowerCase();
  if (PLACEHOLDER_KEY_PATTERNS.some((pattern) => lowerKey.includes(pattern))) return false;
  if (rawAnonKey.length < 20) return false;
  if (rawAnonKey.startsWith('sb_secret_')) return false;
  try {
    if (rawAnonKey.startsWith('eyJ')) {
      const payload = JSON.parse(atob(rawAnonKey.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (payload.role !== 'anon') return false;
    }
  } catch {
    return false;
  }

  return true;
};

// CRITICAL SECURITY ENFORCEMENT:
// If the runtime mode requires a real Supabase instance (production, staging, development),
// missing or placeholder Supabase credentials must FAIL CLOSED immediately.
if (runtimeConfig.requiresRealSupabase && !isSupabaseConfigured()) {
  throw new Error(
    `[MLOHUB CRITICAL CONFIG ERROR] Runtime mode "${runtimeConfig.mode}" requires a real, non-placeholder Supabase instance.\n` +
      `EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY must be valid and non-placeholder.\n` +
      `For local development, connect to local Supabase (e.g., http://127.0.0.1:54321).\n` +
      `Silent fallback to local mock data is strictly prohibited in ${runtimeConfig.mode} mode.`
  );
}

const activeUrl = isSupabaseConfigured() ? rawUrl : 'https://placeholder.supabase.co';
const activeAnonKey = isSupabaseConfigured() ? rawAnonKey : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.placeholder';

let isWebPlatform = typeof window !== 'undefined' && typeof document !== 'undefined';
try {
  if (typeof navigator !== 'undefined' && (navigator as { product?: string }).product === 'ReactNative') {
    isWebPlatform = false;
  }
} catch {
  // Keep browser detection
}

const useWebRealtimeWorker = isWebPlatform && typeof Worker !== 'undefined';

let clientInstance: SupabaseClient | null = null;
let clientPromise: Promise<SupabaseClient> | null = null;

export function getSupabaseClientAsync(): Promise<SupabaseClient> {
  if (clientInstance) return Promise.resolve(clientInstance);
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) => {
      clientInstance = createClient(activeUrl, activeAnonKey, {
        auth: {
          storage: authStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: typeof window !== 'undefined',
          flowType: 'pkce',
        },
        ...(useWebRealtimeWorker ? { realtime: { worker: true } } : {}),
      });
      return clientInstance;
    });
  }
  return clientPromise;
}

function createChainProxy(exec: (_client: SupabaseClient) => unknown): unknown {
  const steps: Array<{ prop: string | symbol; args: unknown[] }> = [];
  const run = async () => {
    const client = await getSupabaseClientAsync();
    let target: unknown = exec(client);
    for (const step of steps) {
      const fn = (target as Record<string | symbol, (..._a: unknown[]) => unknown>)[step.prop];
      target = fn.apply(target, step.args);
    }
    return await (target as PromiseLike<unknown>);
  };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') {
          return (onFulfilled?: (_v: unknown) => unknown, onRejected?: (_e: unknown) => unknown) =>
            run().then(onFulfilled, onRejected);
        }
        if (prop === 'catch') {
          return (onRejected?: (_e: unknown) => unknown) => run().catch(onRejected);
        }
        if (prop === 'finally') {
          return (onFinally?: () => void) => run().finally(onFinally);
        }
        return (...args: unknown[]) => {
          steps.push({ prop, args });
          return proxy;
        };
      },
    }
  );
  return proxy;
}

const lazyAuth = new Proxy(
  {},
  {
    get(_t, prop) {
      if (prop === 'onAuthStateChange') {
        return (callback: Parameters<SupabaseClient['auth']['onAuthStateChange']>[0]) => {
          let cancelled = false;
          let realSub: { unsubscribe: () => void } | null = null;
          void getSupabaseClientAsync()
            .then((client) => {
              if (cancelled) return;
              const res = client.auth.onAuthStateChange(callback);
              realSub = res?.data?.subscription ?? null;
              if (cancelled && realSub) realSub.unsubscribe();
            })
            .catch(() => {});
          return {
            data: {
              subscription: {
                unsubscribe: () => {
                  cancelled = true;
                  realSub?.unsubscribe();
                },
              },
            },
          };
        };
      }
      if (prop === 'mfa') {
        return new Proxy(
          {},
          {
            get(_mt, mfaProp) {
              return async (...args: unknown[]) => {
                const client = await getSupabaseClientAsync();
                const fn = (client.auth.mfa as unknown as Record<string | symbol, (..._a: unknown[]) => unknown>)[mfaProp];
                return fn.apply(client.auth.mfa, args);
              };
            },
          }
        );
      }
      if (prop === 'startAutoRefresh' || prop === 'stopAutoRefresh') {
        return () => {
          void getSupabaseClientAsync()
            .then((client) => {
              (client.auth[prop] as () => void)();
            })
            .catch(() => {});
        };
      }
      return async (...args: unknown[]) => {
        const client = await getSupabaseClientAsync();
        const fn = (client.auth as unknown as Record<string | symbol, (..._a: unknown[]) => unknown>)[prop];
        return fn.apply(client.auth, args);
      };
    },
  }
);

const lazyFunctions = {
  invoke: async (functionName: string, options?: Parameters<SupabaseClient['functions']['invoke']>[1]) => {
    const client = await getSupabaseClientAsync();
    return client.functions.invoke(functionName, options);
  },
};

/** Public object URL, built without loading the client (same shape as storage-js getPublicUrl). */
export function buildStoragePublicUrl(bucketId: string, path: string): string {
  const base = activeUrl.replace(/\/+$/, '');
  const cleanPath = String(path).replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
  return `${base}/storage/v1/object/public/${bucketId}/${cleanPath}`;
}

const lazyStorage = {
  from: (bucketId: string) => {
    const chain = createChainProxy((client) => client.storage.from(bucketId)) as object;
    // getPublicUrl is synchronous in supabase-js; a deferred proxy would return undefined data.
    return new Proxy(chain, {
      get(target, prop) {
        if (prop === 'getPublicUrl') {
          return (path: string) => ({ data: { publicUrl: buildStoragePublicUrl(bucketId, path) } });
        }
        return Reflect.get(target, prop);
      },
    });
  },
};

function createLazyChannel(name: string, opts?: unknown) {
  const ops: Array<{ method: 'on' | 'subscribe'; args: unknown[] }> = [];
  let realChannel: unknown = null;
  let removed = false;
  const connect = () => {
    void getSupabaseClientAsync()
      .then((client) => {
        if (removed) return;
        let ch: unknown = (client.channel as (..._a: unknown[]) => unknown)(name, opts);
        for (const op of ops) {
          ch = (ch as Record<string, (..._a: unknown[]) => unknown>)[op.method].apply(ch, op.args);
        }
        realChannel = ch;
        if (removed && realChannel) {
          void (client.removeChannel as (_c: unknown) => Promise<unknown>)(realChannel);
        }
      })
      .catch(() => {});
  };
  const chProxy: Record<string, unknown> = {
    on: (...args: unknown[]) => {
      ops.push({ method: 'on', args });
      return chProxy;
    },
    subscribe: (...args: unknown[]) => {
      ops.push({ method: 'subscribe', args });
      connect();
      return chProxy;
    },
    __markRemoved: () => {
      removed = true;
      if (realChannel && clientInstance) {
        void (clientInstance.removeChannel as (_c: unknown) => Promise<unknown>)(realChannel);
      }
    },
  };
  return chProxy;
}

export const supabase = {
  from: (relation: string) => createChainProxy((client) => client.from(relation)),
  rpc: (fn: string, args?: Record<string, unknown>, options?: Record<string, unknown>) =>
    createChainProxy((client) => client.rpc(fn, args, options)),
  auth: lazyAuth,
  functions: lazyFunctions,
  storage: lazyStorage,
  channel: (name: string, opts?: unknown) => createLazyChannel(name, opts),
  removeChannel: async (ch: unknown) => {
    if (ch && typeof (ch as { __markRemoved?: () => void }).__markRemoved === 'function') {
      (ch as { __markRemoved: () => void }).__markRemoved();
      return 'ok';
    }
    const client = await getSupabaseClientAsync();
    return client.removeChannel(ch as Parameters<SupabaseClient['removeChannel']>[0]);
  },
} as unknown as SupabaseClient;

// Auto-refresh tokens when app is active in foreground on native platforms
try {
  if (typeof navigator !== 'undefined' && (navigator as { product?: string }).product === 'ReactNative') {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { AppState, Platform } = require('react-native');
    if (Platform && Platform.OS !== 'web') {
      AppState.addEventListener('change', (state: string) => {
        if (state === 'active') {
          supabase.auth.startAutoRefresh();
        } else {
          supabase.auth.stopAutoRefresh();
        }
      });
    }
  }
} catch {
  // Graceful no-op in headless test or web environments
}
