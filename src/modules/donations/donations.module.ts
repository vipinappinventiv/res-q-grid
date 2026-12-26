import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DonationCatalogService } from './catalog/donation-catalog.service';
import { DonationsController } from './donations.controller';

@Module({
  imports: [AuthModule],
  controllers: [DonationsController],
  providers: [DonationCatalogService],
})
export class DonationsModule {}
