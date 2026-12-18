import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { AuthModule } from '../auth/auth.module';
import { AdminOrganizationsController } from './admin-organizations.controller';
import { AdminUsersController } from './admin-users.controller';
import { AdminOrganizationsService } from './organizations/admin-organizations.service';
import { AdminUsersService } from './users/admin-users.service';

@Module({
  imports: [AuthModule, AuditLogsModule],
  controllers: [AdminUsersController, AdminOrganizationsController],
  providers: [AdminUsersService, AdminOrganizationsService],
})
export class AdminModule {}
