import { Injectable } from '@nestjs/common';
import { DatabaseHealthChecker } from './checkers/database.health-checker';
import { RedisHealthChecker } from './checkers/redis.health-checker';

import type {
  CheckResult,
  CheckStatus,
  HealthCheck,
  HealthReport,
  OverallHealthStatus,
} from './health.types';

@Injectable()
export class HealthService {
  private readonly checks: readonly HealthCheck[];

  constructor(
    databaseHealthChecker: DatabaseHealthChecker,
    redisHealthChecker: RedisHealthChecker,
  ) {
    this.checks = [databaseHealthChecker, redisHealthChecker];
  }

  async check(): Promise<HealthReport> {
    const settled = await Promise.allSettled(
      this.checks.map(async (checker) => ({
        key: checker.key,
        required: checker.required,
        status: await checker.check(),
      })),
    );

    const checks: Record<string, CheckResult> = {
      application: { status: 'up' },
    };
    let ready = true;
    let anyDown = false;

    for (let index = 0; index < settled.length; index += 1) {
      const result = settled[index];
      const checker = this.checks[index];
      const status = resolveCheckStatus(result);

      checks[checker.key] = { status };

      if (status === 'down') {
        anyDown = true;
        if (checker.required) {
          ready = false;
        }
      }
    }

    const status: OverallHealthStatus = anyDown ? 'degraded' : 'ok';

    return { status, ready, checks };
  }
}

function resolveCheckStatus(
  result: PromiseSettledResult<{
    key: string;
    required: boolean;
    status: CheckStatus;
  }>,
): CheckStatus {
  if (result.status === 'fulfilled') {
    return result.value.status;
  }

  return 'down';
}
