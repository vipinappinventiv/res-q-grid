import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';
import type { AppStatus } from './app.service';
import { ResponseMessage } from '../common/response/response.interceptor';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ResponseMessage('API is running')
  getStatus(): AppStatus {
    return this.appService.getStatus();
  }
}
