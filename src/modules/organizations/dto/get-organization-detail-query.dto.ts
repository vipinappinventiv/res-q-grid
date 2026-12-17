import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class GetOrganizationDetailQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Optional ACTIVE location selected from search results. Must belong to this organization.',
  })
  @IsOptional()
  @IsUUID('4')
  locationId?: string;
}
