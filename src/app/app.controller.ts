import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service';
import type { AppStatus } from './app.service';
import { ResponseMessage } from '../common/response/response.interceptor';

@ApiTags('Status')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({ summary: 'Report that the API is running' })
  @ApiOkResponse({
    description: 'The API process is responding.',
    schema: {
      example: {
        success: true,
        message: 'API is running',
        data: { name: 'ResQGrid' },
      },
    },
  })
  @ResponseMessage('API is running')
  getStatus(): AppStatus {
    return this.appService.getStatus();
  }
}
