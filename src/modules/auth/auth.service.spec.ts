import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { EMAIL_SEND_FAILED_MESSAGE } from '../../constants/messages.constants';
import { OTP_PURPOSE_REGISTRATION } from '../../constants/otp.constants';
import { DatabaseService } from '../../database/database.service';
import { EmailService } from '../notifications/email/email.service';
import { OtpService } from '../otp/otp.service';
import { AuthService } from './auth.service';
import type { RegisterDto } from './dto/register.dto';

describe('AuthService.register', () => {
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
  let otp: { issue: jest.Mock; clear: jest.Mock };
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

    expect(otp.issue).toHaveBeenCalledWith(
      'user-new',
      OTP_PURPOSE_REGISTRATION,
    );
    expect(email.sendRegistrationOtp).toHaveBeenCalledWith(
      normalized.email,
      '004281',
    );
    expect(otp.clear).not.toHaveBeenCalled();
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

  it('rejects an already verified user with a generic conflict', async () => {
    rows.push({
      id: 'user-verified',
      fullName: normalized.fullName,
      email: normalized.email,
      phone: normalized.phone,
      passwordHash: 'hash',
      otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    await expect(service.register(dto)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(otp.issue).not.toHaveBeenCalled();
    expect(email.sendRegistrationOtp).not.toHaveBeenCalled();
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

    await expect(service.register(dto)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(otp.issue).not.toHaveBeenCalled();
  });

  it('clears the OTP and stays recoverable when email delivery fails', async () => {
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
});
