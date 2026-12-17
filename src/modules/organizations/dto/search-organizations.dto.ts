import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  Allow,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';
import {
  ORGANIZATION_SEARCH_CURSOR_MAX_LENGTH,
  ORGANIZATION_SEARCH_DEFAULT_PAGE_SIZE,
  ORGANIZATION_SEARCH_MAX_PAGE_SIZE,
  ORGANIZATION_SEARCH_QUERY_MAX_LENGTH,
} from '../../../constants/organization-search.constants';
import {
  SEARCH_LAT_LNG_PAIR_MESSAGE,
  SEARCH_QUERY_OR_COORDINATES_MESSAGE,
} from '../../../constants/messages.constants';

@ValidatorConstraint({ name: 'searchLatLngPair', async: false })
class SearchLatLngPairConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const object = args.object as SearchOrganizationsDto;
    const hasLat = object.lat !== undefined;
    const hasLng = object.lng !== undefined;
    return (hasLat && hasLng) || (!hasLat && !hasLng);
  }

  defaultMessage(): string {
    return SEARCH_LAT_LNG_PAIR_MESSAGE;
  }
}

@ValidatorConstraint({ name: 'searchQueryOrCoordinates', async: false })
class SearchQueryOrCoordinatesConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const object = args.object as SearchOrganizationsDto;
    const hasQuery = typeof object.q === 'string' && object.q.length > 0;
    const hasCoords = object.lat !== undefined && object.lng !== undefined;
    return hasQuery || hasCoords;
  }

  defaultMessage(): string {
    return SEARCH_QUERY_OR_COORDINATES_MESSAGE;
  }
}

export class SearchOrganizationsDto {
  /**
   * Marker so pair/query rules always run even when all fields are omitted.
   * Not part of the public API contract.
   */
  @Allow()
  @Validate(SearchLatLngPairConstraint)
  @Validate(SearchQueryOrCoordinatesConstraint)
  @Transform(() => true)
  readonly searchCheck = true as const;

  @ApiPropertyOptional({
    example: 'NGO Delhi',
    description: 'Optional search text (keyword, type, place, nearby phrases).',
    maxLength: ORGANIZATION_SEARCH_QUERY_MAX_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalQuery(value))
  @IsOptional()
  @IsString()
  @MaxLength(ORGANIZATION_SEARCH_QUERY_MAX_LENGTH)
  q?: string;

  @ApiPropertyOptional({
    example: 19.076,
    description: 'Latitude. Must be provided together with lng.',
    minimum: -90,
    maximum: 90,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalCoordinate(value))
  @ValidateIf(
    (_object: SearchOrganizationsDto, value: unknown) => value !== undefined,
  )
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({
    example: 72.8777,
    description: 'Longitude. Must be provided together with lat.',
    minimum: -180,
    maximum: 180,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalCoordinate(value))
  @ValidateIf(
    (_object: SearchOrganizationsDto, value: unknown) => value !== undefined,
  )
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional({
    example: ORGANIZATION_SEARCH_DEFAULT_PAGE_SIZE,
    description: `Page size (default ${ORGANIZATION_SEARCH_DEFAULT_PAGE_SIZE}, max ${ORGANIZATION_SEARCH_MAX_PAGE_SIZE}).`,
    minimum: 1,
    maximum: ORGANIZATION_SEARCH_MAX_PAGE_SIZE,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalLimit(value))
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ORGANIZATION_SEARCH_MAX_PAGE_SIZE)
  limit?: number;

  @ApiPropertyOptional({
    description: 'Opaque signed cursor from a previous search page.',
    maxLength: ORGANIZATION_SEARCH_CURSOR_MAX_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalCursor(value))
  @IsOptional()
  @IsString()
  @MaxLength(ORGANIZATION_SEARCH_CURSOR_MAX_LENGTH)
  cursor?: string;
}

function normalizeOptionalQuery(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function normalizeOptionalCoordinate(value: unknown): number | undefined {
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

function normalizeOptionalCursor(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}
