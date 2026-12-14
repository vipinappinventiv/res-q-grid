import {
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { hashSessionToken } from '../../common/session/session-token';
import type { AppConfig } from '../../config/env.validation';
import { AVAILABILITY_CHECK_ALREADY_REGISTERED } from '../../constants/availability-check.constants';
import {
  EMAIL_SEND_FAILED_MESSAGE,
  LOGIN_INVALID_MESSAGE,
  OTP_RESEND_COOLDOWN_MESSAGE,
  REGISTER_ACCOUNT_EXISTS_MESSAGE,
  REGISTER_CONFLICT_MESSAGE,
  REGISTER_EMAIL_DELIVERY_MESSAGE,
  REGISTER_EMAIL_EXISTS_MESSAGE,
  REGISTER_IDENTITY_CONFLICT_MESSAGE,
  REGISTER_PHONE_EXISTS_MESSAGE,
  RESET_PASSWORD_INVALID_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
  VERIFY_OTP_INVALID_MESSAGE,
  VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE,
} from '../../constants/messages.constants';
import {
  OTP_PURPOSE_PASSWORD_RESET,
  OTP_PURPOSE_REGISTRATION,
} from '../../constants/otp.constants';
import { PASSWORD_RESET_TOKEN_TTL_SECONDS } from '../../constants/password-reset.constants';
import { SESSION_TTL_SECONDS_DEFAULT } from '../../constants/session.constants';
import { DatabaseService } from '../../database/database.service';
import {
  memberships,
  organizationLocations,
  sessions as sessionsTable,
  users,
} from '../../database/schema';
import { EmailService } from '../notifications/email/email.service';
import { OtpService } from '../otp/otp.service';
import {
  AuthService,
  type AuthOrganizationCapability,
  type AuthOrganizationStatus,
  type AuthOrganizationType,
  type AuthMembershipRole,
  type AuthMembershipStatus,
} from './auth.service';
import type { RegisterDto } from './dto/register.dto';
import type { AuthenticatedSessionContext } from './session-auth.types';

type TestUser = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  passwordHash: string;
  platformRole: 'USER' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  otpVerifiedAt: Date | null;
  profilePicUrl?: string | null;
};

type MembershipOrgRow = {
  id: string;
  name: string;
  type: AuthOrganizationType;
  capability: AuthOrganizationCapability;
  status: AuthOrganizationStatus;
  membershipId: string;
  membershipRole: AuthMembershipRole;
  membershipStatus: AuthMembershipStatus;
};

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

  const verifyDto = {
    email: '  Ada@Example.COM ',
    otp: '004281',
  };

  let rows: TestUser[];
  let sessions: Array<Record<string, unknown>>;
  let membershipOrgRows: MembershipOrgRow[];
  let locationOrganizationIds: string[];
  let insertValues: Record<string, unknown> | undefined;
  let updateSet: Record<string, unknown> | undefined;
  let insertShouldFailWithUnique: boolean;
  let sessionInsertShouldFail: boolean;
  let sessionUpdateShouldFail: boolean;
  let userSelectShouldFail: boolean;
  let sessionStore: Array<{
    id: string;
    userId: string;
    revokedAt: Date | null;
  }>;
  let transactionShouldFail: boolean;
  let database: { db: Record<string, jest.Mock> };
  let otp: {
    issue: jest.Mock;
    clear: jest.Mock;
    acquireResendCooldown: jest.Mock;
    clearResendCooldown: jest.Mock;
    verifyAndConsume: jest.Mock;
  };
  let email: {
    sendRegistrationOtp: jest.Mock;
    sendPasswordResetOtp: jest.Mock;
  };
  let redis: {
    set: jest.Mock;
    eval: jest.Mock;
  };
  let service: AuthService;

  beforeEach(() => {
    rows = [];
    sessions = [];
    membershipOrgRows = [];
    locationOrganizationIds = [];
    insertValues = undefined;
    updateSet = undefined;
    insertShouldFailWithUnique = false;
    sessionInsertShouldFail = false;
    sessionUpdateShouldFail = false;
    userSelectShouldFail = false;
    sessionStore = [];
    transactionShouldFail = false;

    database = {
      db: {
        select: jest.fn(() => ({
          from: jest.fn((table: unknown) => {
            if (table === memberships) {
              return {
                innerJoin: jest.fn(() => ({
                  where: jest.fn(() => Promise.resolve(membershipOrgRows)),
                })),
              };
            }

            if (table === organizationLocations) {
              return {
                where: jest.fn(() =>
                  Promise.resolve(
                    locationOrganizationIds.map((organizationId) => ({
                      organizationId,
                    })),
                  ),
                ),
              };
            }

            return {
              where: jest.fn(() => {
                if (userSelectShouldFail) {
                  return Promise.reject(new Error('database failed'));
                }

                return Promise.resolve([...rows]);
              }),
            };
          }),
        })),
        insert: jest.fn(() => ({
          values: jest.fn((values: Record<string, unknown>) => {
            if ('tokenHash' in values) {
              if (sessionInsertShouldFail) {
                return Promise.reject(new Error('database failed'));
              }

              sessions.push(values);
              return Promise.resolve(undefined);
            }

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

                const created: TestUser = {
                  id: 'user-new',
                  fullName: String(values.fullName),
                  email: String(values.email),
                  phone: String(values.phone),
                  passwordHash: String(values.passwordHash),
                  platformRole: 'USER',
                  status: 'ACTIVE',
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
              where: jest.fn((condition: unknown) => {
                if ('revokedAt' in values) {
                  if (sessionUpdateShouldFail) {
                    return Promise.reject(new Error('database failed'));
                  }

                  const sessionId = extractSqlParam(condition);
                  const target = sessionStore.find(
                    (session) => session.id === sessionId,
                  );
                  if (target !== undefined) {
                    target.revokedAt = values.revokedAt as Date;
                  }
                  return Promise.resolve(undefined);
                }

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
        transaction: jest.fn(
          async (
            callback: (tx: Record<string, jest.Mock>) => Promise<unknown>,
          ) => {
            if (transactionShouldFail) {
              throw new Error('transaction failed');
            }

            const tx = {
              update: jest.fn(() => ({
                set: jest.fn((values: Record<string, unknown>) => ({
                  where: jest.fn(() => ({
                    returning: jest.fn(() => {
                      const target = rows.find(
                        (row) =>
                          row.email === normalized.email &&
                          row.otpVerifiedAt === null,
                      );

                      if (target === undefined) {
                        return Promise.resolve([]);
                      }

                      target.otpVerifiedAt = values.otpVerifiedAt as Date;
                      return Promise.resolve([
                        {
                          id: target.id,
                          fullName: target.fullName,
                          email: target.email,
                          phone: target.phone,
                          platformRole: target.platformRole,
                          status: target.status,
                          otpVerifiedAt: target.otpVerifiedAt,
                        },
                      ]);
                    }),
                  })),
                })),
              })),
              insert: jest.fn(() => ({
                values: jest.fn((values: Record<string, unknown>) => {
                  sessions.push(values);
                  return Promise.resolve(undefined);
                }),
              })),
            };

            return callback(tx);
          },
        ),
      },
    };

    otp = {
      issue: jest.fn().mockResolvedValue('004281'),
      clear: jest.fn().mockResolvedValue(undefined),
      acquireResendCooldown: jest.fn().mockResolvedValue(true),
      clearResendCooldown: jest.fn().mockResolvedValue(undefined),
      verifyAndConsume: jest.fn().mockResolvedValue(true),
    };

    email = {
      sendRegistrationOtp: jest.fn().mockResolvedValue(undefined),
      sendPasswordResetOtp: jest.fn().mockResolvedValue(undefined),
    };

    redis = {
      set: jest.fn().mockResolvedValue('OK'),
      eval: jest.fn((script: string) => {
        if (script.includes("redis.call('INCR'")) {
          return Promise.resolve(1);
        }

        return Promise.resolve('user-verified');
      }),
    };

    const config = {
      get: (key: keyof AppConfig) => {
        if (key === 'SESSION_TTL_SECONDS') {
          return SESSION_TTL_SECONDS_DEFAULT;
        }

        throw new Error(`unexpected config key: ${String(key)}`);
      },
    } as unknown as ConfigService<AppConfig, true>;

    service = new AuthService(
      database as unknown as DatabaseService,
      otp as unknown as OtpService,
      email as unknown as EmailService,
      redis as unknown as import('../../redis/redis.service').RedisService,
      config,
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
      expect(insertValues).not.toHaveProperty('platformRole');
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
          platformRole: 'USER',
          status: 'ACTIVE',
          otpVerifiedAt: null,
        },
        {
          id: 'user-phone',
          fullName: 'Phone Owner',
          email: 'other@example.com',
          phone: normalized.phone,
          passwordHash: 'hash-b',
          platformRole: 'USER',
          status: 'ACTIVE',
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
          platformRole: 'USER',
          status: 'ACTIVE',
          otpVerifiedAt: null,
        },
        {
          id: 'user-phone',
          fullName: 'Phone Owner',
          email: 'other@example.com',
          phone: normalized.phone,
          passwordHash: 'hash-b',
          platformRole: 'USER',
          status: 'ACTIVE',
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

  describe('checkAvailability', () => {
    it('reports an available email', async () => {
      await expect(
        service.checkAvailability({ email: '  Ada@Example.COM ' }),
      ).resolves.toEqual({ identifier: 'email', available: true });
    });

    it('reports an existing verified email as unavailable', async () => {
      rows.push({
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      });

      await expect(
        service.checkAvailability({ email: normalized.email }),
      ).resolves.toEqual({
        identifier: 'email',
        available: false,
        reason: AVAILABILITY_CHECK_ALREADY_REGISTERED,
      });
    });

    it('treats a pending registration email as unavailable', async () => {
      rows.push({
        id: 'user-pending',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
      });

      await expect(
        service.checkAvailability({ email: normalized.email }),
      ).resolves.toEqual({
        identifier: 'email',
        available: false,
        reason: AVAILABILITY_CHECK_ALREADY_REGISTERED,
      });
    });

    it('reports an available phone', async () => {
      await expect(
        service.checkAvailability({ phone: '+14155552671' }),
      ).resolves.toEqual({ identifier: 'phone', available: true });
    });

    it('reports an existing phone as unavailable', async () => {
      rows.push({
        id: 'user-phone',
        fullName: normalized.fullName,
        email: 'other@example.com',
        phone: normalized.phone,
        passwordHash: 'hash',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
      });

      await expect(
        service.checkAvailability({ phone: '00 1 (415) 555-2671' }),
      ).resolves.toEqual({
        identifier: 'phone',
        available: false,
        reason: AVAILABILITY_CHECK_ALREADY_REGISTERED,
      });
    });

    it('propagates database failures without leaking identifier details', async () => {
      userSelectShouldFail = true;

      await expect(
        service.checkAvailability({ email: normalized.email }),
      ).rejects.toThrow('database failed');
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
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
      });

      await expect(
        service.resendOtp({
          email: '  Ada@Example.COM ',
          purpose: 'REGISTRATION',
        }),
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
        service.resendOtp({ email: normalized.email, purpose: 'REGISTRATION' }),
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
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      });

      await expect(
        service.resendOtp({ email: normalized.email, purpose: 'REGISTRATION' }),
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
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
      });
      otp.acquireResendCooldown.mockResolvedValue(false);

      await expect(
        service.resendOtp({ email: normalized.email, purpose: 'REGISTRATION' }),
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
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
      });
      email.sendRegistrationOtp.mockRejectedValue(
        new Error(EMAIL_SEND_FAILED_MESSAGE),
      );

      await expect(
        service.resendOtp({ email: normalized.email, purpose: 'REGISTRATION' }),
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
        platformRole: 'USER',
        status: 'ACTIVE',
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
        service.resendOtp({ email: normalized.email, purpose: 'REGISTRATION' }),
        service.resendOtp({ email: normalized.email, purpose: 'REGISTRATION' }),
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

  describe('verifyOtp', () => {
    function pushPendingUser(): void {
      rows.push({
        id: 'user-pending',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
      });
    }

    it('verifies OTP, stores only the session hash, and returns the opaque token', async () => {
      pushPendingUser();
      const before = Date.now();

      const result = await service.verifyOtp(verifyDto);

      const after = Date.now();
      expect(otp.verifyAndConsume).toHaveBeenCalledWith(
        'user-pending',
        OTP_PURPOSE_REGISTRATION,
        '004281',
      );
      expect(result.sessionToken).toEqual(expect.any(String));
      expect(result.sessionToken.length).toBeGreaterThan(20);
      expect(result.user.id).toBe('user-pending');
      expect(result.user.fullName).toBe(normalized.fullName);
      expect(result.user.email).toBe(normalized.email);
      expect(result.user.phone).toBe(normalized.phone);
      expect(result.user.platformRole).toBe('USER');
      expect(result.user.status).toBe('ACTIVE');
      expect(result.user.otpVerifiedAt).toBeInstanceOf(Date);
      expect(result.user).not.toHaveProperty('passwordHash');
      expect(result.organizations).toEqual([]);
      expect(result.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'SELECT_PARTICIPATION_TYPE',
      });
      expect(sessions).toHaveLength(1);
      expect(sessions[0]?.userId).toBe('user-pending');
      expect(sessions[0]?.tokenHash).toBe(
        hashSessionToken(result.sessionToken),
      );
      expect(sessions[0]?.expiresAt).toBeInstanceOf(Date);
      expect(sessions[0]?.tokenHash).not.toBe(result.sessionToken);
      expect(JSON.stringify(sessions[0])).not.toContain(result.sessionToken);

      const expiresAt = result.expiresAt.getTime();
      expect(expiresAt).toBeGreaterThanOrEqual(
        before + SESSION_TTL_SECONDS_DEFAULT * 1000,
      );
      expect(expiresAt).toBeLessThanOrEqual(
        after + SESSION_TTL_SECONDS_DEFAULT * 1000,
      );
      expect(rows[0]?.otpVerifiedAt).toBeInstanceOf(Date);
    });

    it('rejects an invalid OTP without creating a session', async () => {
      pushPendingUser();
      otp.verifyAndConsume.mockResolvedValue(false);

      await expect(service.verifyOtp(verifyDto)).rejects.toMatchObject({
        message: VERIFY_OTP_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
      expect(database.db.transaction).not.toHaveBeenCalled();
      expect(sessions).toHaveLength(0);
      expect(rows[0]?.otpVerifiedAt).toBeNull();
    });

    it('rejects an expired or missing OTP the same way as invalid', async () => {
      pushPendingUser();
      otp.verifyAndConsume.mockResolvedValue(false);

      await expect(
        service.verifyOtp({ email: normalized.email, otp: '000000' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(sessions).toHaveLength(0);
    });

    it('rejects an already verified user without consuming OTP', async () => {
      rows.push({
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      });

      await expect(service.verifyOtp(verifyDto)).rejects.toMatchObject({
        message: VERIFY_OTP_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
      expect(otp.verifyAndConsume).not.toHaveBeenCalled();
      expect(database.db.transaction).not.toHaveBeenCalled();
    });

    it('rejects an unknown email without creating a session', async () => {
      await expect(service.verifyOtp(verifyDto)).rejects.toMatchObject({
        message: VERIFY_OTP_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
      expect(otp.verifyAndConsume).not.toHaveBeenCalled();
      expect(sessions).toHaveLength(0);
    });

    it('propagates a transaction failure after OTP consumption', async () => {
      pushPendingUser();
      transactionShouldFail = true;

      await expect(service.verifyOtp(verifyDto)).rejects.toThrow(
        'transaction failed',
      );
      expect(otp.verifyAndConsume).toHaveBeenCalledTimes(1);
      expect(sessions).toHaveLength(0);
      expect(rows[0]?.otpVerifiedAt).toBeNull();
    });

    it('allows only one concurrent verification to create a session', async () => {
      pushPendingUser();

      let consumed = false;
      otp.verifyAndConsume.mockImplementation(() => {
        if (consumed) {
          return Promise.resolve(false);
        }
        consumed = true;
        return Promise.resolve(true);
      });

      const results = await Promise.allSettled([
        service.verifyOtp(verifyDto),
        service.verifyOtp(verifyDto),
      ]);

      const fulfilled = results.filter(
        (result) => result.status === 'fulfilled',
      );
      const rejected = results.filter((result) => result.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(sessions).toHaveLength(1);
      expect(otp.verifyAndConsume).toHaveBeenCalledTimes(2);
      if (rejected[0]?.status === 'rejected') {
        expect(rejected[0].reason).toBeInstanceOf(UnauthorizedException);
      }
    });

    it('rejects a second verification when the user is already verified in the transaction', async () => {
      pushPendingUser();
      otp.verifyAndConsume.mockResolvedValue(true);

      await service.verifyOtp(verifyDto);
      await expect(service.verifyOtp(verifyDto)).rejects.toMatchObject({
        message: VERIFY_OTP_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
      expect(sessions).toHaveLength(1);
    });
  });

  describe('login', () => {
    const password = 'CorrectHorseBattery!';

    async function pushVerifiedUser(
      overrides: Partial<TestUser> = {},
    ): Promise<TestUser> {
      const passwordHash = await argon2.hash(password, {
        type: argon2.argon2id,
      });
      const user: TestUser = {
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash,
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
        ...overrides,
      };
      rows.push(user);
      return user;
    }

    it('logs in with a normalized email and stores only the session hash', async () => {
      await pushVerifiedUser();
      const before = Date.now();

      const result = await service.login({
        identifier: '  Ada@Example.COM ',
        password,
      });

      const after = Date.now();
      expect(result.sessionToken.length).toBeGreaterThan(20);
      expect(result.user.email).toBe(normalized.email);
      expect(result.user).not.toHaveProperty('passwordHash');
      expect(result.organizations).toEqual([]);
      expect(result.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'SELECT_PARTICIPATION_TYPE',
      });
      expect(sessions).toHaveLength(1);
      expect(sessions[0]?.userId).toBe('user-verified');
      expect(sessions[0]?.tokenHash).toBe(
        hashSessionToken(result.sessionToken),
      );
      expect(sessions[0]?.tokenHash).not.toBe(result.sessionToken);
      expect(JSON.stringify(sessions[0])).not.toContain(result.sessionToken);
      expect(sessions[0]?.expiresAt).toBeInstanceOf(Date);

      const expiresAt = result.expiresAt.getTime();
      expect(expiresAt).toBeGreaterThanOrEqual(
        before + SESSION_TTL_SECONDS_DEFAULT * 1000,
      );
      expect(expiresAt).toBeLessThanOrEqual(
        after + SESSION_TTL_SECONDS_DEFAULT * 1000,
      );
    });

    it('logs in with a normalized phone number', async () => {
      await pushVerifiedUser();

      const result = await service.login({
        identifier: '00 1 (415) 555-2671',
        password,
      });

      expect(result.user.phone).toBe(normalized.phone);
      expect(result.user.email).toBe(normalized.email);
      expect(sessions).toHaveLength(1);
    });

    it('rejects an incorrect password with the generic auth message', async () => {
      await pushVerifiedUser();

      await expect(
        service.login({
          identifier: normalized.email,
          password: 'WrongPassword1',
        }),
      ).rejects.toMatchObject({
        message: LOGIN_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
      expect(sessions).toHaveLength(0);
    });

    it('rejects an unknown identifier with the same generic message', async () => {
      await expect(
        service.login({
          identifier: normalized.email,
          password,
        }),
      ).rejects.toMatchObject({
        message: LOGIN_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
      expect(sessions).toHaveLength(0);
    });

    it('rejects an unverified account with the same generic message', async () => {
      await pushVerifiedUser({ otpVerifiedAt: null });

      await expect(
        service.login({
          identifier: normalized.email,
          password,
        }),
      ).rejects.toMatchObject({
        message: LOGIN_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
      expect(sessions).toHaveLength(0);
    });

    it('rejects a suspended account with the same generic message', async () => {
      await pushVerifiedUser({ status: 'SUSPENDED' });

      await expect(
        service.login({
          identifier: normalized.phone,
          password,
        }),
      ).rejects.toMatchObject({
        message: LOGIN_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
      expect(sessions).toHaveLength(0);
    });

    it('propagates a database failure without returning a session token', async () => {
      await pushVerifiedUser();
      sessionInsertShouldFail = true;

      await expect(
        service.login({
          identifier: normalized.email,
          password,
        }),
      ).rejects.toThrow('database failed');
      expect(sessions).toHaveLength(0);
    });
  });

  describe('authenticated organizations and onboarding', () => {
    const password = 'CorrectHorseBattery!';

    async function pushVerifiedUser(): Promise<void> {
      rows.push({
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      });
    }

    function setMembership(
      organization: {
        id: string;
        name: string;
        type: AuthOrganizationType;
        capability: AuthOrganizationCapability;
        status: AuthOrganizationStatus;
        membershipRole: AuthMembershipRole;
        membershipId?: string;
        membershipStatus?: AuthMembershipStatus;
      },
      hasLocation: boolean,
    ): void {
      membershipOrgRows.push({
        membershipId:
          organization.membershipId ?? `membership-${organization.id}`,
        membershipStatus: organization.membershipStatus ?? 'ACTIVE',
        id: organization.id,
        name: organization.name,
        type: organization.type,
        capability: organization.capability,
        status: organization.status,
        membershipRole: organization.membershipRole,
      });
      if (hasLocation) {
        locationOrganizationIds.push(organization.id);
      }
    }

    it('returns empty organizations and SELECT_PARTICIPATION_TYPE when none exist', async () => {
      await pushVerifiedUser();

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.organizations).toEqual([]);
      expect(result.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'SELECT_PARTICIPATION_TYPE',
      });
    });

    it('marks household complete without a location', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-household',
          name: 'Ada Household',
          type: 'HOUSEHOLD',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
        },
        false,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.organizations).toEqual([
        {
          id: 'org-household',
          name: 'Ada Household',
          type: 'HOUSEHOLD',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
          hasLocation: false,
        },
      ]);
      expect(result.onboarding).toEqual({
        status: 'COMPLETE',
        nextStep: 'HOME',
      });
    });

    it('marks household complete with a location', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-household',
          name: 'Ada Household',
          type: 'HOUSEHOLD',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
        },
        true,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.organizations[0]?.hasLocation).toBe(true);
      expect(result.onboarding).toEqual({
        status: 'COMPLETE',
        nextStep: 'HOME',
      });
    });

    it('requires location for a business without one', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-restaurant',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
        },
        false,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.organizations[0]?.hasLocation).toBe(false);
      expect(result.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'ADD_LOCATION',
      });
    });

    it('marks a business with a location complete', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-restaurant',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
        },
        true,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.onboarding).toEqual({
        status: 'COMPLETE',
        nextStep: 'HOME',
      });
    });

    it('requires location for NGO without one', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-ngo',
          name: 'Help NGO',
          type: 'NGO',
          capability: 'RECEIVE',
          status: 'ACTIVE',
          membershipRole: 'ADMIN',
        },
        false,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'ADD_LOCATION',
      });
    });

    it('requires location for transport partner without one', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-transport',
          name: 'City Transport',
          type: 'TRANSPORT_PROVIDER',
          capability: 'TRANSPORT',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
        },
        false,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'ADD_LOCATION',
      });
    });

    it('requires location for collection center without one', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-center',
          name: 'Ward Collection Center',
          type: 'COLLECTION_CENTER',
          capability: 'RECEIVE',
          status: 'PENDING_VERIFICATION',
          membershipRole: 'OWNER',
        },
        false,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'ADD_LOCATION',
      });
    });

    it('marks organization with a location complete', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-shelter',
          name: 'Night Shelter',
          type: 'SHELTER',
          capability: 'RECEIVE',
          status: 'ACTIVE',
          membershipRole: 'MANAGER',
        },
        true,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.organizations[0]?.hasLocation).toBe(true);
      expect(result.onboarding).toEqual({
        status: 'COMPLETE',
        nextStep: 'HOME',
      });
    });

    it('returns multiple organizations with membership roles and ADD_LOCATION when any needs location', async () => {
      await pushVerifiedUser();
      setMembership(
        {
          id: 'org-household',
          name: 'Ada Household',
          type: 'HOUSEHOLD',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
        },
        false,
      );
      setMembership(
        {
          id: 'org-restaurant',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'MEMBER',
        },
        false,
      );

      const result = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(result.organizations).toEqual([
        {
          id: 'org-household',
          name: 'Ada Household',
          type: 'HOUSEHOLD',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
          hasLocation: false,
        },
        {
          id: 'org-restaurant',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'MEMBER',
          hasLocation: false,
        },
      ]);
      expect(result.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'ADD_LOCATION',
      });
    });

    it('returns the same organizations and onboarding shape from verify-otp and login', async () => {
      rows.push({
        id: 'user-pending',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
      });
      setMembership(
        {
          id: 'org-restaurant',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
        },
        true,
      );

      const verified = await service.verifyOtp(verifyDto);

      rows[0].otpVerifiedAt = new Date('2026-01-01T00:00:00.000Z');
      sessions.length = 0;

      const loggedIn = await service.login({
        identifier: normalized.email,
        password,
      });

      expect(verified.organizations).toEqual(loggedIn.organizations);
      expect(verified.onboarding).toEqual(loggedIn.onboarding);
      expect(verified.organizations).toEqual([
        {
          id: 'org-restaurant',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
          hasLocation: true,
        },
      ]);
      expect(verified.onboarding).toEqual({
        status: 'COMPLETE',
        nextStep: 'HOME',
      });
    });
  });

  describe('logout', () => {
    const authContext = {
      userId: 'user-1',
      sessionId: 'session-1',
      user: {
        id: 'user-1',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        platformRole: 'USER' as const,
        status: 'ACTIVE' as const,
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };

    beforeEach(() => {
      sessionStore = [
        { id: 'session-1', userId: 'user-1', revokedAt: null },
        { id: 'session-2', userId: 'user-1', revokedAt: null },
      ];
    });

    it('revokes the current session and returns null', async () => {
      await expect(service.logout(authContext)).resolves.toBeNull();

      expect(updateSet?.revokedAt).toBeInstanceOf(Date);
      expect(sessionStore[0]?.revokedAt).toBeInstanceOf(Date);
    });

    it('revokes only the authenticated sessionId', async () => {
      await service.logout(authContext);

      expect(sessionStore[0]?.id).toBe('session-1');
      expect(sessionStore[0]?.revokedAt).toBeInstanceOf(Date);
      expect(sessionStore[1]?.id).toBe('session-2');
      expect(sessionStore[1]?.revokedAt).toBeNull();
    });

    it('is idempotent when the session is already revoked', async () => {
      const first = sessionStore[0];
      if (first === undefined) {
        throw new Error('expected session-1 fixture');
      }
      first.revokedAt = new Date('2026-01-02T00:00:00.000Z');

      await expect(service.logout(authContext)).resolves.toBeNull();
      expect(sessionStore[0]?.revokedAt).toBeInstanceOf(Date);
      expect(sessionStore[1]?.revokedAt).toBeNull();
    });

    it('propagates database update failures', async () => {
      sessionUpdateShouldFail = true;

      await expect(service.logout(authContext)).rejects.toThrow(
        'database failed',
      );
      expect(sessionStore[0]?.revokedAt).toBeNull();
    });
  });

  describe('getProfile', () => {
    const authContext: AuthenticatedSessionContext = {
      userId: 'user-verified',
      sessionId: 'session-1',
      user: {
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };

    function pushProfileUser(overrides: Partial<TestUser> = {}): TestUser {
      const user: TestUser = {
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash-should-never-leak',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
        profilePicUrl: null,
        ...overrides,
      };
      rows.push(user);
      return user;
    }

    function setMembership(
      organization: {
        id: string;
        name: string;
        type: AuthOrganizationType;
        capability: AuthOrganizationCapability;
        status: AuthOrganizationStatus;
        membershipRole: AuthMembershipRole;
        membershipId?: string;
        membershipStatus?: AuthMembershipStatus;
      },
      hasLocation: boolean,
    ): void {
      membershipOrgRows.push({
        membershipId:
          organization.membershipId ?? `membership-${organization.id}`,
        membershipStatus: organization.membershipStatus ?? 'ACTIVE',
        id: organization.id,
        name: organization.name,
        type: organization.type,
        capability: organization.capability,
        status: organization.status,
        membershipRole: organization.membershipRole,
      });
      if (hasLocation) {
        locationOrganizationIds.push(organization.id);
      }
    }

    it('returns the authenticated user profile without sensitive fields', async () => {
      pushProfileUser();

      const result = await service.getProfile(authContext);

      expect(result.user).toEqual({
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        profilePicUrl: null,
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      });
      expect(result.organizations).toEqual([]);
      expect(result.user).not.toHaveProperty('passwordHash');
      expect(JSON.stringify(result)).not.toContain('hash-should-never-leak');
      expect(JSON.stringify(result)).not.toContain('tokenHash');
      expect(JSON.stringify(result)).not.toContain('sessionToken');
    });

    it('loads the user by authenticated userId', async () => {
      pushProfileUser({ id: 'other-user', email: 'other@example.com' });
      pushProfileUser({
        id: 'user-verified',
        fullName: 'Target User',
      });

      const result = await service.getProfile(authContext);

      expect(result.user.id).toBe('user-verified');
      expect(result.user.fullName).toBe('Target User');
    });

    it('returns an empty organizations array when the user has none', async () => {
      pushProfileUser();

      const result = await service.getProfile(authContext);

      expect(result.organizations).toEqual([]);
    });

    it('returns one organization with membership and location context', async () => {
      pushProfileUser();
      setMembership(
        {
          id: 'org-1',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
          membershipId: 'membership-1',
        },
        true,
      );

      const result = await service.getProfile(authContext);

      expect(result.organizations).toEqual([
        {
          id: 'org-1',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'ACTIVE',
          membership: {
            id: 'membership-1',
            role: 'OWNER',
            status: 'ACTIVE',
          },
          location: { isConfigured: true },
          onboarding: { status: 'COMPLETE', nextStep: null },
        },
      ]);
    });

    it('returns multiple organizations independently', async () => {
      pushProfileUser();
      setMembership(
        {
          id: 'org-1',
          name: 'ABC Restaurant',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'PENDING_VERIFICATION',
          membershipRole: 'OWNER',
          membershipId: 'membership-1',
        },
        true,
      );
      setMembership(
        {
          id: 'org-2',
          name: 'City Shelter',
          type: 'NGO',
          capability: 'RECEIVE',
          status: 'ACTIVE',
          membershipRole: 'MANAGER',
          membershipId: 'membership-2',
        },
        false,
      );

      const result = await service.getProfile(authContext);

      expect(result.organizations).toHaveLength(2);
      expect(result.organizations[0]).toMatchObject({
        id: 'org-1',
        status: 'PENDING_VERIFICATION',
        location: { isConfigured: true },
        onboarding: { status: 'COMPLETE', nextStep: null },
      });
      expect(result.organizations[1]).toMatchObject({
        id: 'org-2',
        membership: {
          id: 'membership-2',
          role: 'MANAGER',
          status: 'ACTIVE',
        },
        location: { isConfigured: false },
        onboarding: { status: 'INCOMPLETE', nextStep: 'ADD_LOCATION' },
      });
    });

    it('marks location missing as not configured with ADD_LOCATION', async () => {
      pushProfileUser();
      setMembership(
        {
          id: 'org-missing-location',
          name: 'Hotel',
          type: 'HOTEL',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'ADMIN',
        },
        false,
      );

      const result = await service.getProfile(authContext);

      expect(result.organizations[0]?.location.isConfigured).toBe(false);
      expect(result.organizations[0]?.onboarding).toEqual({
        status: 'INCOMPLETE',
        nextStep: 'ADD_LOCATION',
      });
    });

    it('keeps PENDING_VERIFICATION on organization.status without inventing onboarding nextStep', async () => {
      pushProfileUser();
      setMembership(
        {
          id: 'org-pending',
          name: 'Pending Org',
          type: 'RESTAURANT',
          capability: 'DONATE',
          status: 'PENDING_VERIFICATION',
          membershipRole: 'OWNER',
        },
        true,
      );

      const result = await service.getProfile(authContext);

      expect(result.organizations[0]?.status).toBe('PENDING_VERIFICATION');
      expect(result.organizations[0]?.onboarding).toEqual({
        status: 'COMPLETE',
        nextStep: null,
      });
    });

    it('treats HOUSEHOLD without location as complete for per-org onboarding', async () => {
      pushProfileUser();
      setMembership(
        {
          id: 'org-home',
          name: 'Home',
          type: 'HOUSEHOLD',
          capability: 'DONATE',
          status: 'ACTIVE',
          membershipRole: 'OWNER',
        },
        false,
      );

      const result = await service.getProfile(authContext);

      expect(result.organizations[0]?.location.isConfigured).toBe(false);
      expect(result.organizations[0]?.onboarding).toEqual({
        status: 'COMPLETE',
        nextStep: null,
      });
    });

    it('still returns a suspended user at the service layer (SessionAuthGuard rejects)', async () => {
      pushProfileUser({ status: 'SUSPENDED' });

      const result = await service.getProfile({
        ...authContext,
        user: { ...authContext.user, status: 'SUSPENDED' },
      });

      expect(result.user.status).toBe('SUSPENDED');
    });

    it('rejects when the authenticated user no longer exists', async () => {
      await expect(service.getProfile(authContext)).rejects.toMatchObject({
        message: USER_NOT_FOUND_MESSAGE,
        status: HttpStatus.NOT_FOUND,
      });
    });

    it('propagates database query failures', async () => {
      pushProfileUser();
      userSelectShouldFail = true;

      await expect(service.getProfile(authContext)).rejects.toThrow(
        'database failed',
      );
    });
  });

  describe('forgotPassword and password reset', () => {
    const password = 'CorrectHorseBattery!';
    const newPassword = 'NewCorrectHorseBattery!';

    async function pushVerifiedActiveUser(
      overrides: Partial<TestUser> = {},
    ): Promise<TestUser> {
      const passwordHash = await argon2.hash(password, {
        type: argon2.argon2id,
      });
      const user: TestUser = {
        id: 'user-verified',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash,
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
        ...overrides,
      };
      rows.push(user);
      return user;
    }

    it('sends a password-reset OTP for a verified ACTIVE user', async () => {
      await pushVerifiedActiveUser();

      await expect(
        service.forgotPassword({ email: '  Ada@Example.COM ' }),
      ).resolves.toEqual({ email: normalized.email });

      expect(otp.acquireResendCooldown).toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_PASSWORD_RESET,
      );
      expect(otp.issue).toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_PASSWORD_RESET,
      );
      expect(email.sendPasswordResetOtp).toHaveBeenCalledWith(
        normalized.email,
        '004281',
      );
      expect(email.sendRegistrationOtp).not.toHaveBeenCalled();
      expect(sessions).toHaveLength(0);
    });

    it('returns a generic response for unknown, unverified, and suspended users', async () => {
      await expect(
        service.forgotPassword({ email: normalized.email }),
      ).resolves.toEqual({ email: normalized.email });

      rows.push({
        id: 'user-pending',
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        passwordHash: 'hash',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: null,
      });
      await expect(
        service.forgotPassword({ email: normalized.email }),
      ).resolves.toEqual({ email: normalized.email });

      rows.length = 0;
      await pushVerifiedActiveUser({ status: 'SUSPENDED' });
      await expect(
        service.forgotPassword({ email: normalized.email }),
      ).resolves.toEqual({ email: normalized.email });

      expect(otp.issue).not.toHaveBeenCalled();
      expect(email.sendPasswordResetOtp).not.toHaveBeenCalled();
    });

    it('clears password-reset OTP and cooldown when email delivery fails', async () => {
      await pushVerifiedActiveUser();
      email.sendPasswordResetOtp.mockRejectedValue(
        new Error(EMAIL_SEND_FAILED_MESSAGE),
      );

      await expect(
        service.forgotPassword({ email: normalized.email }),
      ).rejects.toMatchObject({
        message: REGISTER_EMAIL_DELIVERY_MESSAGE,
        status: HttpStatus.SERVICE_UNAVAILABLE,
      });
      expect(otp.clear).toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_PASSWORD_RESET,
      );
      expect(otp.clearResendCooldown).toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_PASSWORD_RESET,
      );
    });

    it('resends password-reset OTP with an isolated purpose and cooldown', async () => {
      await pushVerifiedActiveUser();

      await service.resendOtp({
        email: normalized.email,
        purpose: 'PASSWORD_RESET',
      });

      expect(otp.acquireResendCooldown).toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_PASSWORD_RESET,
      );
      expect(otp.issue).toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_PASSWORD_RESET,
      );
      expect(email.sendPasswordResetOtp).toHaveBeenCalled();
    });

    it('keeps registration and password-reset OTP purposes isolated', async () => {
      await pushVerifiedActiveUser();
      await service.forgotPassword({ email: normalized.email });

      expect(otp.issue).toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_PASSWORD_RESET,
      );
      expect(otp.issue).not.toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_REGISTRATION,
      );
    });

    it('issues a reset token after a valid password-reset OTP', async () => {
      await pushVerifiedActiveUser();
      const before = Date.now();

      const result = await service.verifyPasswordResetOtp({
        email: normalized.email,
        otp: '004281',
      });
      const after = Date.now();

      expect(otp.verifyAndConsume).toHaveBeenCalledWith(
        'user-verified',
        OTP_PURPOSE_PASSWORD_RESET,
        '004281',
      );
      expect(result.resetToken.length).toBeGreaterThan(20);
      expect(redis.set).toHaveBeenCalledWith(
        expect.stringMatching(/^password-reset:[a-f0-9]{64}$/),
        'user-verified',
        PASSWORD_RESET_TOKEN_TTL_SECONDS,
      );
      expect(JSON.stringify(redis.set.mock.calls)).not.toContain(
        result.resetToken,
      );
      expect(result.expiresAt.getTime()).toBeGreaterThanOrEqual(
        before + PASSWORD_RESET_TOKEN_TTL_SECONDS * 1000,
      );
      expect(result.expiresAt.getTime()).toBeLessThanOrEqual(
        after + PASSWORD_RESET_TOKEN_TTL_SECONDS * 1000,
      );
      expect(sessions).toHaveLength(0);
    });

    it('rejects invalid password-reset OTPs and ineligible users', async () => {
      await pushVerifiedActiveUser();
      otp.verifyAndConsume.mockResolvedValue(false);

      await expect(
        service.verifyPasswordResetOtp({
          email: normalized.email,
          otp: '000000',
        }),
      ).rejects.toMatchObject({
        message: VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });

      rows.length = 0;
      await expect(
        service.verifyPasswordResetOtp({
          email: normalized.email,
          otp: '004281',
        }),
      ).rejects.toMatchObject({
        message: VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE,
      });
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('updates the password, revokes sessions, and rejects reused tokens', async () => {
      const user = await pushVerifiedActiveUser();
      sessionStore = [
        { id: 'session-1', userId: user.id, revokedAt: null },
        { id: 'session-2', userId: user.id, revokedAt: null },
      ];

      let passwordUpdated = false;
      database.db.transaction = jest.fn(
        async (
          callback: (tx: Record<string, jest.Mock>) => Promise<unknown>,
        ) => {
          const tx = {
            update: jest.fn((table: unknown) => ({
              set: jest.fn((values: Record<string, unknown>) => ({
                where: jest.fn(() => {
                  if (table === users) {
                    passwordUpdated = true;
                    user.passwordHash = String(values.passwordHash);
                    return {
                      returning: jest.fn(() =>
                        Promise.resolve([{ id: user.id }]),
                      ),
                    };
                  }

                  if (table === sessionsTable) {
                    for (const session of sessionStore) {
                      if (
                        session.userId === user.id &&
                        session.revokedAt === null
                      ) {
                        session.revokedAt = values.revokedAt as Date;
                      }
                    }
                    return Promise.resolve(undefined);
                  }

                  return Promise.resolve(undefined);
                }),
              })),
            })),
          };
          return callback(tx);
        },
      );

      redis.eval.mockResolvedValueOnce(user.id);

      await expect(
        service.resetPassword({
          resetToken: 'opaque-password-reset-token',
          newPassword,
        }),
      ).resolves.toBeNull();

      expect(passwordUpdated).toBe(true);
      expect(sessionStore[0]?.revokedAt).toBeInstanceOf(Date);
      expect(sessionStore[1]?.revokedAt).toBeInstanceOf(Date);
      expect(await argon2.verify(user.passwordHash, newPassword)).toBe(true);
      expect(await argon2.verify(user.passwordHash, password)).toBe(false);

      redis.eval.mockResolvedValueOnce(false);
      await expect(
        service.resetPassword({
          resetToken: 'opaque-password-reset-token',
          newPassword,
        }),
      ).rejects.toMatchObject({
        message: RESET_PASSWORD_INVALID_MESSAGE,
        status: HttpStatus.UNAUTHORIZED,
      });
    });

    it('rejects invalid reset tokens without creating a session', async () => {
      redis.eval.mockResolvedValueOnce(false);

      await expect(
        service.resetPassword({
          resetToken: 'unknown-token',
          newPassword,
        }),
      ).rejects.toMatchObject({
        message: RESET_PASSWORD_INVALID_MESSAGE,
      });
      expect(sessions).toHaveLength(0);
      expect(database.db.transaction).not.toHaveBeenCalled();
    });
  });
});

function extractSqlParam(condition: unknown): string | undefined {
  if (condition === null || typeof condition !== 'object') {
    return undefined;
  }

  const chunks = (condition as { queryChunks?: unknown[] }).queryChunks;
  if (!Array.isArray(chunks)) {
    return undefined;
  }

  for (const chunk of chunks) {
    if (
      chunk !== null &&
      typeof chunk === 'object' &&
      'encoder' in chunk &&
      'value' in chunk &&
      typeof (chunk as { value: unknown }).value === 'string'
    ) {
      return (chunk as { value: string }).value;
    }
  }

  return undefined;
}
