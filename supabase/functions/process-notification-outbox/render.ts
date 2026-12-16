export interface TemplateRow {
  event_type: string;
  channel: 'IN_APP' | 'PUSH' | 'SMS' | 'EMAIL';
  locale: 'en' | 'sw';
  title_template: string;
  body_template: string;
  allowlisted_keys?: string[];
  version?: number;
}

export function renderTemplate(template: string, payload: Record<string, unknown>): string {
  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key: string) => {
    const val = payload[key];
    return val == null ? '' : String(val);
  });
}

export function selectTemplateEventKey(eventType: string, payload: Record<string, unknown>): string {
  if (eventType === 'ORDER_CANCELLED' && payload.cancellation_reason === 'NOT_ACCEPTED_IN_TIME') {
    return 'ORDER_CANCELLED_NOT_ACCEPTED_IN_TIME';
  }
  return eventType;
}

export function renderBilingualTemplates(
  rows: TemplateRow[],
  channel: 'IN_APP' | 'PUSH',
  payload: Record<string, unknown>,
): { titleEn: string; titleSw: string; bodyEn: string; bodySw: string; hasTemplate: boolean } {
  const enRow = rows.find((r) => r.channel === channel && r.locale === 'en') || rows.find((r) => r.channel === 'IN_APP' && r.locale === 'en');
  const swRow = rows.find((r) => r.channel === channel && r.locale === 'sw') || rows.find((r) => r.channel === 'IN_APP' && r.locale === 'sw');

  if (!enRow && !swRow) {
    return {
      titleEn: String(payload.title_en || 'MloHub Update'),
      titleSw: String(payload.title_sw || 'Taarifa ya MloHub'),
      bodyEn: String(payload.body_en || 'You have a new update on MloHub.'),
      bodySw: String(payload.body_sw || 'Una taarifa mpya kwenye MloHub.'),
      hasTemplate: false,
    };
  }

  const resolvedEnTitle = enRow ? renderTemplate(enRow.title_template, payload) : renderTemplate(swRow!.title_template, payload);
  const resolvedSwTitle = swRow ? renderTemplate(swRow.title_template, payload) : resolvedEnTitle;
  const resolvedEnBody = enRow ? renderTemplate(enRow.body_template, payload) : renderTemplate(swRow!.body_template, payload);
  const resolvedSwBody = swRow ? renderTemplate(swRow.body_template, payload) : resolvedEnBody;

  return {
    titleEn: resolvedEnTitle,
    titleSw: resolvedSwTitle,
    bodyEn: resolvedEnBody,
    bodySw: resolvedSwBody,
    hasTemplate: true,
  };
}

export function formatEATTime(isoString?: string | null): string {
  if (!isoString) return '--:--';
  const d = new Date(isoString);
  return d.toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Dar_es_Salaam',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
