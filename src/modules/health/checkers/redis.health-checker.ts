import { Injectable } from '@nestjs/common';
import { RedisService } from '../../../redis/redis.service';
import type { CheckStatus, HealthCheck } from '../health.types';

@Injectable()
export class RedisHealthChecker implements HealthCheck {
  readonly key = 'redis';
  readonly required = true;

  constructor(private readonly redis: RedisService) {}

  async check(): Promise<CheckStatus> {
    try {
      await this.redis.ping();
      return 'up';
    } catch {
      return 'down';
    }
  }
}
