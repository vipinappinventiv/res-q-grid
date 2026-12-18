import { Module } from '@nestjs/common';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { AuthModule } from '../auth/auth.module';
import { MyOrganizationJoinRequestsController } from './my-organization-join-requests.controller';
import { OrganizationJoinRequestsController } from './organization-join-requests.controller';
import { OrganizationMembersController } from './organization-members.controller';
import { OrganizationJoinRequestsService } from './join-requests/organization-join-requests.service';
import { OrganizationMembersService } from './members/organization-members.service';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { OrganizationSearchService } from './search/organization-search.service';

@Module({
  imports: [AuthModule, RateLimitModule, AuditLogsModule],
  controllers: [
    OrganizationsController,
    OrganizationJoinRequestsController,
    OrganizationMembersController,
    MyOrganizationJoinRequestsController,
  ],
  providers: [
    OrganizationsService,
    OrganizationSearchService,
    OrganizationJoinRequestsService,
    OrganizationMembersService,
  ],
  exports: [OrganizationSearchService],
})
export class OrganizationsModule {}
