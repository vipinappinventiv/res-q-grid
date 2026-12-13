import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({
    example: 'opaque-password-reset-token',
    description: 'Single-use token from verify-password-reset-otp.',
  })
  @IsString()
  @MinLength(1)
  resetToken!: string;

  @ApiProperty({ example: 'NewCorrectHorseBattery!', minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}
