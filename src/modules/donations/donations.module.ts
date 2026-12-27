import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OrganizationAccessModule } from '../organizations/access/organization-access.module';
import { DonationCatalogService } from './catalog/donation-catalog.service';
import { DonationsController } from './donations.controller';

@Module({
  imports: [AuthModule, OrganizationAccessModule],
  controllers: [DonationsController],
  providers: [DonationCatalogService],
})
export class DonationsModule {}
