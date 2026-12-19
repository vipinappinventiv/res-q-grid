import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';
import {
  ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE,
  ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE,
} from '../../../constants/admin-audit-logs.constants';
import { ADMIN_AUDIT_LOGS_DATE_RANGE_MESSAGE } from '../../../constants/messages.constants';
import {
  auditActionEnum,
  auditResourceTypeEnum,
} from '../../../database/schema';

export const ADMIN_AUDIT_LOG_ACTIONS = auditActionEnum.enumValues;
export const ADMIN_AUDIT_LOG_RESOURCE_TYPES = auditResourceTypeEnum.enumValues;

export type AdminAuditLogActionFilter =
  (typeof ADMIN_AUDIT_LOG_ACTIONS)[number];
export type AdminAuditLogResourceTypeFilter =
  (typeof ADMIN_AUDIT_LOG_RESOURCE_TYPES)[number];

@ValidatorConstraint({ name: 'adminAuditLogsDateRange', async: false })
class AdminAuditLogsDateRangeConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as ListAdminAuditLogsQueryDto;
    if (dto.createdFrom === undefined || dto.createdTo === undefined) {
      return true;
    }
    const from = Date.parse(dto.createdFrom);
    const to = Date.parse(dto.createdTo);
    if (Number.isNaN(from) || Number.isNaN(to)) {
      return true;
    }
    return from <= to;
  }

  defaultMessage(): string {
    return ADMIN_AUDIT_LOGS_DATE_RANGE_MESSAGE;
  }
}

export class ListAdminAuditLogsQueryDto {
  @ApiPropertyOptional({
    enum: ADMIN_AUDIT_LOG_ACTIONS,
    description: 'Optional audit action filter.',
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsIn([...ADMIN_AUDIT_LOG_ACTIONS])
  action?: AdminAuditLogActionFilter;

  @ApiPropertyOptional({
    enum: ADMIN_AUDIT_LOG_RESOURCE_TYPES,
    description: 'Optional audit resource type filter.',
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsIn([...ADMIN_AUDIT_LOG_RESOURCE_TYPES])
  resourceType?: AdminAuditLogResourceTypeFilter;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Optional target resource id filter.',
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsUUID('4')
  resourceId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Optional actor user id filter.',
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsUUID('4')
  actorUserId?: string;

  @ApiPropertyOptional({
    example: '2026-12-01T00:00:00.000Z',
    description: 'Inclusive lower bound for audit log createdAt.',
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T/, { message: 'createdFrom must be a valid ISO datetime' })
  createdFrom?: string;

  @ApiPropertyOptional({
    example: '2026-12-18T23:59:59.999Z',
    description: 'Inclusive upper bound for audit log createdAt.',
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/T/, { message: 'createdTo must be a valid ISO datetime' })
  @Validate(AdminAuditLogsDateRangeConstraint)
  createdTo?: string;

  @ApiPropertyOptional({
    example: ADMIN_AUDIT_LOGS_DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalLimit(value))
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(ADMIN_AUDIT_LOGS_MAX_PAGE_SIZE)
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
