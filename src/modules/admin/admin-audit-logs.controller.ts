import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  ADMIN_AUDIT_LOGS_FETCHED_MESSAGE,
  ADMIN_AUDIT_LOGS_LIST_SUMMARY,
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
} from '../../constants/messages.constants';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import {
  AdminAuditLogsService,
  type AdminAuditLogsListResult,
} from './audit-logs/admin-audit-logs.service';
import { ListAdminAuditLogsQueryDto } from './dto/list-admin-audit-logs-query.dto';

const ADMIN_AUDIT_LOG_EXAMPLE = {
  id: '44444444-4444-4444-8444-444444444444',
  action: 'USER_SUSPENDED',
  resourceType: 'USER',
  resourceId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-12-18T10:00:00.000Z',
  requestId: null,
  beforeState: { status: 'ACTIVE' },
  afterState: { status: 'SUSPENDED' },
  metadata: null,
  actor: {
    id: '99999999-9999-4999-8999-999999999999',
    fullName: 'Super Admin',
    email: 'admin@example.com',
    platformRole: 'SUPER_ADMIN',
    status: 'ACTIVE',
  },
} as const;

@ApiTags('Admin')
@ApiBearerAuth('bearer')
@Controller('admin/audit-logs')
export class AdminAuditLogsController {
  constructor(private readonly adminAuditLogs: AdminAuditLogsService) {}

  @Get()
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({ summary: ADMIN_AUDIT_LOGS_LIST_SUMMARY })
  @ApiOkResponse({
    description:
      'Paginated append-only audit logs visible to Super Admin. Snapshot JSON is allowlisted.',
    schema: {
      example: {
        success: true,
        message: ADMIN_AUDIT_LOGS_FETCHED_MESSAGE,
        data: {
          items: [ADMIN_AUDIT_LOG_EXAMPLE],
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
    description: 'Invalid query filters, date range, or cursor.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed',
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_AUDIT_LOGS_FETCHED_MESSAGE)
  listAuditLogs(
    @Query() query: ListAdminAuditLogsQueryDto,
  ): Promise<AdminAuditLogsListResult> {
    return this.adminAuditLogs.listAuditLogs(query);
  }
}
