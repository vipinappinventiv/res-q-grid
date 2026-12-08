import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger as PinoLogger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap/configure-app';
import type { AppConfig } from './config/env.validation';
import { handleStartupFailure } from './bootstrap/lifecycle';
import { BOOTSTRAP_CONTEXT } from './constants/app.constants';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(PinoLogger));
  app.enableShutdownHooks();
  configureApp(app);

  const config = app.get(ConfigService<AppConfig, true>);
  const nodeEnv = config.get('NODE_ENV', { infer: true });
  const port = config.get('PORT', { infer: true });

  await app.listen(port);
  Logger.log(
    `Environment ${nodeEnv} listening on port ${port}`,
    BOOTSTRAP_CONTEXT,
  );
}

void bootstrap().catch((error: unknown) => {
  handleStartupFailure(error);
});
