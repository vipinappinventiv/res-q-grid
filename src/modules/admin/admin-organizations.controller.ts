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
  ADMIN_ORGANIZATIONS_FETCHED_MESSAGE,
  ADMIN_ORGANIZATIONS_LIST_SUMMARY,
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
} from '../../constants/messages.constants';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { ListAdminOrganizationsQueryDto } from './dto/list-admin-organizations-query.dto';
import {
  AdminOrganizationsService,
  type AdminOrganizationsListResult,
} from './organizations/admin-organizations.service';

const ADMIN_ORGANIZATION_EXAMPLE = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'ABC Restaurant',
  type: 'RESTAURANT',
  capability: 'DONATE',
  status: 'PENDING_VERIFICATION',
  registrationNumber: null,
  createdByUserId: '11111111-1111-4111-8111-111111111111',
  approvedAt: null,
  approvedByUserId: null,
  createdAt: '2026-12-17T10:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
} as const;

@ApiTags('Admin')
@ApiBearerAuth('bearer')
@Controller('admin/organizations')
export class AdminOrganizationsController {
  constructor(private readonly adminOrganizations: AdminOrganizationsService) {}

  @Get()
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({ summary: ADMIN_ORGANIZATIONS_LIST_SUMMARY })
  @ApiOkResponse({
    description:
      'Paginated platform organizations visible to Super Admin, including all statuses and HOUSEHOLD.',
    schema: {
      example: {
        success: true,
        message: ADMIN_ORGANIZATIONS_FETCHED_MESSAGE,
        data: {
          items: [ADMIN_ORGANIZATION_EXAMPLE],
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
  @ResponseMessage(ADMIN_ORGANIZATIONS_FETCHED_MESSAGE)
  listOrganizations(
    @Query() query: ListAdminOrganizationsQueryDto,
  ): Promise<AdminOrganizationsListResult> {
    return this.adminOrganizations.listOrganizations(query);
  }
}
