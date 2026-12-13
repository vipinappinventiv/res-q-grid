import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, MaxLength } from 'class-validator';
import {
  OTP_PURPOSE_API_VALUES,
  type OtpPurposeApi,
} from '../../../constants/otp.constants';

export class ResendOtpDto {
  @ApiProperty({ example: 'ada@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    example: 'REGISTRATION',
    enum: OTP_PURPOSE_API_VALUES,
  })
  @IsIn(OTP_PURPOSE_API_VALUES)
  purpose!: OtpPurposeApi;
}
