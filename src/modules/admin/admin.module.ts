import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { AuthModule } from '../auth/auth.module';
import { AdminAuditLogsController } from './admin-audit-logs.controller';
import { AdminOrganizationsController } from './admin-organizations.controller';
import { AdminUsersController } from './admin-users.controller';
import { AdminAuditLogsService } from './audit-logs/admin-audit-logs.service';
import { AdminOrganizationsService } from './organizations/admin-organizations.service';
import { AdminUsersService } from './users/admin-users.service';

@Module({
  imports: [AuthModule, AuditLogsModule],
  controllers: [
    AdminUsersController,
    AdminOrganizationsController,
    AdminAuditLogsController,
  ],
  providers: [
    AdminUsersService,
    AdminOrganizationsService,
    AdminAuditLogsService,
  ],
})
export class AdminModule {}
