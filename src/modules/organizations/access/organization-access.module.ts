import { Module } from '@nestjs/common';
import { OrganizationAccessService } from './organization-access.service';
import { OrganizationContextGuard } from './organization-context.guard';

/**
 * Imports no feature module so any feature module can import it. The
 * repositories and DatabaseService come from the global DatabaseModule.
 */
@Module({
  providers: [OrganizationAccessService, OrganizationContextGuard],
  exports: [OrganizationAccessService, OrganizationContextGuard],
})
export class OrganizationAccessModule {}
