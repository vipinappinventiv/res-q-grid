import { Injectable } from '@nestjs/common';
import { APP_NAME } from '../constants/app.constants';

export interface AppStatus {
  name: string;
}

@Injectable()
export class AppService {
  getStatus(): AppStatus {
    return {
      name: APP_NAME,
    };
  }
}
