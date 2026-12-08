import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../common/response/response.interceptor';
import {
  PROCESS_LIVE_MESSAGE,
  PROCESS_LIVE_SUMMARY,
} from '../constants/messages.constants';

export { LIVENESS_ROUTE } from '../constants/api.constants';

export interface Liveness {
  status: 'ok';
}

@ApiTags('Operations')
@Controller('health')
export class HealthController {
  @Get('live')
  @ApiOperation({ summary: PROCESS_LIVE_SUMMARY })
  @ApiOkResponse({
    description: 'The process is up. PostgreSQL and Redis are not checked.',
    schema: {
      example: {
        success: true,
        message: PROCESS_LIVE_MESSAGE,
        data: { status: 'ok' },
      },
    },
  })
  @ResponseMessage(PROCESS_LIVE_MESSAGE)
  live(): Liveness {
    return { status: 'ok' };
  }
}
