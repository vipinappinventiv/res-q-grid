import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH } from '../../../constants/organization-join-request.constants';

export class SubmitJoinRequestDto {
  @ApiPropertyOptional({
    example: 'I would like to contribute to your organization.',
    maxLength: ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH,
    nullable: true,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalText(value))
  @IsOptional()
  @IsString()
  @MaxLength(ORGANIZATION_JOIN_REQUEST_MESSAGE_MAX_LENGTH)
  message?: string | null;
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
