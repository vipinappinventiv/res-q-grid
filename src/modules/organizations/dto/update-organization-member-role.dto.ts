import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import {
  JOIN_REQUEST_ASSIGNABLE_ROLES,
  type JoinRequestAssignableRole,
} from '../organization-authorization';

export class UpdateOrganizationMemberRoleDto {
  @ApiProperty({
    enum: JOIN_REQUEST_ASSIGNABLE_ROLES,
    description: 'New membership role. OWNER cannot be assigned.',
  })
  @IsIn([...JOIN_REQUEST_ASSIGNABLE_ROLES])
  role!: JoinRequestAssignableRole;
}
