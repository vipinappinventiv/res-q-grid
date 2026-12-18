import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  type ValidationArguments,
} from 'class-validator';
import { ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH } from '../../../constants/organization-join-request.constants';
import {
  JOIN_REQUEST_ASSIGNABLE_ROLES,
  type JoinRequestAssignableRole,
} from '../organization-authorization';

const DECISIONS = ['APPROVE', 'REJECT'] as const;

export type JoinRequestDecision = (typeof DECISIONS)[number];
export type { JoinRequestAssignableRole };

@ValidatorConstraint({
  name: 'decideAssignedRoleMatchesDecision',
  async: false,
})
class DecideAssignedRoleConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as DecideJoinRequestDto;
    if (dto.decision === 'APPROVE') {
      return (
        typeof value === 'string' &&
        (JOIN_REQUEST_ASSIGNABLE_ROLES as readonly string[]).includes(value)
      );
    }
    if (dto.decision === 'REJECT') {
      return value === undefined;
    }
    return false;
  }

  defaultMessage(args: ValidationArguments): string {
    const dto = args.object as DecideJoinRequestDto;
    if (dto.decision === 'REJECT') {
      return 'assignedRole must not be provided when rejecting a request.';
    }
    return 'assignedRole is required when approving a request.';
  }
}

export class DecideJoinRequestDto {
  @ApiProperty({ enum: DECISIONS })
  @IsIn([...DECISIONS])
  decision!: JoinRequestDecision;

  @ApiPropertyOptional({
    enum: JOIN_REQUEST_ASSIGNABLE_ROLES,
    description: 'Required when decision is APPROVE. Forbidden when REJECT.',
  })
  @Validate(DecideAssignedRoleConstraint)
  assignedRole?: JoinRequestAssignableRole;

  @ApiPropertyOptional({
    maxLength: ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH,
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalText(value))
  @IsOptional()
  @IsString()
  @MaxLength(ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH)
  reviewNote?: string | null;
}

function normalizeOptionalText(value: unknown): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    return value as never;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}
