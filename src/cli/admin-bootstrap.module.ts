import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { resolveEnvFilePath } from '../config/env-file';
import { validateEnv } from '../config/env.validation';
import { LOG_SOURCE } from '../constants/app.constants';
import { DatabaseModule } from '../database/database.module';
import { AdminBootstrapService } from './admin-bootstrap.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: resolveEnvFilePath(process.env.NODE_ENV),
      validate: validateEnv,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        autoLogging: false,
        customProps: () => ({
          source: LOG_SOURCE,
        }),
      },
    }),
    DatabaseModule,
  ],
  providers: [AdminBootstrapService],
})
export class AdminBootstrapModule {}
