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
  ORGANIZATION_JOIN_REQUEST_DEFAULT_PAGE_SIZE,
  ORGANIZATION_JOIN_REQUEST_MAX_PAGE_SIZE,
} from '../../../constants/organization-join-request.constants';

const JOIN_REQUEST_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
] as const;

export type JoinRequestStatusFilter = (typeof JOIN_REQUEST_STATUSES)[number];

export class ListJoinRequestsQueryDto {
  @ApiPropertyOptional({
    enum: JOIN_REQUEST_STATUSES,
    description: 'Optional status filter.',
  })
  @IsOptional()
  @IsIn([...JOIN_REQUEST_STATUSES])
  status?: JoinRequestStatusFilter;

  @ApiPropertyOptional({
    example: ORGANIZATION_JOIN_REQUEST_DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: ORGANIZATION_JOIN_REQUEST_MAX_PAGE_SIZE,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalLimit(value))
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ORGANIZATION_JOIN_REQUEST_MAX_PAGE_SIZE)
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
