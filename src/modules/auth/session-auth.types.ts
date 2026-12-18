import type { Request } from 'express';
import type { sessions, users } from '../../database/schema';

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: (typeof users.$inferSelect)['platformRole'];
  status: (typeof users.$inferSelect)['status'];
  otpVerifiedAt: Date | null;
}

export interface AuthenticatedSessionContext {
  userId: string;
  sessionId: (typeof sessions.$inferSelect)['id'];
  user: AuthenticatedUser;
}

/**
 * Incoming HTTP request that may carry session auth after SessionAuthGuard runs.
 * Prefer {@link AuthenticatedRequest} once the guard has attached `auth`.
 */
export type RequestWithOptionalAuth = Request & {
  auth?: AuthenticatedSessionContext;
};

/** HTTP request after SessionAuthGuard has validated the Bearer session. */
export type AuthenticatedRequest = Request & {
  auth: AuthenticatedSessionContext;
};
