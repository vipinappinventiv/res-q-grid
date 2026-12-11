import {
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import {
  EMAIL_SEND_FAILED_MESSAGE,
  OTP_RESEND_COOLDOWN_MESSAGE,
  REGISTER_ACCOUNT_EXISTS_MESSAGE,
  REGISTER_CONFLICT_MESSAGE,
  REGISTER_EMAIL_EXISTS_MESSAGE,
  REGISTER_IDENTITY_CONFLICT_MESSAGE,
  REGISTER_PHONE_EXISTS_MESSAGE,
} from '../../constants/messages.constants';
import { OTP_PURPOSE_REGISTRATION } from '../../constants/otp.constants';
import { DatabaseService } from '../../database/database.service';
import { EmailService } from '../notifications/email/email.service';
import { OtpService } from '../otp/otp.service';
import { AuthService } from './auth.service';
import type { RegisterDto } from './dto/register.dto';

describe('AuthService', () => {
  const dto: RegisterDto = {
    fullName: '  Ada   Lovelace  ',
    email: '  Ada@Example.COM ',
    phone: '00 1 (415) 555-2671',
    password: 'CorrectHorseBattery!',
  };

  const normalized = {
    fullName: 'Ada Lovelace',
    email: 'ada@example.com',
    phone: '+14155552671',
  };

  let rows: Array<{
    id: string;
    fullName: string;
    email: string;
    phone: string;
    passwordHash: string;
    otpVerifiedAt: Date | null;
  }>;
  let insertValues: Record<string, unknown> | undefined;
  let updateSet: Record<string, unknown> | undefined;
  let insertShouldFailWithUnique: boolean;
  let database: { db: Record<string, jest.Mock> };
  let otp: {
    issue: jest.Mock;
    clear: jest.Mock;
    acquireResendCooldown: jest.Mock;
    clearResendCooldown: jest.Mock;
  };
  let email: { sendRegistrationOtp: jest.Mock };
  let service: AuthService;

  beforeEach(() => {
    rows = [];
    insertValues = undefined;
    updateSet = undefined;
    insertShouldFailWithUnique = false;

    database = {
      db: {
        select: jest.fn(() => ({
          from: jest.fn(() => ({
            where: jest.fn(() =>
              Promise.resolve(
                rows.filter(
                  (row) =>
                    row.email === normalized.email ||
                    row.phone === normalized.phone,
                ),
              ),
            ),
          })),
        })),
        insert: jest.fn(() => ({
          values: jest.fn((values: Record<string, unknown>) => {
            insertValues = values;
            return {
              returning: jest.fn(() => {
                if (insertShouldFailWithUnique) {
                  const error = new Error('duplicate key') as Error & {
                    code: string;
                  };
                  error.code = '23505';
                  return Promise.reject(error);
                }

                const created = {
                  id: 'user-new',
                  fullName: String(values.fullName),
                  email: String(values.email),
                  phone: String(values.phone),
                  passwordHash: String(values.passwordHash),
                  otpVerifiedAt: null,
                };
                rows.push(created);
                return Promise.resolve([
                  { id: created.id, email: created.email },
                ]);
              }),
            };
          }),
        })),
        update: jest.fn(() => ({
          set: jest.fn((values: Record<string, unknown>) => {
            updateSet = values;
            return {
              where: jest.fn(() => {
                const target = rows.find((row) => row.id === 'user-pending');
                if (target !== undefined && updateSet !== undefined) {
                  target.fullName = String(updateSet.fullName);
                  target.passwordHash = String(updateSet.passwordHash);
                }
                return Promise.resolve(undefined);
              }),
            };
          }),
        })),
      },
    };

    otp = {
      issue: jest.fn().mockResolvedValue('004281'),
      clear: jest.fn().mockResolvedValue(undefined),
      acquireResendCooldown: jest.fn().mockResolvedValue(true),
      clearResendCooldown: jest.fn().mockResolvedValue(undefined),
    };

    email = {
      sendRegistrationOtp: jest.fn().mockResolvedValue(undefined),
    };

    service = new AuthService(
      database as unknown as DatabaseService,
      otp as unknown as OtpService,
      email as unknown as EmailService,
    );
  });

  describe('register', () => {
    it('registers a new user, hashes the password, and emails an OTP', async () => {
      const result = await service.register(dto);

      expect(result).toEqual({
        registrationStatus: 'pending_otp',
        email: normalized.email,
      });
      expect(insertValues).toEqual(
        expect.objectContaining({
          fullName: normalized.fullName,
          email: normalized.email,
          phone: normalized.phone,
          otpVerifiedAt: null,
        }),
      );
      expect(insertValues?.passwordHash).toEqual(expect.any(String));
      expect(insertValues?.passwordHash).not.toBe(dto.password);
      await expect(
        argon2.verify(String(insertValues?.passwordHash), dto.password),
      ).resolves.toBe(true);

      expect(otp.acquireResendCooldown).toHaveBeenCalledWith(
        'user-new',
        OTP_PURPOSE_REGISTRATION,
      );
      expect(otp.issue).toHaveBeenCalledWith(
        'user-new',
        OTP_PURPOSE_REGISTRATION,
      );
      expect(email.sendRegistrationOtp).toHaveBeenCalledWith(
        normalized.email,
        '004281',
      );
      expect(otp.clear).not.toHaveBeenCalled();
      expect(otp.clearResendCooldown).not.toHaveBeenCalled();
    });

    it('normalizes email and phone before lookup and storage', async () => {
      await service.register(dto);

      expect(insertValues?.email).toBe('ada@example.com');
      expect(insertValues?.phone).toBe('+14155552671');
    });

    it('resumes a matching pending user and updates password/fullName', async () => {
      rows.push({
        id: 'user-pending',
        fullName: 'Old Name',
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'old-hash',
        otpVerifiedAt: null,
      });

      const result = await service.register({
        ...dto,
        fullName: 'New Name',
        password: 'BrandNewPassword1',
      });

      expect(result.registrationStatus).toBe('pending_otp');
      expect(database.db.insert).not.toHaveBeenCalled();
      expect(updateSet?.fullName).toBe('New Name');
      expect(updateSet?.passwordHash).not.toBe('BrandNewPassword1');
      expect(updateSet?.passwordHash).not.toBe('old-hash');
      await expect(
        argon2.verify(String(updateSet?.passwordHash), 'BrandNewPassword1'),
      ).resolves.toBe(true);
      expect(otp.issue).toHaveBeenCalledWith(
        'user-pending',
        OTP_PURPOSE_REGISTRATION,
      );
    });

    it('rejects a verified matching account with account-exists message', async () => {
      rows.push({
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      });

      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_ACCOUNT_EXISTS_MESSAGE,
        status: HttpStatus.CONFLICT,
      });
      expect(otp.issue).not.toHaveBeenCalled();
      expect(email.sendRegistrationOtp).not.toHaveBeenCalled();
    });

    it('rejects when only the email is already registered', async () => {
      rows.push({
        id: 'user-email',
        fullName: 'Email Owner',
        email: normalized.email,
        phone: '+19999999999',
        passwordHash: 'hash-a',
        otpVerifiedAt: null,
      });

      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_EMAIL_EXISTS_MESSAGE,
        status: HttpStatus.CONFLICT,
      });
      expect(otp.issue).not.toHaveBeenCalled();
    });

    it('rejects when only the phone is already registered', async () => {
      rows.push({
        id: 'user-phone',
        fullName: 'Phone Owner',
        email: 'other@example.com',
        phone: normalized.phone,
        passwordHash: 'hash-b',
        otpVerifiedAt: null,
      });

      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_PHONE_EXISTS_MESSAGE,
        status: HttpStatus.CONFLICT,
      });
      expect(otp.issue).not.toHaveBeenCalled();
    });

    it('rejects when email and phone belong to different users', async () => {
      rows.push(
        {
          id: 'user-email',
          fullName: 'Email Owner',
          email: normalized.email,
          phone: '+19999999999',
          passwordHash: 'hash-a',
          otpVerifiedAt: null,
        },
        {
          id: 'user-phone',
          fullName: 'Phone Owner',
          email: 'other@example.com',
          phone: normalized.phone,
          passwordHash: 'hash-b',
          otpVerifiedAt: null,
        },
      );

      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_IDENTITY_CONFLICT_MESSAGE,
        status: HttpStatus.CONFLICT,
      });
      expect(otp.issue).not.toHaveBeenCalled();
    });

    it('clears the OTP and cooldown when email delivery fails', async () => {
      email.sendRegistrationOtp.mockRejectedValue(
        new Error(EMAIL_SEND_FAILED_MESSAGE),
      );

      await expect(service.register(dto)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(otp.issue).toHaveBeenCalledWith(
        'user-new',
        OTP_PURPOSE_REGISTRATION,
      );
      expect(otp.clear).toHaveBeenCalledWith(
        'user-new',
        OTP_PURPOSE_REGISTRATION,
      );
      expect(otp.clearResendCooldown).toHaveBeenCalledWith(
        'user-new',
        OTP_PURPOSE_REGISTRATION,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]?.otpVerifiedAt).toBeNull();
    });

    it('handles a concurrent unique-constraint race by resuming the pending user', async () => {
      insertShouldFailWithUnique = true;
      rows.push({
        id: 'user-pending',
        fullName: 'Old Name',
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'old-hash',
        otpVerifiedAt: null,
      });

      const result = await service.register(dto);

      expect(result).toEqual({
        registrationStatus: 'pending_otp',
        email: normalized.email,
      });
      expect(updateSet?.fullName).toBe(normalized.fullName);
      expect(otp.issue).toHaveBeenCalledWith(
        'user-pending',
        OTP_PURPOSE_REGISTRATION,
      );
    });

    it('maps unique-constraint races to specific conflicts', async () => {
      insertShouldFailWithUnique = true;

      rows.push({
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      });
      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_ACCOUNT_EXISTS_MESSAGE,
        status: HttpStatus.CONFLICT,
      });

      rows.length = 0;
      rows.push({
        id: 'user-email',
        fullName: 'Email Owner',
        email: normalized.email,
        phone: '+19999999999',
        passwordHash: 'hash-a',
        otpVerifiedAt: null,
      });
      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_EMAIL_EXISTS_MESSAGE,
        status: HttpStatus.CONFLICT,
      });

      rows.length = 0;
      rows.push({
        id: 'user-phone',
        fullName: 'Phone Owner',
        email: 'other@example.com',
        phone: normalized.phone,
        passwordHash: 'hash-b',
        otpVerifiedAt: null,
      });
      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_PHONE_EXISTS_MESSAGE,
        status: HttpStatus.CONFLICT,
      });

      rows.length = 0;
      rows.push(
        {
          id: 'user-email',
          fullName: 'Email Owner',
          email: normalized.email,
          phone: '+19999999999',
          passwordHash: 'hash-a',
          otpVerifiedAt: null,
        },
        {
          id: 'user-phone',
          fullName: 'Phone Owner',
          email: 'other@example.com',
          phone: normalized.phone,
          passwordHash: 'hash-b',
          otpVerifiedAt: null,
        },
      );
      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_IDENTITY_CONFLICT_MESSAGE,
        status: HttpStatus.CONFLICT,
      });

      rows.length = 0;
      await expect(service.register(dto)).rejects.toMatchObject({
        message: REGISTER_CONFLICT_MESSAGE,
        status: HttpStatus.CONFLICT,
      });
      expect(otp.issue).not.toHaveBeenCalled();
    });

    it('rejects registration OTP delivery when the shared cooldown is active', async () => {
      otp.acquireResendCooldown.mockResolvedValue(false);

      await expect(service.register(dto)).rejects.toMatchObject({
        response: OTP_RESEND_COOLDOWN_MESSAGE,
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
      expect(otp.issue).not.toHaveBeenCalled();
      expect(email.sendRegistrationOtp).not.toHaveBeenCalled();
    });
  });

  describe('resendOtp', () => {
    it('issues and emails a fresh OTP for a pending registration', async () => {
      rows.push({
        id: 'user-pending',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        otpVerifiedAt: null,
      });

      await expect(
        service.resendOtp({ email: '  Ada@Example.COM ' }),
      ).resolves.toEqual({ email: normalized.email });

      expect(otp.acquireResendCooldown).toHaveBeenCalledWith(
        'user-pending',
        OTP_PURPOSE_REGISTRATION,
      );
      expect(otp.issue).toHaveBeenCalledWith(
        'user-pending',
        OTP_PURPOSE_REGISTRATION,
      );
      expect(email.sendRegistrationOtp).toHaveBeenCalledWith(
        normalized.email,
        '004281',
      );
    });

    it('returns the same generic response for an unknown email', async () => {
      await expect(
        service.resendOtp({ email: normalized.email }),
      ).resolves.toEqual({ email: normalized.email });

      expect(otp.acquireResendCooldown).not.toHaveBeenCalled();
      expect(otp.issue).not.toHaveBeenCalled();
      expect(email.sendRegistrationOtp).not.toHaveBeenCalled();
    });

    it('returns the same generic response for a verified user', async () => {
      rows.push({
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      });

      await expect(
        service.resendOtp({ email: normalized.email }),
      ).resolves.toEqual({ email: normalized.email });

      expect(otp.acquireResendCooldown).not.toHaveBeenCalled();
      expect(otp.issue).not.toHaveBeenCalled();
      expect(email.sendRegistrationOtp).not.toHaveBeenCalled();
    });

    it('rejects when the shared cooldown is active', async () => {
      rows.push({
        id: 'user-pending',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        otpVerifiedAt: null,
      });
      otp.acquireResendCooldown.mockResolvedValue(false);

      await expect(
        service.resendOtp({ email: normalized.email }),
      ).rejects.toMatchObject({
        response: OTP_RESEND_COOLDOWN_MESSAGE,
        status: HttpStatus.TOO_MANY_REQUESTS,
      });
      expect(otp.issue).not.toHaveBeenCalled();
      expect(email.sendRegistrationOtp).not.toHaveBeenCalled();
    });

    it('clears OTP and cooldown so email failure does not block recovery', async () => {
      rows.push({
        id: 'user-pending',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        otpVerifiedAt: null,
      });
      email.sendRegistrationOtp.mockRejectedValue(
        new Error(EMAIL_SEND_FAILED_MESSAGE),
      );

      await expect(
        service.resendOtp({ email: normalized.email }),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);

      expect(otp.clear).toHaveBeenCalledWith(
        'user-pending',
        OTP_PURPOSE_REGISTRATION,
      );
      expect(otp.clearResendCooldown).toHaveBeenCalledWith(
        'user-pending',
        OTP_PURPOSE_REGISTRATION,
      );
    });

    it('allows only one concurrent resend to acquire the cooldown', async () => {
      rows.push({
        id: 'user-pending',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        otpVerifiedAt: null,
      });

      let held = false;
      otp.acquireResendCooldown.mockImplementation(() => {
        if (held) {
          return Promise.resolve(false);
        }
        held = true;
        return Promise.resolve(true);
      });

      const results = await Promise.allSettled([
        service.resendOtp({ email: normalized.email }),
        service.resendOtp({ email: normalized.email }),
      ]);

      const fulfilled = results.filter(
        (result) => result.status === 'fulfilled',
      );
      const rejected = results.filter((result) => result.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.status).toBe('rejected');
      if (rejected[0]?.status === 'rejected') {
        expect(rejected[0].reason).toBeInstanceOf(HttpException);
        expect((rejected[0].reason as HttpException).getStatus()).toBe(
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      expect(otp.issue).toHaveBeenCalledTimes(1);
      expect(email.sendRegistrationOtp).toHaveBeenCalledTimes(1);
    });
  });
});
