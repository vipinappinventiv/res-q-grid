import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { MembershipRepository } from './repositories/membership.repository';
import { OrganizationRepository } from './repositories/organization.repository';

@Global()
@Module({
  providers: [DatabaseService, OrganizationRepository, MembershipRepository],
  exports: [DatabaseService, OrganizationRepository, MembershipRepository],
})
export class DatabaseModule {}
