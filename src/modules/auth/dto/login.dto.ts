import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsString,
  MaxLength,
  MinLength,
  Validate,
  ValidatorConstraint,
  isEmail,
  type ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'isLoginIdentifier', async: false })
class IsLoginIdentifierConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string' || value.length === 0) {
      return false;
    }

    if (value.includes('@')) {
      return isEmail(value);
    }

    return /^\+[1-9]\d{7,14}$/.test(value);
  }

  //will return this message if the identifier is not a valid email or E.164 phone number and validate function returns false
  defaultMessage(): string {
    return 'identifier must be a valid email or E.164 phone number';
  }
}

export class LoginDto {
  @ApiProperty({
    example: 'ada@example.com',
    description: 'Email address or E.164 phone number.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeLoginIdentifier(value) : value,
  )
  @IsString()
  @MaxLength(254)
  @Validate(IsLoginIdentifierConstraint)
  identifier!: string;

  @ApiProperty({ example: 'CorrectHorseBattery!', minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

function normalizeLoginIdentifier(identifier: string): string {
  const trimmed = identifier.trim();

  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }

  const compact = trimmed.replace(/[\s()-]/g, '');
  return compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
}
