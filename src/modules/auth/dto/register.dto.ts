import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'Ada Lovelace' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  // Definite Assignment Assertion (!):
  // Tells TypeScript that these properties will be populated externally
  // (by class-transformer from the incoming request), not in the constructor.
  fullName!: string;

  @ApiProperty({ example: 'ada@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    example: '+14155552671',
    description: 'E.164 phone number, optionally with spaces or a 00 prefix.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizePhoneInput(value) : value,
  )
  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: 'phone must be a valid E.164 number',
  })
  phone!: string;

  @ApiProperty({ example: 'CorrectHorseBattery!', minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

function normalizePhoneInput(phone: string): string {
  const compact = phone.trim().replace(/[\s()-]/g, '');
  return compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
}
