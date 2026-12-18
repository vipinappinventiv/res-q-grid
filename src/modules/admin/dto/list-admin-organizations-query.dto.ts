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
  ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE,
  ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE,
  ADMIN_ORGANIZATIONS_QUERY_MAX_LENGTH,
} from '../../../constants/admin-organizations.constants';

export const ADMIN_ORGANIZATION_TYPES = [
  'HOUSEHOLD',
  'RESTAURANT',
  'HOTEL',
  'GROCERY_STORE',
  'FOOD_BUSINESS',
  'EVENT_ORGANIZER',
  'OTHER',
  'NGO',
  'SHELTER',
  'COMMUNITY_KITCHEN',
  'TRANSPORT_PROVIDER',
  'COLLECTION_CENTER',
] as const;

export const ADMIN_ORGANIZATION_CAPABILITIES = [
  'DONATE',
  'RECEIVE',
  'TRANSPORT',
] as const;

export const ADMIN_ORGANIZATION_STATUSES = [
  'PENDING_VERIFICATION',
  'ACTIVE',
  'REJECTED',
  'SUSPENDED',
] as const;

export type AdminOrganizationTypeFilter =
  (typeof ADMIN_ORGANIZATION_TYPES)[number];
export type AdminOrganizationCapabilityFilter =
  (typeof ADMIN_ORGANIZATION_CAPABILITIES)[number];
export type AdminOrganizationStatusFilter =
  (typeof ADMIN_ORGANIZATION_STATUSES)[number];

export class ListAdminOrganizationsQueryDto {
  @ApiPropertyOptional({
    example: 'ABC Restaurant',
    description: 'Optional search across organization name.',
    maxLength: ADMIN_ORGANIZATIONS_QUERY_MAX_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsString()
  @MaxLength(ADMIN_ORGANIZATIONS_QUERY_MAX_LENGTH)
  q?: string;

  @ApiPropertyOptional({
    enum: ADMIN_ORGANIZATION_TYPES,
    description: 'Optional organization type filter.',
  })
  @IsOptional()
  @IsIn([...ADMIN_ORGANIZATION_TYPES])
  type?: AdminOrganizationTypeFilter;

  @ApiPropertyOptional({
    enum: ADMIN_ORGANIZATION_CAPABILITIES,
    description: 'Optional organization capability filter.',
  })
  @IsOptional()
  @IsIn([...ADMIN_ORGANIZATION_CAPABILITIES])
  capability?: AdminOrganizationCapabilityFilter;

  @ApiPropertyOptional({
    enum: ADMIN_ORGANIZATION_STATUSES,
    description: 'Optional organization status filter.',
  })
  @IsOptional()
  @IsIn([...ADMIN_ORGANIZATION_STATUSES])
  status?: AdminOrganizationStatusFilter;

  @ApiPropertyOptional({
    example: ADMIN_ORGANIZATIONS_DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalLimit(value))
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_ORGANIZATIONS_MAX_PAGE_SIZE)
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

function normalizeOptionalQuery(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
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
