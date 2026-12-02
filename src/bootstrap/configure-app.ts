import { RequestMethod, type INestApplication } from '@nestjs/common';
import helmet from 'helmet';
import { requestIdMiddleware } from '../common/request-id/request-id';
import { LIVENESS_ROUTE } from '../health/health.controller';

export function configureApp(app: INestApplication): void {
  app.use(requestIdMiddleware);
  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: LIVENESS_ROUTE, method: RequestMethod.GET }],
  });
  app.use(helmet());
}
