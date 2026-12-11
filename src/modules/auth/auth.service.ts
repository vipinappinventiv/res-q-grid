import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { eq, or } from 'drizzle-orm';
import {
  normalizeEmail,
  normalizeFullName,
  normalizePhone,
} from '../../common/identity/normalize';
import { hashPassword } from '../../common/password/password';
import { DatabaseService } from '../../database/database.service';
import { users } from '../../database/schema';
import {
  EMAIL_SEND_FAILED_MESSAGE,
  OTP_RESEND_COOLDOWN_MESSAGE,
  REGISTER_ACCOUNT_EXISTS_MESSAGE,
  REGISTER_CONFLICT_MESSAGE,
  REGISTER_EMAIL_DELIVERY_MESSAGE,
  REGISTER_EMAIL_EXISTS_MESSAGE,
  REGISTER_IDENTITY_CONFLICT_MESSAGE,
  REGISTER_PHONE_EXISTS_MESSAGE,
} from '../../constants/messages.constants';
import { OTP_PURPOSE_REGISTRATION } from '../../constants/otp.constants';
import { EmailService } from '../notifications/email/email.service';
import { OtpService } from '../otp/otp.service';
import type { RegisterDto } from './dto/register.dto';
import type { ResendOtpDto } from './dto/resend-otp.dto';

export interface RegisterResult {
  registrationStatus: 'pending_otp';
  email: string;
}

export interface ResendOtpResult {
  email: string;
}

type UserRow = typeof users.$inferSelect;

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly otp: OtpService,
    private readonly email: EmailService,
  ) {}

  async register(dto: RegisterDto): Promise<RegisterResult> {
    const fullName = normalizeFullName(dto.fullName);
    const email = normalizeEmail(dto.email);
    const phone = normalizePhone(dto.phone);
    const passwordHash = await hashPassword(dto.password);

    const user = await this.resolveRegistrationUser({
      fullName,
      email,
      phone,
      passwordHash,
    });

    await this.issueAndDeliverOtp(user.id, email);

    return {
      registrationStatus: 'pending_otp',
      email,
    };
  }

  async resendOtp(dto: ResendOtpDto): Promise<ResendOtpResult> {
    const email = normalizeEmail(dto.email);
    const user = await this.findByEmail(email);

    // Unknown or already verified — same generic response (no account leak).
    if (user === undefined || user.otpVerifiedAt !== null) {
      return { email };
    }

    await this.issueAndDeliverOtp(user.id, email);

    return { email };
  }

  private async resolveRegistrationUser(input: {
    fullName: string;
    email: string;
    phone: string;
    passwordHash: string;
  }): Promise<Pick<UserRow, 'id' | 'email'>> {
    const existing = await this.findByEmailOrPhone(input.email, input.phone);
    const byEmail = existing.find((row) => row.email === input.email);
    const byPhone = existing.find((row) => row.phone === input.phone);
    const match = classifyRegistrationMatch(byEmail, byPhone);

    if (match.kind === 'none') {
      return this.createPendingUser(input);
    }

    return this.resumePendingUser(match.userId, input);
  }

  private async findByEmailOrPhone(
    email: string,
    phone: string,
  ): Promise<UserRow[]> {
    return this.database.db
      .select()
      .from(users)
      .where(or(eq(users.email, email), eq(users.phone, phone)));
  }

  private async findByEmail(email: string): Promise<UserRow | undefined> {
    const found = await this.database.db
      .select()
      .from(users)
      .where(eq(users.email, email));

    return found.find((row) => row.email === email);
  }

  private async createPendingUser(input: {
    fullName: string;
    email: string;
    phone: string;
    passwordHash: string;
  }): Promise<Pick<UserRow, 'id' | 'email'>> {
    try {
      /**
       * const [created]
        Drizzle ka .returning() array return karta hai.
        Hum us array ka first element nikaal rahe hain.
       */
      const [created] = await this.database.db
        .insert(users)
        .values({
          fullName: input.fullName,
          email: input.email,
          phone: input.phone,
          passwordHash: input.passwordHash,
          otpVerifiedAt: null,
        })
        .returning({ id: users.id, email: users.email });

      if (created === undefined) {
        throw new ConflictException(REGISTER_CONFLICT_MESSAGE);
      }

      return created;
    } catch (error: unknown) {
      // Handle PostgreSQL unique constraint violations (23505).
      // This can happen when two registration requests try to create
      // a user with the same email or phone at nearly the same time.
      // Re-check the database to determine whether we can resume
      // the existing pending registration or must return a conflict.
      if (!isUniqueViolation(error)) {
        throw error;
      }

      return this.resolveAfterUniqueConflict(input);
    }
  }

  private async resolveAfterUniqueConflict(input: {
    fullName: string;
    email: string;
    phone: string;
    passwordHash: string;
  }): Promise<Pick<UserRow, 'id' | 'email'>> {
    const existing = await this.findByEmailOrPhone(input.email, input.phone);
    const byEmail = existing.find((row) => row.email === input.email);
    const byPhone = existing.find((row) => row.phone === input.phone);
    const match = classifyRegistrationMatch(byEmail, byPhone);

    if (match.kind === 'none') {
      throw new ConflictException(REGISTER_CONFLICT_MESSAGE);
    }

    return this.resumePendingUser(match.userId, input);
  }

  private async resumePendingUser(
    userId: string,
    input: {
      fullName: string;
      email: string;
      passwordHash: string;
    },
  ): Promise<Pick<UserRow, 'id' | 'email'>> {
    await this.database.db
      .update(users)
      .set({
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    return { id: userId, email: input.email };
  }

  private async issueAndDeliverOtp(
    userId: string,
    email: string,
  ): Promise<void> {
    const acquired = await this.otp.acquireResendCooldown(
      userId,
      OTP_PURPOSE_REGISTRATION,
    );

    if (!acquired) {
      throw new HttpException(
        OTP_RESEND_COOLDOWN_MESSAGE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const otp = await this.otp.issue(userId, OTP_PURPOSE_REGISTRATION);

    try {
      await this.email.sendRegistrationOtp(email, otp);
    } catch (error: unknown) {
      await this.otp.clear(userId, OTP_PURPOSE_REGISTRATION);
      await this.otp.clearResendCooldown(userId, OTP_PURPOSE_REGISTRATION);

      if (
        error instanceof Error &&
        error.message === EMAIL_SEND_FAILED_MESSAGE
      ) {
        throw new ServiceUnavailableException(REGISTER_EMAIL_DELIVERY_MESSAGE);
      }

      throw error;
    }
  }
}

type RegistrationMatch = { kind: 'none' } | { kind: 'resume'; userId: string };

/**
 * Maps email/phone lookup results to resume-pending or a specific 409 conflict.
 */
function classifyRegistrationMatch(
  byEmail: UserRow | undefined,
  byPhone: UserRow | undefined,
): RegistrationMatch {
  if (byEmail === undefined && byPhone === undefined) {
    return { kind: 'none' };
  }

  if (
    byEmail !== undefined &&
    byPhone !== undefined &&
    byEmail.id === byPhone.id
  ) {
    if (byEmail.otpVerifiedAt !== null) {
      throw new ConflictException(REGISTER_ACCOUNT_EXISTS_MESSAGE);
    }

    return { kind: 'resume', userId: byEmail.id };
  }

  if (byEmail !== undefined && byPhone === undefined) {
    throw new ConflictException(REGISTER_EMAIL_EXISTS_MESSAGE);
  }

  if (byPhone !== undefined && byEmail === undefined) {
    throw new ConflictException(REGISTER_PHONE_EXISTS_MESSAGE);
  }

  throw new ConflictException(REGISTER_IDENTITY_CONFLICT_MESSAGE);
}

/**
 * Checks whether the error is a PostgreSQL unique constraint violation.
 * PostgreSQL error code 23505 represents unique_violation.
 */

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}
