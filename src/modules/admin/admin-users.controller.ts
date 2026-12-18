import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  ADMIN_USERS_FETCHED_MESSAGE,
  ADMIN_USERS_LIST_SUMMARY,
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
} from '../../constants/messages.constants';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { ListAdminUsersQueryDto } from './dto/list-admin-users-query.dto';
import {
  AdminUsersService,
  type AdminUsersListResult,
} from './users/admin-users.service';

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
          items: [
            {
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
            },
          ],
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
}
