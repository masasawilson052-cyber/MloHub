import {
  addMonitoringBreadcrumb,
  captureMonitoringException,
  captureMonitoringMessage,
} from './monitoring';
import { scrubPii, scrubUnknownPii } from '../utils/scrubPii';

function isProductionEnv(): boolean {
  const appEnv = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();
  return appEnv === 'production' || process.env.NODE_ENV === 'production';
}

function formatArgs(args: unknown[]): { text: string; extra?: Record<string, unknown> } {
  if (args.length === 0) return { text: '' };
  const first = args[0];
  const text = typeof first === 'string' ? scrubPii(first) : scrubPii(String(first));
  if (args.length === 1) return { text };
  return {
    text,
    extra: scrubUnknownPii({ details: args.slice(1) }) as Record<string, unknown>,
  };
}

export const log = {
  debug(message: string, ...args: unknown[]): void {
    if (isProductionEnv()) return;
    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      // eslint-disable-next-line no-console
      console.debug(scrubPii(message), ...args.map((a) => scrubUnknownPii(a)));
    }
  },

  info(message: string, ...args: unknown[]): void {
    const clean = scrubPii(message);
    const { extra } = formatArgs(args);
    addMonitoringBreadcrumb(clean, 'log', 'info', extra);
    if (!isProductionEnv() && typeof console !== 'undefined' && typeof console.info === 'function') {
      // eslint-disable-next-line no-console
      console.info(clean, ...args.map((a) => scrubUnknownPii(a)));
    }
  },

  warn(message: string, ...args: unknown[]): void {
    const clean = scrubPii(message);
    const { extra } = formatArgs(args);
    addMonitoringBreadcrumb(clean, 'log', 'warning', extra);
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      // eslint-disable-next-line no-console
      console.warn(clean, ...args.map((a) => scrubUnknownPii(a)));
    }
  },

  error(message: string, errorOrDetail?: unknown, ...rest: unknown[]): void {
    const clean = scrubPii(message);
    const { extra } = formatArgs(rest);
    if (errorOrDetail instanceof Error) {
      captureMonitoringException(errorOrDetail, { message: clean, ...extra });
    } else if (errorOrDetail !== undefined) {
      captureMonitoringMessage(clean, 'error', { detail: scrubUnknownPii(errorOrDetail), ...extra });
    } else {
      captureMonitoringMessage(clean, 'error', extra);
    }
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      // eslint-disable-next-line no-console
      console.error(clean, scrubUnknownPii(errorOrDetail), ...rest.map((a) => scrubUnknownPii(a)));
    }
  },
};
