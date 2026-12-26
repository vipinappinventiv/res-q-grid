import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { AppController } from './app/app.controller';
import { AppService } from './app/app.service';
import { ResponseExceptionFilter } from './common/response/response-exception.filter';
import { ResponseInterceptor } from './common/response/response.interceptor';
import { requestIdFor } from './common/request-id/request-id';
import { resolveEnvFilePath } from './config/env-file';
import { validateEnv } from './config/env.validation';
import { LOG_SOURCE } from './constants/app.constants';
import { DatabaseModule } from './database/database.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { AuthModule } from './modules/auth/auth.module';
import { DonationsModule } from './modules/donations/donations.module';
import { HealthModule } from './modules/health/health.module';
import { EmailModule } from './modules/notifications/email/email.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { OtpModule } from './modules/otp/otp.module';
import { RedisModule } from './redis/redis.module';

@Module({
  //doosre modules ko application/module graph mein connect karna
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: resolveEnvFilePath(process.env.NODE_ENV),

      // ConfigModule .env aur process.env se environment variables load karta hai.
      //
      // Agar validate: validateEnv use karte hain, toh loaded values validateEnv ko milti hain.
      // validateEnv values ko validate aur normalize karta hai, aur missing optional
      // values ke liye default values bhi provide kar sakta hai.
      //
      // validateEnv ka returned object ConfigService ki final configuration banta hai.
      // Isliye config.get() se validated aur normalized values milti hain.
      //
      // Agar validateEnv use nahi karte, toh ConfigService loaded environment
      // configuration se directly values read karta hai, bina custom validation ke.

      validate: validateEnv,
    }),
    DatabaseModule,
    RedisModule,
    OtpModule,
    EmailModule,
    AuthModule,
    AdminModule,
    AuditLogsModule,
    OrganizationsModule,
    DonationsModule,
    HealthModule,
    loggerModule(),
  ],
  //HTTP controllers register karna.
  controllers: [AppController],
  //current module ke providers register karna
  providers: [
    AppService,
    {
      provide: APP_FILTER,
      useClass: ResponseExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
  ],
})
export class AppModule {}

function loggerModule() {
  return LoggerModule.forRoot({
    pinoHttp: {
      redact: ['req.headers.authorization'],
      genReqId: (request) => requestIdFor(request),
      customProps: () => ({
        source: LOG_SOURCE,
      }),
      customSuccessMessage: (request) =>
        `${request.method} ${request.url} completed`,
    },
  });
}
