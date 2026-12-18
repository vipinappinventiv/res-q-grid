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
  ADMIN_USERS_DEFAULT_PAGE_SIZE,
  ADMIN_USERS_MAX_PAGE_SIZE,
  ADMIN_USERS_QUERY_MAX_LENGTH,
} from '../../../constants/admin-users.constants';

const ADMIN_USER_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;

export type AdminUserStatusFilter = (typeof ADMIN_USER_STATUSES)[number];

export class ListAdminUsersQueryDto {
  @ApiPropertyOptional({
    example: 'ada@example.com',
    description: 'Optional search across full name, email, and phone.',
    maxLength: ADMIN_USERS_QUERY_MAX_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsString()
  @MaxLength(ADMIN_USERS_QUERY_MAX_LENGTH)
  q?: string;

  @ApiPropertyOptional({
    enum: ADMIN_USER_STATUSES,
    description: 'Optional user status filter.',
  })
  @IsOptional()
  @IsIn([...ADMIN_USER_STATUSES])
  status?: AdminUserStatusFilter;

  @ApiPropertyOptional({
    example: ADMIN_USERS_DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: ADMIN_USERS_MAX_PAGE_SIZE,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalLimit(value))
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_USERS_MAX_PAGE_SIZE)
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
