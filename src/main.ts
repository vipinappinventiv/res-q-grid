import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap/configure-app';
import type { AppConfig } from './config/env.validation';
import { handleStartupFailure } from './bootstrap/lifecycle';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  configureApp(app);

  const config = app.get(ConfigService<AppConfig, true>);
  const nodeEnv = config.get('NODE_ENV', { infer: true });
  const port = config.get('PORT', { infer: true });

  await app.listen(port);
  Logger.log(`Environment ${nodeEnv} listening on port ${port}`, 'Bootstrap');
}

void bootstrap().catch((error: unknown) => {
  handleStartupFailure(error);
});
