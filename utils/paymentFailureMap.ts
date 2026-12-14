import { translate } from '../i18n/translate';

export type PaymentFailureCategory =
  | 'INSUFFICIENT_FUNDS'
  | 'WRONG_PIN'
  | 'TIMEOUT_NO_RESPONSE'
  | 'USER_CANCELLED'
  | 'NETWORK_BUSY'
  | 'LIMIT_REACHED'
  | 'UNKNOWN';

export type FailureNextAction =
  | 'TRY_AGAIN'
  | 'USE_ANOTHER_METHOD'
  | 'USE_ANOTHER_PHONE'
  | 'CHECK_STATUS';

export interface MappedPaymentFailure {
  category: PaymentFailureCategory;
  titleKey: string;
  bodyKey: string;
  primaryAction: FailureNextAction;
  secondaryActions: FailureNextAction[];
}

/**
 * Maps real SelcomMapper.ts result/status strings and mobile money error messages
 * to canonical customer-friendly failure categories and actionable next steps.
 * Anything unmapped falls back honestly to UNKNOWN with CHECK_STATUS.
 */
export function mapProviderFailure(
  rawCodeOrStatus?: string | null,
  rawMessage?: string | null
): MappedPaymentFailure {
  const combined = `${rawCodeOrStatus || ''} ${rawMessage || ''}`.toLowerCase();

  if (/(insufficient|low balance|not enough|0014|2001)/.test(combined)) {
    return {
      category: 'INSUFFICIENT_FUNDS',
      titleKey: 'payments.failure.insufficient.title',
      bodyKey: 'payments.failure.insufficient.body',
      primaryAction: 'USE_ANOTHER_METHOD',
      secondaryActions: ['USE_ANOTHER_PHONE', 'TRY_AGAIN'],
    };
  }

  if (/(wrong pin|invalid pin|incorrect pin|pin.*fail|2006)/.test(combined)) {
    return {
      category: 'WRONG_PIN',
      titleKey: 'payments.failure.wrongPin.title',
      bodyKey: 'payments.failure.wrongPin.body',
      primaryAction: 'TRY_AGAIN',
      secondaryActions: ['USE_ANOTHER_METHOD'],
    };
  }

  if (/(timeout|timed out|expired|no response|did not respond|1037)/.test(combined)) {
    return {
      category: 'TIMEOUT_NO_RESPONSE',
      titleKey: 'payments.failure.timeout.title',
      bodyKey: 'payments.failure.timeout.body',
      primaryAction: 'TRY_AGAIN',
      secondaryActions: ['CHECK_STATUS', 'USE_ANOTHER_METHOD'],
    };
  }

  if (/(cancelled|canceled|declined by user|user rejected|1032)/.test(combined)) {
    return {
      category: 'USER_CANCELLED',
      titleKey: 'payments.failure.cancelled.title',
      bodyKey: 'payments.failure.cancelled.body',
      primaryAction: 'TRY_AGAIN',
      secondaryActions: ['USE_ANOTHER_METHOD'],
    };
  }

  if (/(busy|network|temporarily|unavailable|503|504|gateway error)/.test(combined)) {
    return {
      category: 'NETWORK_BUSY',
      titleKey: 'payments.failure.networkBusy.title',
      bodyKey: 'payments.failure.networkBusy.body',
      primaryAction: 'TRY_AGAIN',
      secondaryActions: ['USE_ANOTHER_METHOD'],
    };
  }

  if (/(limit|exceeded|maximum|daily limit)/.test(combined)) {
    return {
      category: 'LIMIT_REACHED',
      titleKey: 'payments.failure.limitReached.title',
      bodyKey: 'payments.failure.limitReached.body',
      primaryAction: 'USE_ANOTHER_METHOD',
      secondaryActions: ['USE_ANOTHER_PHONE'],
    };
  }

  return {
    category: 'UNKNOWN',
    titleKey: 'payments.failure.unknown.title',
    bodyKey: 'payments.failure.unknown.body',
    primaryAction: 'CHECK_STATUS',
    secondaryActions: ['TRY_AGAIN', 'USE_ANOTHER_METHOD'],
  };
}

export function getUssdFallbackText(methodCode: string, lang: 'en' | 'sw'): string {
  const norm = String(methodCode || '').toUpperCase();
  if (norm.includes('AIRTEL')) return translate('payments.waiting.ussdAirtel', lang);
  if (norm.includes('MIXX') || norm.includes('TIGO') || norm.includes('YAS')) {
    return translate('payments.waiting.ussdMixx', lang);
  }
  if (norm.includes('HALO')) return translate('payments.waiting.ussdHalopesa', lang);
  return translate('payments.waiting.ussdMpesa', lang);
}
