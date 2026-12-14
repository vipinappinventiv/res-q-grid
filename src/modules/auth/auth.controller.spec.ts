import { ConflictException, UnauthorizedException } from '@nestjs/common';
import {
  LOGIN_SUCCESS_MESSAGE,
  LOGOUT_SUCCESS_MESSAGE,
  REGISTER_SUCCESS_MESSAGE,
  RESEND_OTP_SUCCESS_MESSAGE,
  VERIFY_OTP_SUCCESS_MESSAGE,
} from '../../constants/messages.constants';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { ResendOtpDto } from './dto/resend-otp.dto';
import type { VerifyOtpDto } from './dto/verify-otp.dto';
import type { AuthenticatedSessionContext } from './session-auth.types';

describe('AuthController', () => {
  const dto: RegisterDto = {
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
    password: 'CorrectHorseBattery!',
  };

  const resendDto: ResendOtpDto = {
    email: 'ada@example.com',
    purpose: 'REGISTRATION',
  };

  const verifyDto: VerifyOtpDto = {
    email: 'ada@example.com',
    otp: '004281',
  };

  const loginDto: LoginDto = {
    identifier: 'ada@example.com',
    password: 'CorrectHorseBattery!',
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

  it('delegates check-availability to AuthService', async () => {
    const auth = {
      checkAvailability: jest.fn().mockResolvedValue({
        identifier: 'email',
        available: true,
      }),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(
      controller.checkAvailability({ email: 'ada@example.com' }),
    ).resolves.toEqual({ identifier: 'email', available: true });
    expect(auth.checkAvailability).toHaveBeenCalledWith({
      email: 'ada@example.com',
    });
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

  it('returns the verified session payload from AuthService', async () => {
    const payload = {
      sessionToken: 'opaque-session-token',
      expiresAt: new Date('2027-01-10T14:18:10.899Z'),
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER' as const,
        status: 'ACTIVE' as const,
        otpVerifiedAt: new Date('2026-12-11T14:18:10.899Z'),
      },
      organizations: [],
      onboarding: {
        status: 'INCOMPLETE' as const,
        nextStep: 'SELECT_PARTICIPATION_TYPE' as const,
      },
    };
    const auth = {
      verifyOtp: jest.fn().mockResolvedValue(payload),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(controller.verifyOtp(verifyDto)).resolves.toEqual(payload);
    expect(auth.verifyOtp).toHaveBeenCalledWith(verifyDto);
    expect(VERIFY_OTP_SUCCESS_MESSAGE.length).toBeGreaterThan(0);
  });

  it('propagates unauthorized errors for invalid OTP', async () => {
    const auth = {
      verifyOtp: jest
        .fn()
        .mockRejectedValue(new UnauthorizedException('invalid')),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(controller.verifyOtp(verifyDto)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('returns the login session payload from AuthService', async () => {
    const payload = {
      sessionToken: 'opaque-session-token',
      expiresAt: new Date('2027-01-10T14:18:10.899Z'),
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER' as const,
        status: 'ACTIVE' as const,
        otpVerifiedAt: new Date('2026-12-11T14:18:10.899Z'),
      },
      organizations: [],
      onboarding: {
        status: 'INCOMPLETE' as const,
        nextStep: 'SELECT_PARTICIPATION_TYPE' as const,
      },
    };
    const auth = {
      login: jest.fn().mockResolvedValue(payload),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(controller.login(loginDto)).resolves.toEqual(payload);
    expect(auth.login).toHaveBeenCalledWith(loginDto);
    expect(LOGIN_SUCCESS_MESSAGE.length).toBeGreaterThan(0);
  });

  it('propagates unauthorized errors for invalid login', async () => {
    const auth = {
      login: jest.fn().mockRejectedValue(new UnauthorizedException('invalid')),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(controller.login(loginDto)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('delegates logout to AuthService with the authenticated context', async () => {
    const authContext: AuthenticatedSessionContext = {
      userId: 'user-1',
      sessionId: 'session-1',
      user: {
        id: 'user-1',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };
    const auth = {
      logout: jest.fn().mockResolvedValue(null),
    };
    const controller = new AuthController(auth as unknown as AuthService);

    await expect(controller.logout(authContext)).resolves.toBeNull();
    expect(auth.logout).toHaveBeenCalledWith(authContext);
    expect(LOGOUT_SUCCESS_MESSAGE.length).toBeGreaterThan(0);
  });
});
