import { Injectable } from '@nestjs/common';

export interface AppStatus {
  name: string;
  message: string;
}

@Injectable()
export class AppService {
  getStatus(): AppStatus {
    return {
      name: 'ResQGrid',
      message: 'API is running',
    };
  }
}
