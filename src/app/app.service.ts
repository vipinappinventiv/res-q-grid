import { Injectable } from '@nestjs/common';

export interface AppStatus {
  name: string;
}

@Injectable()
export class AppService {
  getStatus(): AppStatus {
    return {
      name: 'ResQGrid',
    };
  }
}
