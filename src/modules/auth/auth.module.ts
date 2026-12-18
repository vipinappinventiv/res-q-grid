import { Module } from '@nestjs/common';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { EmailModule } from '../notifications/email/email.module';
import { OtpModule } from '../otp/otp.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionAuthGuard } from './session-auth.guard';
import { SuperAdminGuard } from './super-admin.guard';

@Module({
  imports: [OtpModule, EmailModule, RateLimitModule],
  controllers: [AuthController],
  providers: [AuthService, SessionAuthGuard, SuperAdminGuard],
  exports: [SessionAuthGuard, SuperAdminGuard],
})
export class AuthModule {}
