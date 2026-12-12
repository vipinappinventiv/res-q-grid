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

/** HTTP request after SessionAuthGuard has validated the Bearer session. */
export type AuthenticatedRequest = Request & {
  auth: AuthenticatedSessionContext;
};
