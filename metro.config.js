const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

const appEnv = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();
const isIsolatedBuild = appEnv === 'production' || appEnv === 'staging';

if (isIsolatedBuild) {
  const originalResolveRequest = config.resolver.resolveRequest;

  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const normalized = String(moduleName || '').replace(/\\/g, '/');

    // 1. Stub services/demo/* adapters
    if (
      normalized.includes('services/demo') ||
      normalized.includes('DemoAuthAdapter') ||
      normalized.includes('DemoDiscoveryAdapter') ||
      normalized.includes('DemoOrderPipelineAdapter')
    ) {
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, 'lib/stubs/demoStub.js'),
      };
    }

    // 2. Stub demo/fixtures/*
    if (
      normalized.includes('demo/fixtures') ||
      normalized.endsWith('fixtures/restaurants') ||
      normalized.endsWith('fixtures/users') ||
      normalized.endsWith('fixtures/orders') ||
      normalized.endsWith('fixtures/payments') ||
      normalized.endsWith('fixtures/reservations')
    ) {
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, 'lib/stubs/fixturesStub.js'),
      };
    }

    // 3. Stub any other demo/* UI modules (including demo/DemoAccountsQuickFill)
    if (
      normalized.startsWith('demo/') ||
      normalized.includes('/demo/') ||
      normalized === 'demo' ||
      normalized.endsWith('/DemoAccountsQuickFill') ||
      normalized.endsWith('/OfflineDemoWeb')
    ) {
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, 'lib/stubs/emptyComponent.js'),
      };
    }

    // 4. Stub in-memory db/index, db/seed, db/repositories while keeping
    //    db/types, db/auth/crypto, db/auth/guards, and db/realtime/eventEngine intact.
    if (
      normalized === './db' ||
      normalized === '../db' ||
      normalized === '../../db' ||
      normalized === '../../../db' ||
      normalized === '@/db' ||
      normalized.endsWith('/db') ||
      normalized === './db/index' ||
      normalized === '../db/index' ||
      normalized === '../../db/index' ||
      normalized === '../../../db/index' ||
      normalized === '@/db/index' ||
      normalized.endsWith('/db/index') ||
      normalized.endsWith('/db/seed') ||
      normalized.endsWith('/db/repositories')
    ) {
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, 'lib/stubs/dbProduction.ts'),
      };
    }

    if (originalResolveRequest) {
      return originalResolveRequest(context, moduleName, platform);
    }
    return context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = config;
