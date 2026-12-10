export type CheckStatus = 'up' | 'down';

export type OverallHealthStatus = 'ok' | 'degraded';

export interface CheckResult {
  status: CheckStatus;
}

export interface HealthReport {
  status: OverallHealthStatus;
  /** False when any required check is down. */
  ready: boolean;
  checks: Record<string, CheckResult>;
}

export interface HealthCheck {
  readonly key: string;
  readonly required: boolean;
  check(): Promise<CheckStatus>;
}
