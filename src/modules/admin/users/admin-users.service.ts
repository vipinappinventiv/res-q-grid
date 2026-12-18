import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, ilike, lt, or, type SQL } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import {
  ADMIN_USERS_DEFAULT_PAGE_SIZE,
  ADMIN_USERS_MAX_PAGE_SIZE,
} from '../../../constants/admin-users.constants';
import { USER_NOT_FOUND_MESSAGE } from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { users } from '../../../database/schema';
import type { AdminUserStatusFilter } from '../dto/list-admin-users-query.dto';
import {
  decodeAdminUsersCursor,
  encodeAdminUsersCursor,
  type AdminUsersCursorScope,
} from './admin-users-cursor';

export interface AdminUserListItem {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: 'USER' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  otpVerifiedAt: Date | null;
  profilePicUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Safe column projection shared by list and get-by-id (no auth secrets). */
const adminUserSelect = {
  id: users.id,
  fullName: users.fullName,
  email: users.email,
  phone: users.phone,
  platformRole: users.platformRole,
  status: users.status,
  otpVerifiedAt: users.otpVerifiedAt,
  profilePicUrl: users.profilePicUrl,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
} as const;

export interface AdminUsersListResult {
  items: AdminUserListItem[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

@Injectable()
export class AdminUsersService {
  private readonly cursorHmacSecret: string;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.cursorHmacSecret = config.get('SEARCH_CURSOR_HMAC_SECRET', {
      infer: true,
    });
  }

  async listUsers(query: {
    q?: string;
    status?: AdminUserStatusFilter;
    limit?: number;
    cursor?: string;
  }): Promise<AdminUsersListResult> {
    const limit = resolvePageSize(query.limit);
    const searchQuery = normalizeSearchQuery(query.q);
    const scope: AdminUsersCursorScope = {
      q: searchQuery,
      status: query.status ?? null,
    };
    const cursor = query.cursor
      ? decodeAdminUsersCursor({
          cursor: query.cursor,
          scope,
          hmacSecret: this.cursorHmacSecret,
        })
      : null;

    const filters: SQL[] = [];
    if (query.status !== undefined) {
      filters.push(eq(users.status, query.status));
    }
    if (searchQuery !== null) {
      const pattern = `%${escapeIlikePattern(searchQuery)}%`;
      filters.push(
        or(
          ilike(users.fullName, pattern),
          ilike(users.email, pattern),
          ilike(users.phone, pattern),
        )!,
      );
    }
    if (cursor !== null) {
      filters.push(
        or(
          lt(users.createdAt, cursor.createdAt),
          and(eq(users.createdAt, cursor.createdAt), lt(users.id, cursor.id)),
        )!,
      );
    }

    const rows = await this.database.db
      .select(adminUserSelect)
      .from(users)
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(desc(users.createdAt), desc(users.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      items: pageRows.map(toAdminUserListItem),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? encodeAdminUsersCursor({
                scope,
                createdAt: last.createdAt,
                id: last.id,
                hmacSecret: this.cursorHmacSecret,
              })
            : null,
      },
    };
  }

  async getUserById(userId: string): Promise<AdminUserListItem> {
    const rows = await this.database.db
      .select(adminUserSelect)
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const row = rows[0];
    if (row === undefined) {
      throw new NotFoundException(USER_NOT_FOUND_MESSAGE);
    }

    return toAdminUserListItem(row);
  }
}

function toAdminUserListItem(row: {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: AdminUserListItem['platformRole'];
  status: AdminUserListItem['status'];
  otpVerifiedAt: Date | null;
  profilePicUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}): AdminUserListItem {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    platformRole: row.platformRole,
    status: row.status,
    otpVerifiedAt: row.otpVerifiedAt,
    profilePicUrl: row.profilePicUrl,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function resolvePageSize(limit: number | undefined): number {
  if (limit === undefined || !Number.isInteger(limit) || limit < 1) {
    return ADMIN_USERS_DEFAULT_PAGE_SIZE;
  }
  return Math.min(limit, ADMIN_USERS_MAX_PAGE_SIZE);
}

function normalizeSearchQuery(q: string | undefined): string | null {
  if (q === undefined) {
    return null;
  }
  const trimmed = q.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function escapeIlikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}
