import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export const ADMIN_ORGANIZATION_STATUS_ACTIONS = [
  'SUSPEND',
  'REACTIVATE',
] as const;

export type AdminOrganizationStatusAction =
  (typeof ADMIN_ORGANIZATION_STATUS_ACTIONS)[number];

export class UpdateAdminOrganizationStatusDto {
  @ApiProperty({
    enum: ADMIN_ORGANIZATION_STATUS_ACTIONS,
    example: 'SUSPEND',
    description:
      'Lifecycle action to apply to an ACTIVE or SUSPENDED organization.',
  })
  @IsIn([...ADMIN_ORGANIZATION_STATUS_ACTIONS])
  action!: AdminOrganizationStatusAction;
}
