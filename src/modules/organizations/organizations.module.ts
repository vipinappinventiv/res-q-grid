import { Module } from '@nestjs/common';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { AuthModule } from '../auth/auth.module';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { OrganizationSearchService } from './search/organization-search.service';

@Module({
  imports: [AuthModule, RateLimitModule],
  controllers: [OrganizationsController],
  providers: [OrganizationsService, OrganizationSearchService],
  exports: [OrganizationSearchService],
})
export class OrganizationsModule {}
