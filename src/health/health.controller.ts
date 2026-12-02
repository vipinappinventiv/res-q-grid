import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../common/response/response.interceptor';

export const LIVENESS_ROUTE = 'health/live';

export interface Liveness {
  status: 'ok';
}

@ApiTags('Operations')
@Controller('health')
export class HealthController {
  @Get('live')
  @ApiOperation({ summary: 'Report that this process is up' })
  @ApiOkResponse({
    description: 'The process is up. PostgreSQL and Redis are not checked.',
    schema: {
      example: {
        success: true,
        message: 'Process is live',
        data: { status: 'ok' },
      },
    },
  })
  @ResponseMessage('Process is live')
  live(): Liveness {
    return { status: 'ok' };
  }
}
