import { Controller, Get } from '@nestjs/common';
import { ResponseMessage } from '../common/response/response.interceptor';

export const LIVENESS_ROUTE = 'health/live';

export interface Liveness {
  status: 'ok';
}

@Controller('health')
export class HealthController {
  @Get('live')
  @ResponseMessage('Process is live')
  live(): Liveness {
    return { status: 'ok' };
  }
}
