import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { hashPassword } from '../common/password/password';
import {
  SUPER_ADMIN_ALREADY_EXISTS_MESSAGE,
  SUPER_ADMIN_BOOTSTRAP_LOCK_CLASS_ID,
  SUPER_ADMIN_BOOTSTRAP_LOCK_OBJECT_ID,
  SUPER_ADMIN_EMAIL_TAKEN_MESSAGE,
  SUPER_ADMIN_UNIQUE_VIOLATION_MESSAGE,
} from '../constants/admin-bootstrap.constants';
import { DatabaseService } from '../database/database.service';
import { users } from '../database/schema';

export type AdminBootstrapInput = {
  fullName: string;
  email: string;
  phone: string;
  password: string;
};

export type AdminBootstrapCreated = {
  id: string;
  email: string;
  fullName: string;
};

export class AdminBootstrapAlreadyExistsError extends Error {
  constructor() {
    super(SUPER_ADMIN_ALREADY_EXISTS_MESSAGE);
    this.name = 'AdminBootstrapAlreadyExistsError';
  }
}

export class AdminBootstrapEmailTakenError extends Error {
  constructor() {
    super(SUPER_ADMIN_EMAIL_TAKEN_MESSAGE);
    this.name = 'AdminBootstrapEmailTakenError';
  }
}

export class AdminBootstrapUniqueViolationError extends Error {
  constructor() {
    super(SUPER_ADMIN_UNIQUE_VIOLATION_MESSAGE);
    this.name = 'AdminBootstrapUniqueViolationError';
  }
}

@Injectable()
export class AdminBootstrapService {
  constructor(private readonly database: DatabaseService) {}

  async bootstrap(input: AdminBootstrapInput): Promise<AdminBootstrapCreated> {
    const passwordHash = await hashPassword(input.password);

    try {
      return await this.database.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${SUPER_ADMIN_BOOTSTRAP_LOCK_CLASS_ID}, ${SUPER_ADMIN_BOOTSTRAP_LOCK_OBJECT_ID})`,
        );

        const existingSuperAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.platformRole, 'SUPER_ADMIN'))
          .limit(1);

        if (existingSuperAdmins.length > 0) {
          throw new AdminBootstrapAlreadyExistsError();
        }

        const existingEmail = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, input.email))
          .limit(1);

        if (existingEmail.length > 0) {
          throw new AdminBootstrapEmailTakenError();
        }

        const verifiedAt = new Date();
        const [created] = await tx
          .insert(users)
          .values({
            fullName: input.fullName,
            email: input.email,
            phone: input.phone,
            passwordHash,
            platformRole: 'SUPER_ADMIN',
            status: 'ACTIVE',
            otpVerifiedAt: verifiedAt,
            updatedAt: verifiedAt,
          })
          .returning({
            id: users.id,
            email: users.email,
            fullName: users.fullName,
          });

        if (created === undefined) {
          throw new Error('Super Admin insert returned no row');
        }

        return created;
      });
    } catch (error: unknown) {
      if (
        error instanceof AdminBootstrapAlreadyExistsError ||
        error instanceof AdminBootstrapEmailTakenError
      ) {
        throw error;
      }

      if (isUniqueViolation(error)) {
        throw new AdminBootstrapUniqueViolationError();
      }

      throw error;
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}
