import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import {
  normalizeEmail,
  normalizeFullName,
  normalizePhone,
} from '../../common/identity/normalize';
import { hashPassword, verifyPassword } from '../../common/password/password';
import { generatePasswordResetToken } from '../../common/password-reset/password-reset-token';
import {
  generateSessionToken,
  hashSessionToken,
} from '../../common/session/session-token';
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
  type OtpPurposeApi,
} from '../../constants/otp.constants';
import { PASSWORD_RESET_TOKEN_CONSUME_SCRIPT } from '../../constants/password-reset.constants';
import { DatabaseService } from '../../database/database.service';
import {
  memberships,
  organizationLocations,
  organizations,
  sessions,
  users,
} from '../../database/schema';
import { hashPasswordResetToken } from '../../redis/redis.hash';
import { passwordResetTokenRedisKey } from '../../redis/redis.keys';
import { RedisService } from '../../redis/redis.service';
import { PASSWORD_RESET_TOKEN_TTL_SECONDS } from '../../redis/redis.ttl';
import { EmailService } from '../notifications/email/email.service';
import { OtpService } from '../otp/otp.service';
import type { CheckAvailabilityDto } from './dto/check-availability.dto';
import type { ForgotPasswordDto } from './dto/forgot-password.dto';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { ResendOtpDto } from './dto/resend-otp.dto';
import type { ResetPasswordDto } from './dto/reset-password.dto';
import type { VerifyOtpDto } from './dto/verify-otp.dto';
import type { VerifyPasswordResetOtpDto } from './dto/verify-password-reset-otp.dto';
import type { AuthenticatedSessionContext } from './session-auth.types';

type UserRow = typeof users.$inferSelect;

export interface RegisterResult {
  registrationStatus: 'pending_otp';
  email: string;
}

export type AvailabilityIdentifier = 'email' | 'phone';

export type CheckAvailabilityResult =
  | {
      identifier: AvailabilityIdentifier;
      available: true;
    }
  | {
      identifier: AvailabilityIdentifier;
      available: false;
      reason: typeof AVAILABILITY_CHECK_ALREADY_REGISTERED;
    };

export interface ResendOtpResult {
  email: string;
}

export type ForgotPasswordResult = ResendOtpResult;

export interface VerifyPasswordResetOtpResult {
  resetToken: string;
  expiresAt: Date;
}

export interface VerifyOtpUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: UserRow['platformRole'];
  status: UserRow['status'];
  otpVerifiedAt: Date;
}

export type AuthOrganizationType = (typeof organizations.$inferSelect)['type'];
export type AuthOrganizationCapability =
  (typeof organizations.$inferSelect)['capability'];
export type AuthOrganizationStatus =
  (typeof organizations.$inferSelect)['status'];
export type AuthMembershipRole = (typeof memberships.$inferSelect)['role'];
export type AuthMembershipStatus = (typeof memberships.$inferSelect)['status'];

export interface AuthOrganization {
  id: string;
  name: string;
  type: AuthOrganizationType;
  capability: AuthOrganizationCapability;
  status: AuthOrganizationStatus;
  membershipRole: AuthMembershipRole;
  hasLocation: boolean;
}

export type OnboardingStatus = 'INCOMPLETE' | 'COMPLETE';
export type OnboardingNextStep =
  'SELECT_PARTICIPATION_TYPE' | 'ADD_LOCATION' | 'HOME';

export interface AuthOnboarding {
  status: OnboardingStatus;
  nextStep: OnboardingNextStep;
}

export interface AuthSessionResult {
  sessionToken: string;
  expiresAt: Date;
  user: VerifyOtpUser;
  organizations: AuthOrganization[];
  onboarding: AuthOnboarding;
}

export type VerifyOtpResult = AuthSessionResult;
export type LoginUser = VerifyOtpUser;
export type LoginResult = AuthSessionResult;

export interface ProfileUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  profilePicUrl: string | null;
  platformRole: UserRow['platformRole'];
  status: UserRow['status'];
  otpVerifiedAt: Date | null;
}

export interface ProfileMembership {
  id: string;
  role: AuthMembershipRole;
  status: AuthMembershipStatus;
}

export interface ProfileOrganizationOnboarding {
  status: OnboardingStatus;
  nextStep: OnboardingNextStep | null;
}

export interface ProfileOrganization {
  id: string;
  name: string;
  type: AuthOrganizationType;
  capability: AuthOrganizationCapability;
  status: AuthOrganizationStatus;
  membership: ProfileMembership;
  location: {
    isConfigured: boolean;
  };
  onboarding: ProfileOrganizationOnboarding;
}

export interface ProfileResult {
  user: ProfileUser;
  organizations: ProfileOrganization[];
}

type MembershipOrganizationRow = {
  id: string;
  name: string;
  type: AuthOrganizationType;
  capability: AuthOrganizationCapability;
  status: AuthOrganizationStatus;
  membershipId: string;
  membershipRole: AuthMembershipRole;
  membershipStatus: AuthMembershipStatus;
  hasLocation: boolean;
};

@Injectable()
export class AuthService {
  private readonly sessionTtlSeconds: number;

  constructor(
    private readonly database: DatabaseService,
    private readonly otp: OtpService,
    private readonly email: EmailService,
    private readonly redis: RedisService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.sessionTtlSeconds = config.get('SESSION_TTL_SECONDS', { infer: true });
  }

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

    await this.issueAndDeliverOtp(user.id, email, OTP_PURPOSE_REGISTRATION);

    return {
      registrationStatus: 'pending_otp',
      email,
    };
  }

  /**
   * Reports whether an email or phone is free for registration.
   * Any existing row (pending OTP or verified) is unavailable — registration
   * resumes pending accounts rather than creating a second one.
   */
  async checkAvailability(
    dto: CheckAvailabilityDto,
  ): Promise<CheckAvailabilityResult> {
    if (dto.email !== undefined) {
      const email = normalizeEmail(dto.email);
      const existing = await this.findByEmail(email);

      if (existing === undefined) {
        return { identifier: 'email', available: true };
      }

      return {
        identifier: 'email',
        available: false,
        reason: AVAILABILITY_CHECK_ALREADY_REGISTERED,
      };
    }

    if (dto.phone !== undefined) {
      const phone = normalizePhone(dto.phone);
      const existing = await this.findByPhone(phone);

      if (existing === undefined) {
        return { identifier: 'phone', available: true };
      }

      return {
        identifier: 'phone',
        available: false,
        reason: AVAILABILITY_CHECK_ALREADY_REGISTERED,
      };
    }

    throw new BadRequestException('Provide exactly one of email or phone');
  }

  async resendOtp(dto: ResendOtpDto): Promise<ResendOtpResult> {
    const email = normalizeEmail(dto.email);
    const purpose = resolveOtpPurpose(dto.purpose);
    const user = await this.findByEmail(email);

    if (purpose === OTP_PURPOSE_REGISTRATION) {
      // Unknown or already verified — same generic response (no account leak).
      if (user === undefined || user.otpVerifiedAt !== null) {
        return { email };
      }

      await this.issueAndDeliverOtp(user.id, email, purpose);
      return { email };
    }

    if (!isPasswordResetEligible(user)) {
      throw new UnauthorizedException(USER_NOT_FOUND_MESSAGE);
    }

    await this.issueAndDeliverOtp(user.id, email, purpose);
    return { email };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<ForgotPasswordResult> {
    const email = normalizeEmail(dto.email);
    const user = await this.findByEmail(email);

    if (!isPasswordResetEligible(user)) {
      throw new UnauthorizedException(USER_NOT_FOUND_MESSAGE);
    }

    await this.issueAndDeliverOtp(user.id, email, OTP_PURPOSE_PASSWORD_RESET);

    return { email };
  }

  async verifyPasswordResetOtp(
    dto: VerifyPasswordResetOtpDto,
  ): Promise<VerifyPasswordResetOtpResult> {
    const email = normalizeEmail(dto.email);
    const otp = dto.otp.trim();
    const user = await this.findByEmail(email);

    if (!isPasswordResetEligible(user)) {
      throw new UnauthorizedException(USER_NOT_FOUND_MESSAGE);
    }

    const accepted = await this.otp.verifyAndConsume(
      user.id,
      OTP_PURPOSE_PASSWORD_RESET,
      otp,
    );

    if (!accepted) {
      throw new UnauthorizedException(
        VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE,
      );
    }

    const resetToken = generatePasswordResetToken();
    const tokenHash = hashPasswordResetToken(resetToken);
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + PASSWORD_RESET_TOKEN_TTL_SECONDS * 1000,
    );

    await this.redis.set(
      passwordResetTokenRedisKey(tokenHash),
      user.id,
      PASSWORD_RESET_TOKEN_TTL_SECONDS,
    );

    return { resetToken, expiresAt };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<null> {
    const tokenHash = hashPasswordResetToken(dto.resetToken.trim());
    const consumed = await this.redis.eval(
      PASSWORD_RESET_TOKEN_CONSUME_SCRIPT,
      [passwordResetTokenRedisKey(tokenHash)],
    );

    if (typeof consumed !== 'string' || consumed.trim() === '') {
      throw new UnauthorizedException(RESET_PASSWORD_INVALID_MESSAGE);
    }

    const userId = consumed;
    const passwordHash = await hashPassword(dto.newPassword);
    const revokedAt = new Date();

    await this.database.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(users)
        .set({
          passwordHash,
          updatedAt: revokedAt,
        })
        .where(eq(users.id, userId))
        .returning({ id: users.id });

      if (updated === undefined) {
        throw new UnauthorizedException(RESET_PASSWORD_INVALID_MESSAGE);
      }

      await tx
        .update(sessions)
        .set({ revokedAt })
        .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
    });

    return null;
  }

  async verifyOtp(dto: VerifyOtpDto): Promise<VerifyOtpResult> {
    const email = normalizeEmail(dto.email);
    const otp = dto.otp.trim();
    const user = await this.findByEmail(email);

    if (user === undefined || user.otpVerifiedAt !== null) {
      throw new UnauthorizedException(VERIFY_OTP_INVALID_MESSAGE);
    }

    const accepted = await this.otp.verifyAndConsume(
      user.id,
      OTP_PURPOSE_REGISTRATION,
      otp,
    );

    if (!accepted) {
      throw new UnauthorizedException(VERIFY_OTP_INVALID_MESSAGE);
    }

    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken);
    const verifiedAt = new Date();
    const expiresAt = new Date(
      verifiedAt.getTime() + this.sessionTtlSeconds * 1000,
    );

    const verifiedUser = await this.database.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(users)
        .set({
          otpVerifiedAt: verifiedAt,
          updatedAt: verifiedAt,
        })
        .where(and(eq(users.id, user.id), isNull(users.otpVerifiedAt)))
        .returning({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          phone: users.phone,
          platformRole: users.platformRole,
          status: users.status,
          otpVerifiedAt: users.otpVerifiedAt,
        });

      if (updated === undefined || updated.otpVerifiedAt === null) {
        throw new UnauthorizedException(VERIFY_OTP_INVALID_MESSAGE);
      }

      await tx.insert(sessions).values({
        userId: updated.id,
        tokenHash,
        expiresAt,
      });

      return {
        id: updated.id,
        fullName: updated.fullName,
        email: updated.email,
        phone: updated.phone,
        platformRole: updated.platformRole,
        status: updated.status,
        otpVerifiedAt: updated.otpVerifiedAt,
      };
    });

    const context = await this.buildAuthOrganizationsContext(verifiedUser.id);

    return {
      sessionToken,
      expiresAt,
      user: verifiedUser,
      organizations: context.organizations,
      onboarding: context.onboarding,
    };
  }

  async login(dto: LoginDto): Promise<LoginResult> {
    const lookup = resolveLoginIdentifier(dto.identifier);
    const user =
      lookup.kind === 'email'
        ? await this.findByEmail(lookup.value)
        : await this.findByPhone(lookup.value);

    if (
      user === undefined ||
      user.otpVerifiedAt === null ||
      user.status === 'SUSPENDED'
    ) {
      throw new UnauthorizedException(LOGIN_INVALID_MESSAGE);
    }

    const passwordAccepted = await verifyPassword(
      user.passwordHash,
      dto.password,
    );

    if (!passwordAccepted) {
      throw new UnauthorizedException(LOGIN_INVALID_MESSAGE);
    }

    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.sessionTtlSeconds * 1000);

    await this.database.db.insert(sessions).values({
      userId: user.id,
      tokenHash,
      expiresAt,
    });

    const context = await this.buildAuthOrganizationsContext(user.id);

    return {
      sessionToken,
      expiresAt,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        platformRole: user.platformRole,
        status: user.status,
        otpVerifiedAt: user.otpVerifiedAt,
      },
      organizations: context.organizations,
      onboarding: context.onboarding,
    };
  }

  /**
   * Revokes only the caller's current session. Idempotent if already revoked.
   */
  async logout(auth: AuthenticatedSessionContext): Promise<null> {
    await this.database.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.id, auth.sessionId));

    return null;
  }

  async getProfile(auth: AuthenticatedSessionContext): Promise<ProfileResult> {
    const user = await this.findById(auth.userId);

    if (user === undefined) {
      throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
    }

    const membershipOrganizations = await this.loadMembershipOrganizationRows(
      user.id,
    );

    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        profilePicUrl: user.profilePicUrl,
        platformRole: user.platformRole,
        status: user.status,
        otpVerifiedAt: user.otpVerifiedAt,
      },
      organizations: membershipOrganizations.map((row) =>
        toProfileOrganization(row),
      ),
    };
  }

  /**
   * Loads memberships + location flags and derives client onboarding routing.
   * Shared by login and verify-otp so both return the same authenticated payload.
   */
  private async buildAuthOrganizationsContext(userId: string): Promise<{
    organizations: AuthOrganization[];
    onboarding: AuthOnboarding;
  }> {
    const membershipOrganizations =
      await this.loadMembershipOrganizationRows(userId);

    const authOrganizations: AuthOrganization[] = membershipOrganizations.map(
      (row) => ({
        id: row.id,
        name: row.name,
        type: row.type,
        capability: row.capability,
        status: row.status,
        membershipRole: row.membershipRole,
        hasLocation: row.hasLocation,
      }),
    );

    return {
      organizations: authOrganizations,
      onboarding: deriveOnboarding(authOrganizations),
    };
  }

  private async loadMembershipOrganizationRows(
    userId: string,
  ): Promise<MembershipOrganizationRow[]> {
    const membershipRows = await this.database.db
      .select({
        id: organizations.id,
        name: organizations.name,
        type: organizations.type,
        capability: organizations.capability,
        status: organizations.status,
        membershipId: memberships.id,
        membershipRole: memberships.role,
        membershipStatus: memberships.status,
      })
      .from(memberships)
      .innerJoin(
        organizations,
        eq(memberships.organizationId, organizations.id),
      )
      .where(
        and(eq(memberships.userId, userId), eq(memberships.status, 'ACTIVE')),
      );

    if (membershipRows.length === 0) {
      return [];
    }

    const organizationIds = membershipRows.map((row) => row.id);
    const locationRows = await this.database.db
      .select({
        organizationId: organizationLocations.organizationId,
      })
      .from(organizationLocations)
      .where(
        and(
          inArray(organizationLocations.organizationId, organizationIds),
          eq(organizationLocations.status, 'ACTIVE'),
        ),
      );

    const organizationsWithLocation = new Set(
      locationRows.map((row) => row.organizationId),
    );

    return membershipRows.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      capability: row.capability,
      status: row.status,
      membershipId: row.membershipId,
      membershipRole: row.membershipRole,
      membershipStatus: row.membershipStatus,
      hasLocation: organizationsWithLocation.has(row.id),
    }));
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

  private async findById(userId: string): Promise<UserRow | undefined> {
    const found = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, userId));

    return found.find((row) => row.id === userId);
  }

  private async findByPhone(phone: string): Promise<UserRow | undefined> {
    const found = await this.database.db
      .select()
      .from(users)
      .where(eq(users.phone, phone));

    return found.find((row) => row.phone === phone);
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
    purpose: string,
  ): Promise<void> {
    const acquired = await this.otp.acquireResendCooldown(userId, purpose);

    if (!acquired) {
      throw new HttpException(
        OTP_RESEND_COOLDOWN_MESSAGE,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const otp = await this.otp.issue(userId, purpose);

    try {
      if (purpose === OTP_PURPOSE_PASSWORD_RESET) {
        await this.email.sendPasswordResetOtp(email, otp);
      } else {
        await this.email.sendRegistrationOtp(email, otp);
      }
    } catch (error: unknown) {
      await this.otp.clear(userId, purpose);
      await this.otp.clearResendCooldown(userId, purpose);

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

function resolveOtpPurpose(purpose: OtpPurposeApi): string {
  return purpose === 'PASSWORD_RESET'
    ? OTP_PURPOSE_PASSWORD_RESET
    : OTP_PURPOSE_REGISTRATION;
}

function isPasswordResetEligible(user: UserRow | undefined): user is UserRow {
  return (
    user !== undefined &&
    user.otpVerifiedAt !== null &&
    user.status === 'ACTIVE'
  );
}

type LoginIdentifier =
  { kind: 'email'; value: string } | { kind: 'phone'; value: string };

function resolveLoginIdentifier(identifier: string): LoginIdentifier {
  const trimmed = identifier.trim();

  if (trimmed.includes('@')) {
    return { kind: 'email', value: normalizeEmail(trimmed) };
  }

  return { kind: 'phone', value: normalizePhone(trimmed) };
}

/**
 * Household location is optional. Every other organization type requires at
 * least one ACTIVE organization_locations row before onboarding is complete.
 *
 * Multiple organizations: if any non-household org still needs a location,
 * nextStep is ADD_LOCATION. Otherwise HOME. There is no active-org selection yet.
 */
function deriveOnboarding(organizations: AuthOrganization[]): AuthOnboarding {
  if (organizations.length === 0) {
    return {
      status: 'INCOMPLETE',
      nextStep: 'SELECT_PARTICIPATION_TYPE',
    };
  }

  const needsLocation = organizations.some(
    (organization) =>
      organization.type !== 'HOUSEHOLD' && !organization.hasLocation,
  );

  if (needsLocation) {
    return {
      status: 'INCOMPLETE',
      nextStep: 'ADD_LOCATION',
    };
  }

  return {
    status: 'COMPLETE',
    nextStep: 'HOME',
  };
}

/**
 * Per-organization onboarding for profile.
 * Organization.status (e.g. PENDING_VERIFICATION) stays separate from this.
 */
function deriveOrganizationOnboarding(organization: {
  type: AuthOrganizationType;
  hasLocation: boolean;
}): ProfileOrganizationOnboarding {
  if (organization.type !== 'HOUSEHOLD' && !organization.hasLocation) {
    return {
      status: 'INCOMPLETE',
      nextStep: 'ADD_LOCATION',
    };
  }

  return {
    status: 'COMPLETE',
    nextStep: null,
  };
}

function toProfileOrganization(
  row: MembershipOrganizationRow,
): ProfileOrganization {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    capability: row.capability,
    status: row.status,
    membership: {
      id: row.membershipId,
      role: row.membershipRole,
      status: row.membershipStatus,
    },
    location: {
      isConfigured: row.hasLocation,
    },
    onboarding: deriveOrganizationOnboarding(row),
  };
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
