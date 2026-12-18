import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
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
} from '../../../constants/admin-users.constants';

export class ListAdminUserOrganizationsQueryDto {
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
