import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';
import { requestIdMiddleware } from '../common/request-id/request-id';

export function configureApp(app: INestApplication): void {
  app.use(requestIdMiddleware);
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
}
