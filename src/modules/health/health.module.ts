import { Module } from '@nestjs/common';
import { DatabaseHealthChecker } from './checkers/database.health-checker';
import { RedisHealthChecker } from './checkers/redis.health-checker';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  controllers: [HealthController],
  providers: [DatabaseHealthChecker, RedisHealthChecker, HealthService],
  exports: [HealthService],
})
export class HealthModule {}
