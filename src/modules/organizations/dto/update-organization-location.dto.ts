import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const EDITABLE_LOCATION_FIELDS = [
  'name',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
  'latitude',
  'longitude',
] as const;

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class UpdateOrganizationLocationDto {
  @ApiPropertyOptional({ example: 'Main Kitchen' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @ApiPropertyOptional({ example: '12 MG Road' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MinLength(1)
  addressLine1?: string;

  @ApiPropertyOptional({ example: 'Near City Mall', nullable: true })
  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === undefined) {
      return value;
    }
    return typeof value === 'string' ? value.trim() : value;
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MinLength(1)
  addressLine2?: string | null;

  @ApiPropertyOptional({ example: 'Bengaluru' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MinLength(1)
  city?: string;

  @ApiPropertyOptional({ example: 'Karnataka' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MinLength(1)
  state?: string;

  @ApiPropertyOptional({ example: '560001' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MinLength(1)
  postalCode?: string;

  @ApiPropertyOptional({ example: 'IN' })
  @Transform(trimString)
  @IsOptional()
  @IsString()
  @MinLength(1)
  country?: string;

  @ApiPropertyOptional({ example: 12.9716, minimum: -90, maximum: 90 })
  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 77.5946, minimum: -180, maximum: 180 })
  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;
}

export function hasOrganizationLocationUpdate(
  dto: UpdateOrganizationLocationDto,
): boolean {
  return EDITABLE_LOCATION_FIELDS.some((field) => dto[field] !== undefined);
}
