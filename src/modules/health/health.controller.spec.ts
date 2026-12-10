import { Test, TestingModule } from '@nestjs/testing';
import { HealthUnavailableException } from './health-unavailable.exception';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import type { HealthReport } from './health.types';

describe('HealthController', () => {
  let moduleRef: TestingModule;
  let controller: HealthController;
  let healthCheck: jest.Mock;

  const healthyReport: HealthReport = {
    status: 'ok',
    ready: true,
    checks: {
      application: { status: 'up' },
      database: { status: 'up' },
      redis: { status: 'up' },
    },
  };

  const unreadyReport: HealthReport = {
    status: 'degraded',
    ready: false,
    checks: {
      application: { status: 'up' },
      database: { status: 'down' },
      redis: { status: 'up' },
    },
  };

  const optionalDegradedReport: HealthReport = {
    status: 'degraded',
    ready: true,
    checks: {
      application: { status: 'up' },
      database: { status: 'up' },
      redis: { status: 'up' },
      objectStorage: { status: 'down' },
    },
  };

  beforeEach(async () => {
    healthCheck = jest.fn();

    moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: HealthService,
          useValue: { check: healthCheck },
        },
      ],
    }).compile();

    controller = moduleRef.get(HealthController);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('returns the health report when ready', async () => {
    healthCheck.mockResolvedValue(healthyReport);

    await expect(controller.check()).resolves.toEqual(healthyReport);
  });

  it('returns a degraded report when ready is still true', async () => {
    healthCheck.mockResolvedValue(optionalDegradedReport);

    await expect(controller.check()).resolves.toEqual(optionalDegradedReport);
  });

  it('throws HealthUnavailableException with the report when not ready', async () => {
    healthCheck.mockResolvedValue(unreadyReport);

    await expect(controller.check()).rejects.toBeInstanceOf(
      HealthUnavailableException,
    );
    await expect(controller.check()).rejects.toMatchObject({
      report: unreadyReport,
    });
  });
});
