export type PlatformSwitchKey =
  | 'ORDERS_PAUSED'
  | 'PAUSED_ZONES'
  | 'PAYMENT_METHOD'
  | 'CUSTOMER_BANNER'
  | 'RESTAURANT_APPLICATIONS'
  | 'MAINTENANCE_MODE';

export interface CustomerBannerState {
  enabled: boolean;
  textEn: string;
  textSw: string;
  endsAt: string | null;
}

export interface SupportContactInfo {
  phone: string;
  whatsapp: string;
  email: string;
  hours: string;
}

export interface PublicPlatformSwitches {
  maintenanceMode: boolean;
  ordersPaused: boolean;
  pausedZones: string[];
  disabledPaymentMethods: string[];
  restaurantApplicationsEnabled: boolean;
  phoneLoginEnabled: boolean;
  customerBanner: CustomerBannerState;
  supportContact: SupportContactInfo;
  updatedAt: string;
}

export interface PlatformIncident {
  id: string;
  switchKey: string;
  scopeValue: string | null;
  status: 'OPEN' | 'CLOSED';
  openedBy?: string | null;
  openedByName: string;
  openedAt: string;
  openReason: string;
  closedBy?: string | null;
  closedByName?: string | null;
  closedAt?: string | null;
  closeNote?: string | null;
  metadata?: Record<string, any>;
}

export interface CronHealthItem {
  jobName: string;
  labelEn: string;
  labelSw: string;
  scheduleUtc?: string;
  eatTimeLabel?: string;
  expectedIntervalMinutes: number;
  needsVault?: boolean;
  isScheduled?: boolean;
  lastSuccessAt: string | null;
  missedRuns: number;
  status: 'GREEN' | 'AMBER' | 'RED' | 'NOT_SCHEDULED';
  lastError: string | null;
}

export interface CronSummaryTelemetry {
  scheduled: number;
  expected: number;
  pgCronInstalled: boolean;
  pgNetInstalled: boolean;
  vaultReady: boolean;
  vault: {
    PROJECT_URL: boolean;
    NOTIFICATION_WORKER_SECRET: boolean;
  };
}

export interface OutboxHttpTelemetry {
  lastStatusCode: number | null;
  lastError: string | null;
  failures1h: number;
}

export interface OutboxHealthTelemetry {
  pendingCount: number;
  processingCount: number;
  failedLastHour: number;
  deadLetterCount: number;
  smsFailuresLastHour: number;
}

export interface PaymentMethodErrorRate {
  method: string;
  totalAttempts: number;
  failedCount: number;
  errorRatePct: number;
}

export interface Payments30mTelemetry {
  totalAttempts: number;
  failedCount: number;
  errorRatePct: number;
  byMethod: PaymentMethodErrorRate[];
}

export interface ClientErrorSummary {
  fingerprint: string;
  message: string;
  route: string;
  platform: string;
  occurrences: number;
  affectedDevices: number;
  lastSeenAt: string;
}

export interface NotificationPipelineHealth {
  pendingCount: number;
  oldestPendingAgeSeconds: number;
  eventsPerMinute: number;
  deadLetters24h: number;
  deadLetters1h: number;
  pushAccepted24h: number;
  pushDelivered24h: number;
  smsSentToday: number;
  smsCostTodayTzs: number;
  workerHeartbeat: {
    workerName: string;
    lastHeartbeat: string;
    status: string;
    errorCountLastHour: number;
  } | null;
}

export interface SystemHealthTelemetry {
  checkedAt: string;
  hasCronRed: boolean;
  cronSummary?: CronSummaryTelemetry;
  outboxHttp?: OutboxHttpTelemetry;
  crons: CronHealthItem[];
  outbox: OutboxHealthTelemetry;
  payments30m: Payments30mTelemetry;
  openIncidents: PlatformIncident[];
  clientErrors24hTotal: number;
  topClientErrors24h: ClientErrorSummary[];
  notificationHealth?: NotificationPipelineHealth | null;
}
