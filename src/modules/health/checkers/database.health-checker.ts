import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import type { CheckStatus, HealthCheck } from '../health.types';

@Injectable()
export class DatabaseHealthChecker implements HealthCheck {
  readonly key = 'database';
  readonly required = true;

  constructor(private readonly database: DatabaseService) {}

  async check(): Promise<CheckStatus> {
    try {
      await this.database.ping();
      return 'up';
    } catch {
      return 'down';
    }
  }
}
