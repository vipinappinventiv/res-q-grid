import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, MinLength } from 'class-validator';
import {
  ORGANIZATION_TYPES,
  type OrganizationType,
} from '../organization-participation.catalog';

export class CreateOrganizationDto {
  @ApiProperty({ example: 'My Restaurant' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  name!: string;

  @ApiProperty({
    example: 'RESTAURANT',
    enum: ORGANIZATION_TYPES,
  })
  @IsIn(ORGANIZATION_TYPES)
  type!: OrganizationType;
}
