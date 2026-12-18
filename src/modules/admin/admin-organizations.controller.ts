import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  ResponseMessage,
  setResponseMessage,
} from '../../common/response/response.interceptor';
import {
  ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_APPROVE_SUMMARY,
  ADMIN_ORGANIZATIONS_APPROVED_MESSAGE,
  ADMIN_ORGANIZATIONS_DETAIL_FETCHED_MESSAGE,
  ADMIN_ORGANIZATIONS_DETAIL_SUMMARY,
  ADMIN_ORGANIZATIONS_FETCHED_MESSAGE,
  ADMIN_ORGANIZATIONS_LIST_SUMMARY,
  ADMIN_ORGANIZATIONS_REACTIVATED_MESSAGE,
  ADMIN_ORGANIZATIONS_REJECT_ALREADY_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_REJECT_SUMMARY,
  ADMIN_ORGANIZATIONS_REJECTED_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_PENDING_SUSPEND_CONFLICT_MESSAGE,
  ADMIN_ORGANIZATIONS_STATUS_SUMMARY,
  ADMIN_ORGANIZATIONS_SUSPENDED_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
  SUPER_ADMIN_FORBIDDEN_MESSAGE,
} from '../../constants/messages.constants';
import { CurrentAuth, SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { SuperAdminGuard } from '../auth/super-admin.guard';
import { ListAdminOrganizationsQueryDto } from './dto/list-admin-organizations-query.dto';
import { UpdateAdminOrganizationStatusDto } from './dto/update-admin-organization-status.dto';
import {
  AdminOrganizationsService,
  type AdminOrganizationListItem,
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

const ADMIN_ORGANIZATION_APPROVED_EXAMPLE = {
  ...ADMIN_ORGANIZATION_EXAMPLE,
  status: 'ACTIVE',
  approvedAt: '2026-12-18T10:00:00.000Z',
  approvedByUserId: '33333333-3333-4333-8333-333333333333',
  updatedAt: '2026-12-18T10:00:00.000Z',
} as const;

const ADMIN_ORGANIZATION_REJECTED_EXAMPLE = {
  ...ADMIN_ORGANIZATION_EXAMPLE,
  status: 'REJECTED',
  updatedAt: '2026-12-18T10:00:00.000Z',
} as const;

const ADMIN_ORGANIZATION_SUSPENDED_EXAMPLE = {
  ...ADMIN_ORGANIZATION_APPROVED_EXAMPLE,
  status: 'SUSPENDED',
  updatedAt: '2026-12-18T11:00:00.000Z',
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

  @Patch(':organizationId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({
    summary: ADMIN_ORGANIZATIONS_APPROVE_SUMMARY,
    description:
      'Approves a PENDING_VERIFICATION organization, or repairs ACTIVE rows missing approval metadata. REJECTED and SUSPENDED organizations cannot be approved. Idempotent when already ACTIVE with complete approval metadata.',
  })
  @ApiOkResponse({
    description:
      'Organization approved (or already approved). Sets ACTIVE and approval metadata.',
    schema: {
      example: {
        success: true,
        message: ADMIN_ORGANIZATIONS_APPROVED_MESSAGE,
        data: ADMIN_ORGANIZATION_APPROVED_EXAMPLE,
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
    description: 'Invalid organizationId UUID.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No organization exists for the given organizationId.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Organization status does not allow approval (REJECTED or SUSPENDED).',
    schema: {
      example: {
        success: false,
        message: ADMIN_ORGANIZATIONS_APPROVE_REJECTED_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_ORGANIZATIONS_APPROVED_MESSAGE)
  approveOrganization(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ): Promise<AdminOrganizationListItem> {
    return this.adminOrganizations.approveOrganization(
      auth.userId,
      organizationId,
    );
  }

  @Patch(':organizationId/reject')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({
    summary: ADMIN_ORGANIZATIONS_REJECT_SUMMARY,
    description:
      'Rejects a PENDING_VERIFICATION organization by setting status to REJECTED. ACTIVE, already REJECTED, and SUSPENDED organizations cannot be rejected. No request body.',
  })
  @ApiOkResponse({
    description: 'Organization rejected. Sets status to REJECTED.',
    schema: {
      example: {
        success: true,
        message: ADMIN_ORGANIZATIONS_REJECTED_MESSAGE,
        data: ADMIN_ORGANIZATION_REJECTED_EXAMPLE,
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
    description: 'Invalid organizationId UUID.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No organization exists for the given organizationId.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Organization status does not allow rejection (ACTIVE, REJECTED, or SUSPENDED).',
    schema: {
      example: {
        success: false,
        message: ADMIN_ORGANIZATIONS_REJECT_ALREADY_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_ORGANIZATIONS_REJECTED_MESSAGE)
  rejectOrganization(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ): Promise<AdminOrganizationListItem> {
    return this.adminOrganizations.rejectOrganization(
      auth.userId,
      organizationId,
    );
  }

  @Patch(':organizationId/status')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({
    summary: ADMIN_ORGANIZATIONS_STATUS_SUMMARY,
    description:
      'Suspends an ACTIVE organization or reactivates a SUSPENDED organization. PENDING_VERIFICATION and REJECTED organizations cannot change status through this endpoint. Idempotent when already in the target status.',
  })
  @ApiOkResponse({
    description:
      'Organization status updated (or already in the requested state). Message depends on action.',
    schema: {
      example: {
        success: true,
        message: ADMIN_ORGANIZATIONS_SUSPENDED_MESSAGE,
        data: ADMIN_ORGANIZATION_SUSPENDED_EXAMPLE,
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
    description:
      'Invalid organizationId UUID, missing/invalid action, or unexpected body properties.',
    schema: {
      example: {
        success: false,
        message:
          'action must be one of the following values: SUSPEND, REACTIVATE',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No organization exists for the given organizationId.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Organization status does not allow the requested action (PENDING_VERIFICATION or REJECTED).',
    schema: {
      example: {
        success: false,
        message: ADMIN_ORGANIZATIONS_STATUS_PENDING_SUSPEND_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  async updateOrganizationStatus(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() body: UpdateAdminOrganizationStatusDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AdminOrganizationListItem> {
    const result = await this.adminOrganizations.updateOrganizationStatus(
      auth.userId,
      organizationId,
      body.action,
    );
    setResponseMessage(
      response,
      body.action === 'SUSPEND'
        ? ADMIN_ORGANIZATIONS_SUSPENDED_MESSAGE
        : ADMIN_ORGANIZATIONS_REACTIVATED_MESSAGE,
    );
    return result;
  }

  @Get(':organizationId')
  @UseGuards(SessionAuthGuard, SuperAdminGuard)
  @ApiOperation({ summary: ADMIN_ORGANIZATIONS_DETAIL_SUMMARY })
  @ApiOkResponse({
    description:
      'Platform organization details visible to Super Admin, regardless of status.',
    schema: {
      example: {
        success: true,
        message: ADMIN_ORGANIZATIONS_DETAIL_FETCHED_MESSAGE,
        data: ADMIN_ORGANIZATION_EXAMPLE,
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
    description: 'Invalid organizationId UUID.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'No organization exists for the given organizationId.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ADMIN_ORGANIZATIONS_DETAIL_FETCHED_MESSAGE)
  getOrganizationById(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ): Promise<AdminOrganizationListItem> {
    return this.adminOrganizations.getOrganizationById(organizationId);
  }
}
