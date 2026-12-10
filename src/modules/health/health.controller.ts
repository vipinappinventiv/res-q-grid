import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  HEALTH_CHECK_MESSAGE,
  HEALTH_CHECK_SUMMARY,
  SERVICE_UNAVAILABLE_MESSAGE,
} from '../../constants/messages.constants';
import { HealthUnavailableException } from './health-unavailable.exception';
import { HealthService } from './health.service';
import type { HealthReport } from './health.types';

@ApiTags('Operations')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({ summary: HEALTH_CHECK_SUMMARY })
  @ApiOkResponse({
    description: 'All required dependencies are up.',
    schema: {
      example: {
        success: true,
        message: HEALTH_CHECK_MESSAGE,
        data: {
          status: 'ok',
          ready: true,
          checks: {
            application: { status: 'up' },
            database: { status: 'up' },
            redis: { status: 'up' },
          },
        },
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'A required dependency is down.',
    schema: {
      example: {
        success: false,
        message: SERVICE_UNAVAILABLE_MESSAGE,
        errors: [],
        data: {
          status: 'degraded',
          ready: false,
          checks: {
            application: { status: 'up' },
            database: { status: 'down' },
            redis: { status: 'up' },
          },
        },
      },
    },
  })
  @ResponseMessage(HEALTH_CHECK_MESSAGE)
  async check(): Promise<HealthReport> {
    const report = await this.health.check();

    if (!report.ready) {
      throw new HealthUnavailableException(report);
    }

    return report;
  }
}
