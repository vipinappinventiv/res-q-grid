import { Global, Module } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { DatabaseService } from '../../database/database.service';
import { MembershipRepository } from '../../database/repositories/membership.repository';
import { OrganizationRepository } from '../../database/repositories/organization.repository';
import { AuthService } from '../auth/auth.service';
import { EmailService } from '../notifications/email/email.service';
import { OrganizationAccessModule } from '../organizations/access/organization-access.module';
import { OrganizationAccessService } from '../organizations/access/organization-access.service';
import { OrganizationContextGuard } from '../organizations/access/organization-context.guard';
import { OtpService } from '../otp/otp.service';
import { DonationsModule } from './donations.module';

describe('DonationsModule', () => {
  @Global()
  @Module({
    providers: [
      OrganizationRepository,
      MembershipRepository,
      { provide: DatabaseService, useValue: {} },
      { provide: PinoLogger, useValue: { setContext: jest.fn() } },
    ],
    exports: [
      OrganizationRepository,
      MembershipRepository,
      DatabaseService,
      PinoLogger,
    ],
  })
  class GlobalProvidersStubModule {}

  it('imports OrganizationAccessModule', () => {
    const imports: unknown = Reflect.getMetadata(
      MODULE_METADATA.IMPORTS,
      DonationsModule,
    );
    expect(imports).toContain(OrganizationAccessModule);
  });

  it('resolves the organization access service and context guard', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [GlobalProvidersStubModule, DonationsModule],
    })
      .overrideProvider(AuthService)
      .useValue({})
      .overrideProvider(OtpService)
      .useValue({})
      .overrideProvider(EmailService)
      .useValue({})
      .overrideProvider(RateLimitService)
      .useValue({})
      .compile();

    expect(moduleRef.get(OrganizationAccessService)).toBeInstanceOf(
      OrganizationAccessService,
    );
    expect(moduleRef.get(OrganizationContextGuard)).toBeInstanceOf(
      OrganizationContextGuard,
    );
    await moduleRef.close();
  });
});
