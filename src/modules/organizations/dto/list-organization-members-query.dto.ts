import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ORGANIZATION_MEMBERS_DEFAULT_PAGE_SIZE,
  ORGANIZATION_MEMBERS_MAX_PAGE_SIZE,
} from '../../../constants/organization-members.constants';

const MEMBERSHIP_STATUS_FILTERS = ['ACTIVE', 'INACTIVE', 'ALL'] as const;

export type OrganizationMembersStatusFilter =
  (typeof MEMBERSHIP_STATUS_FILTERS)[number];

export class ListOrganizationMembersQueryDto {
  @ApiPropertyOptional({
    enum: MEMBERSHIP_STATUS_FILTERS,
    description:
      'Membership status filter. Defaults to ACTIVE. INACTIVE and ALL require OWNER or ADMIN.',
  })
  @IsOptional()
  @IsIn([...MEMBERSHIP_STATUS_FILTERS])
  status?: OrganizationMembersStatusFilter;

  @ApiPropertyOptional({
    example: ORGANIZATION_MEMBERS_DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: ORGANIZATION_MEMBERS_MAX_PAGE_SIZE,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalLimit(value))
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ORGANIZATION_MEMBERS_MAX_PAGE_SIZE)
  limit?: number;

  @ApiPropertyOptional({
    description: 'Opaque signed cursor from a previous page.',
    maxLength: 2048,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim().length > 0
      ? value.trim()
      : undefined,
  )
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  cursor?: string;
}

function normalizeOptionalLimit(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      return undefined;
    }
    return Number(trimmed);
  }
  return Number.NaN;
}
