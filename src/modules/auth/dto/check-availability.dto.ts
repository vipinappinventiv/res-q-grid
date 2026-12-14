import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  Allow,
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'exactlyOneAvailabilityIdentifier', async: false })
class ExactlyOneAvailabilityIdentifierConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const object = args.object as CheckAvailabilityDto;
    const hasEmail = object.email !== undefined;
    const hasPhone = object.phone !== undefined;
    return (hasEmail && !hasPhone) || (!hasEmail && hasPhone);
  }

  defaultMessage(): string {
    return 'Provide exactly one of email or phone';
  }
}

export class CheckAvailabilityDto {
  /**
   * Always-present marker so the exactly-one rule is not skipped by optional fields.
   * Not part of the public API contract.
   */
  @Allow()
  @Validate(ExactlyOneAvailabilityIdentifierConstraint)
  @Transform(() => true)
  readonly availabilityCheck = true as const;

  @ApiPropertyOptional({
    example: 'ada@example.com',
    description: 'Email to check. Provide email or phone, not both.',
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalEmail(value))
  @ValidateIf(
    (_object: CheckAvailabilityDto, value: unknown) => value !== undefined,
  )
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({
    example: '+14155552671',
    description:
      'E.164 phone to check. Provide email or phone, not both. Optional spaces or a 00 prefix are normalized like registration.',
  })
  @Transform(({ value }: { value: unknown }) => normalizeOptionalPhone(value))
  @ValidateIf(
    (_object: CheckAvailabilityDto, value: unknown) => value !== undefined,
  )
  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: 'phone must be a valid E.164 number',
  })
  phone?: string;
}

function normalizeOptionalEmail(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim().toLowerCase();
  return normalized.length === 0 ? undefined : normalized;
}

/** Same phone pre-normalization as RegisterDto (strip separators, 00 → +). */
function normalizeOptionalPhone(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  const compact = trimmed.replace(/[\s()-]/g, '');
  return compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
}
