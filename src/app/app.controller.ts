import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service';
import type { AppStatus } from './app.service';
import { ResponseMessage } from '../common/response/response.interceptor';
import { APP_NAME } from '../constants/app.constants';
import {
  API_RUNNING_MESSAGE,
  API_RUNNING_SUMMARY,
} from '../constants/messages.constants';

@ApiTags('Status')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({ summary: API_RUNNING_SUMMARY })
  @ApiOkResponse({
    description: 'The API process is responding.',
    schema: {
      example: {
        success: true,
        message: API_RUNNING_MESSAGE,
        data: { name: APP_NAME },
      },
    },
  })
  @ResponseMessage(API_RUNNING_MESSAGE)
  getStatus(): AppStatus {
    return this.appService.getStatus();
  }
}
