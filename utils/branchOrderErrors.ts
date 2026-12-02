/**
 * Maps server branch availability error codes from create_order_secure
 * (BRANCH_NOT_ACCEPTING_ORDERS, BRANCH_CLOSED_NOW) into friendly bilingual messages.
 */

export function isBranchUnavailableError(rawMessage?: string | null): boolean {
  if (!rawMessage) return false;
  return (
    rawMessage.includes('BRANCH_NOT_ACCEPTING_ORDERS') ||
    rawMessage.includes('BRANCH_CLOSED_NOW')
  );
}

export function formatBranchUnavailableMessage(params: {
  restaurantName?: string | null;
  language: 'en' | 'sw';
  errorCode?: string | null;
}): string {
  const { restaurantName, language, errorCode } = params;
  const name = (restaurantName || '').trim();
  const isClosedHours = Boolean(errorCode && errorCode.includes('BRANCH_CLOSED_NOW'));

  if (language === 'sw') {
    if (name) {
      return isClosedHours
        ? `${name} imefungwa kwa sasa na hapokei maagizo.`
        : `${name} hapokei maagizo kwa sasa.`;
    }
    return isClosedHours
      ? 'Mgahawa huu umefungwa kwa sasa na haupokei maagizo.'
      : 'Mgahawa huu haupokei maagizo kwa sasa.';
  }

  if (name) {
    return isClosedHours
      ? `${name} is closed right now and isn't taking orders.`
      : `${name} isn't taking orders right now.`;
  }
  return isClosedHours
    ? "This restaurant is closed right now and isn't taking orders."
    : "This restaurant isn't taking orders right now.";
}

export function translateCheckoutError(
  rawError: unknown,
  restaurantName: string | undefined,
  language: 'en' | 'sw'
): string {
  const msg =
    typeof rawError === 'string'
      ? rawError
      : rawError instanceof Error
      ? rawError.message
      : String((rawError as any)?.message || '');

  if (isBranchUnavailableError(msg)) {
    return formatBranchUnavailableMessage({
      restaurantName,
      language,
      errorCode: msg,
    });
  }

  if (msg.includes('DAILY_LIMIT_REACHED')) {
    return language === 'sw'
      ? 'Samahani, sehemu za leo za chakula hiki zimeisha au hazitoshi kwa idadi uliyochagua.'
      : 'Sorry, this dish has reached its daily portion limit for today.';
  }

  return msg;
}
