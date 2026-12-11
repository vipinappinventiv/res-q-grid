import { ConflictException } from '@nestjs/common';
import {
  REGISTER_SUCCESS_MESSAGE,
  RESEND_OTP_SUCCESS_MESSAGE,
} from '../../constants/messages.constants';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import type { RegisterDto } from './dto/register.dto';
import type { ResendOtpDto } from './dto/resend-otp.dto';

describe('AuthController', () => {
  const dto: RegisterDto = {
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    password: 'CorrectHorseBattery!',
  };

  const resendDto: ResendOtpDto = {
    email: 'ada@example.com',
  };

  it('returns the pending registration payload from AuthService', async () => {
    const auth = {
      register: jest.fn().mockResolvedValue({
        registrationStatus: 'pending_otp',
        email: 'ada@example.com',
      }),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(controller.register(dto)).resolves.toEqual({
      registrationStatus: 'pending_otp',
      email: 'ada@example.com',
    });
    expect(auth.register).toHaveBeenCalledWith(dto);
    expect(REGISTER_SUCCESS_MESSAGE.length).toBeGreaterThan(0);
  });

  it('propagates conflict errors for the response envelope', async () => {
    const auth = {
      register: jest.fn().mockRejectedValue(new ConflictException('conflict')),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(controller.register(dto)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('returns the resend payload from AuthService', async () => {
    const auth = {
      resendOtp: jest.fn().mockResolvedValue({ email: 'ada@example.com' }),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(controller.resendOtp(resendDto)).resolves.toEqual({
      email: 'ada@example.com',
    });
    expect(auth.resendOtp).toHaveBeenCalledWith(resendDto);
    expect(RESEND_OTP_SUCCESS_MESSAGE.length).toBeGreaterThan(0);
  });
});
