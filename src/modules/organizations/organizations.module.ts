import { Module } from '@nestjs/common';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { AuthModule } from '../auth/auth.module';
import { MyOrganizationJoinRequestsController } from './my-organization-join-requests.controller';
import { OrganizationJoinRequestsController } from './organization-join-requests.controller';
import { OrganizationJoinRequestsService } from './join-requests/organization-join-requests.service';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { OrganizationSearchService } from './search/organization-search.service';

@Module({
  imports: [AuthModule, RateLimitModule, AuditLogsModule],
  controllers: [
    OrganizationsController,
    OrganizationJoinRequestsController,
    MyOrganizationJoinRequestsController,
  ],
  providers: [
    OrganizationsService,
    OrganizationSearchService,
    OrganizationJoinRequestsService,
  ],
  exports: [OrganizationSearchService],
})
export class OrganizationsModule {}
