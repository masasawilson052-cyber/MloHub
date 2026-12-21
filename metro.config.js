const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const path = require('path');

const config = getSentryExpoConfig(__dirname);

const appEnv = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();
const isIsolatedBuild = appEnv === 'production' || appEnv === 'staging';

const baseResolveRequest = config.resolver.resolveRequest;
const iconShimPath = path.resolve(__dirname, 'lib/icons/expoVectorIconsShim.js');

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const normalized = String(moduleName || '').replace(/\\/g, '/');
  if (
    normalized === '@expo/vector-icons' &&
    context.originModulePath !== iconShimPath
  ) {
    return {
      type: 'sourceFile',
      filePath: iconShimPath,
    };
  }

  if (isIsolatedBuild) {

    if (
      normalized.endsWith('/auth/demoFallbacks') ||
      normalized.endsWith('/db/demoDbAdapter') ||
      normalized.includes('tools/ui-gallery')
    ) {
      return { type: 'empty' };
    }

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

    // 4. Stub in-memory db/* modules in isolated (production/staging) builds
    if (
      normalized.includes('db/auth/crypto') ||
      normalized.endsWith('/auth/crypto')
    ) {
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, 'lib/stubs/cryptoStub.js'),
      };
    }

    if (normalized.includes('db/realtime/eventEngine')) {
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, 'lib/realtime/eventEngine.ts'),
      };
    }

    if (normalized.includes('db/types') || normalized.endsWith('/db/types')) {
      return {
        type: 'sourceFile',
        filePath: path.resolve(__dirname, 'lib/stubs/typesStub.js'),
      };
    }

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

    if (baseResolveRequest) {
      return baseResolveRequest(context, moduleName, platform);
    }
    return context.resolveRequest(context, moduleName, platform);
  }
  if (baseResolveRequest) {
    return baseResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
