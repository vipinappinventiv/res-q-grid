import { Module } from '@nestjs/common';
import { OrganizationAccessService } from './organization-access.service';

/**
 * Imports no feature module so any feature module can import it. The
 * repositories come from the global DatabaseModule.
 */
@Module({
  providers: [OrganizationAccessService],
  exports: [OrganizationAccessService],
})
export class OrganizationAccessModule {}
