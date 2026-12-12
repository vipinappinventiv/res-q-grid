import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
} from 'class-validator';

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateOrganizationLocationDto {
  @ApiProperty({ example: 'Main Kitchen' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  name!: string;

  @ApiProperty({ example: '12 MG Road' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  addressLine1!: string;

  @ApiPropertyOptional({ example: 'Near City Mall', nullable: true })
  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === undefined) {
      return value;
    }
    return typeof value === 'string' ? value.trim() : value;
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  addressLine2?: string | null;

  @ApiProperty({ example: 'Bengaluru' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  city!: string;

  @ApiProperty({ example: 'Karnataka' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  state!: string;

  @ApiProperty({ example: '560001' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  postalCode!: string;

  @ApiProperty({ example: 'IN' })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  country!: string;

  @ApiProperty({ example: 12.9716, minimum: -90, maximum: 90 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: 77.5946, minimum: -180, maximum: 180 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;
}
