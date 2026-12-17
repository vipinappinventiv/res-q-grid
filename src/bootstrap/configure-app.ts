import {
  RequestMethod,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { requestIdMiddleware } from '../common/request-id/request-id';
import type { AppConfig } from '../config/env.validation';
import { corsOptionsFor } from './web-cors';
import {
  API_PREFIX,
  DOCS_PATH,
  HEALTH_ROUTE,
} from '../constants/api.constants';
import {
  APP_NAME,
  OPENAPI_DESCRIPTION,
  OPENAPI_VERSION,
} from '../constants/app.constants';

export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService<AppConfig, true>);
  app.enableCors(
    corsOptionsFor(
      config.get('NODE_ENV', { infer: true }),
      process.env.WEB_ORIGINS,
    ),
  );
  app.use(requestIdMiddleware);
  app.setGlobalPrefix(API_PREFIX, {
    exclude: [{ path: HEALTH_ROUTE, method: RequestMethod.GET }],
  });
  app.useGlobalPipes(createValidationPipe());
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  mountSwagger(app);
}

//DTO rules define karta hai, ValidationPipe un rules ko execute karwata hai.
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
}

function mountSwagger(app: INestApplication): void {
  if (!swaggerIsEnabled(app)) {
    return;
  }

  app.use(swaggerDocsHeaders);

  // New HTTP routes must also be documented with @ApiOperation and @ApiOkResponse.
  SwaggerModule.setup(DOCS_PATH, app, () => buildOpenApiDocument(app), {
    swaggerOptions: { validatorUrl: null },
  });
}

function swaggerIsEnabled(app: INestApplication): boolean {
  return (
    app.get(ConfigService<AppConfig, true>).get('NODE_ENV', { infer: true }) !==
    'production'
  );
}

function buildOpenApiDocument(app: INestApplication) {
  return SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle(APP_NAME)
      .setDescription(OPENAPI_DESCRIPTION)
      .setVersion(OPENAPI_VERSION)
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          description: 'Opaque session token from login or OTP verification.',
        },
        'bearer',
      )
      .build(),
  );
}

const swaggerHelmet = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
    },
  },
});

function swaggerDocsHeaders(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  if (!request.path.startsWith(`/${DOCS_PATH}`)) {
    next();
    return;
  }

  swaggerHelmet(request, response, next);
}
