import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  ADMIN_USER_ORGANIZATIONS_FETCHED_MESSAGE,
  ADMIN_USER_ORGANIZATIONS_SUMMARY,
  ADMIN_USER_REACTIVATE_SUMMARY,
  ADMIN_USER_REACTIVATED_MESSAGE,
  ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
  ADMIN_USER_SUSPEND_SUMMARY,
  ADMIN_USER_SUSPENDED_MESSAGE,
  ADMIN_USERS_DETAIL_FETCHED_MESSAGE,
  ADMIN_USERS_DETAIL_SUMMARY,
  ADMIN_USERS_FETCHED_MESSAGE,
  ADMIN_USERS_LIST_SUMMARY,
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
  USER_NOT_FOUND_MESSAGE,
} from '../../constants/messages.constants';
import { CurrentAuth, SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { ListAdminUserOrganizationsQueryDto } from './dto/list-admin-user-organizations-query.dto';
import { ListAdminUsersQueryDto } from './dto/list-admin-users-query.dto';
import {
  AdminUsersService,
  type AdminUserListItem,
  type AdminUserOrganizationsListResult,
  type AdminUsersListResult,
} from './users/admin-users.service';

const ADMIN_USER_EXAMPLE = {
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Ada Lovelace',
  email: 'ada@example.com',
  phone: '+14155552671',
  platformRole: 'USER',
  status: 'ACTIVE',
  otpVerifiedAt: '2026-01-01T00:00:00.000Z',
  profilePicUrl: null,
  createdAt: '2026-12-17T10:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
} as const;

const ADMIN_USER_ORGANIZATION_EXAMPLE = {
  organizationId: '22222222-2222-4222-8222-222222222222',
  organizationName: 'ABC Restaurant',
  organizationType: 'RESTAURANT',
  capability: 'DONATE',
  organizationStatus: 'ACTIVE',
  membershipId: '33333333-3333-4333-8333-333333333333',
  role: 'OWNER',
  membershipStatus: 'ACTIVE',
  startedAt: '2026-12-01T10:00:00.000Z',
  endedAt: null,
} as const;

@ApiTags('Admin')
@ApiBearerAuth('bearer')
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly adminUsers: AdminUsersService) {}

  @Get()
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({ summary: ADMIN_USERS_LIST_SUMMARY })
  @ApiOkResponse({
    description: 'Paginated platform users visible to Super Admin.',
    schema: {
      example: {
        success: true,
        message: ADMIN_USERS_FETCHED_MESSAGE,
        data: {
          items: [ADMIN_USER_EXAMPLE],
          pagination: {
            limit: 20,
            hasMore: false,
            nextCursor: null,
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Missing, invalid, expired, or revoked session.',
    schema: {
      example: {
        success: false,
        message: SESSION_UNAUTHORIZED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiForbiddenResponse({
    description: 'Authenticated caller is not a Super Admin.',
    schema: {
      example: {
        success: false,
        message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_USERS_FETCHED_MESSAGE)
  listUsers(
    @Query() query: ListAdminUsersQueryDto,
  ): Promise<AdminUsersListResult> {
    return this.adminUsers.listUsers(query);
  }

  @Get(':userId/organizations')
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({ summary: ADMIN_USER_ORGANIZATIONS_SUMMARY })
  @ApiOkResponse({
    description:
      'Paginated organization memberships for a platform user, including historical (INACTIVE) rows.',
    schema: {
      example: {
        success: true,
        message: ADMIN_USER_ORGANIZATIONS_FETCHED_MESSAGE,
        data: {
          items: [ADMIN_USER_ORGANIZATION_EXAMPLE],
          pagination: {
            limit: 20,
            hasMore: false,
            nextCursor: null,
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Missing, invalid, expired, or revoked session.',
    schema: {
      example: {
        success: false,
        message: SESSION_UNAUTHORIZED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiForbiddenResponse({
    description: 'Authenticated caller is not a Super Admin.',
    schema: {
      example: {
        success: false,
        message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid userId UUID or cursor.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No user exists for the given userId.',
    schema: {
      example: {
        success: false,
        message: USER_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_USER_ORGANIZATIONS_FETCHED_MESSAGE)
  getUserOrganizations(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: ListAdminUserOrganizationsQueryDto,
  ): Promise<AdminUserOrganizationsListResult> {
    return this.adminUsers.getUserOrganizations(userId, query);
  }

  @Patch(':userId/suspend')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({ summary: ADMIN_USER_SUSPEND_SUMMARY })
  @ApiOkResponse({
    description:
      'User suspended (or already suspended). Active sessions revoked. Memberships unchanged.',
    schema: {
      example: {
        success: true,
        message: ADMIN_USER_SUSPENDED_MESSAGE,
        data: {
          ...ADMIN_USER_EXAMPLE,
          status: 'SUSPENDED',
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Missing, invalid, expired, or revoked session.',
    schema: {
      example: {
        success: false,
        message: SESSION_UNAUTHORIZED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiForbiddenResponse({
    description:
      'Caller is not a Super Admin, or attempted to suspend their own account.',
    schema: {
      example: {
        success: false,
        message: ADMIN_USER_SELF_SUSPEND_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid userId UUID.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No user exists for the given userId.',
    schema: {
      example: {
        success: false,
        message: USER_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_USER_SUSPENDED_MESSAGE)
  suspendUser(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<AdminUserListItem> {
    return this.adminUsers.suspendUser(auth.userId, userId);
  }

  @Patch(':userId/reactivate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({ summary: ADMIN_USER_REACTIVATE_SUMMARY })
  @ApiOkResponse({
    description:
      'User reactivated (or already active). Revoked sessions and memberships unchanged.',
    schema: {
      example: {
        success: true,
        message: ADMIN_USER_REACTIVATED_MESSAGE,
        data: ADMIN_USER_EXAMPLE,
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Missing, invalid, expired, or revoked session.',
    schema: {
      example: {
        success: false,
        message: SESSION_UNAUTHORIZED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiForbiddenResponse({
    description: 'Authenticated caller is not a Super Admin.',
    schema: {
      example: {
        success: false,
        message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid userId UUID.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No user exists for the given userId.',
    schema: {
      example: {
        success: false,
        message: USER_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_USER_REACTIVATED_MESSAGE)
  reactivateUser(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<AdminUserListItem> {
    return this.adminUsers.reactivateUser(auth.userId, userId);
  }

  @Get(':userId')
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({ summary: ADMIN_USERS_DETAIL_SUMMARY })
  @ApiOkResponse({
    description: 'Platform user details visible to Super Admin.',
    schema: {
      example: {
        success: true,
        message: ADMIN_USERS_DETAIL_FETCHED_MESSAGE,
        data: ADMIN_USER_EXAMPLE,
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Missing, invalid, expired, or revoked session.',
    schema: {
      example: {
        success: false,
        message: SESSION_UNAUTHORIZED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiForbiddenResponse({
    description: 'Authenticated caller is not a Super Admin.',
    schema: {
      example: {
        success: false,
        message: SUPER_ADMIN_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid userId UUID.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No user exists for the given userId.',
    schema: {
      example: {
        success: false,
        message: USER_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_USERS_DETAIL_FETCHED_MESSAGE)
  getUserById(
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<AdminUserListItem> {
    return this.adminUsers.getUserById(userId);
  }
}
