import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';
import { OTP_LENGTH } from '../../../common/otp/otp';

export class VerifyPasswordResetOtpDto {
  @ApiProperty({ example: 'ada@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    example: '004281',
    minLength: OTP_LENGTH,
    maxLength: OTP_LENGTH,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Matches(new RegExp(`^\\d{${OTP_LENGTH}}$`), {
    message: `otp must be a ${OTP_LENGTH}-digit code`,
  })
  otp!: string;
}
