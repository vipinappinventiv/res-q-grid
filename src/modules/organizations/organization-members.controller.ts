import {
  Body,
  Controller,
  Delete,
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
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  ORGANIZATION_LAST_OWNER_CONFLICT_MESSAGE,
  ORGANIZATION_MEMBER_DETAIL_FETCHED_MESSAGE,
  ORGANIZATION_MEMBER_DETAIL_SUMMARY,
  ORGANIZATION_MEMBER_REMOVED_MESSAGE,
  ORGANIZATION_MEMBER_REMOVE_SUMMARY,
  ORGANIZATION_MEMBER_ROLE_UPDATED_MESSAGE,
  ORGANIZATION_MEMBER_ROLE_UPDATE_SUMMARY,
  ORGANIZATION_MEMBER_SELF_REMOVE_FORBIDDEN_MESSAGE,
  ORGANIZATION_MEMBERS_FETCHED_MESSAGE,
  ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
  ORGANIZATION_MEMBERS_LIST_SUMMARY,
  ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
  ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../constants/messages.constants';
import { CurrentAuth, SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { ListOrganizationMembersQueryDto } from './dto/list-organization-members-query.dto';
import { UpdateOrganizationMemberRoleDto } from './dto/update-organization-member-role.dto';
import {
  OrganizationMembersService,
  type OrganizationMemberItem,
  type OrganizationMembersListResult,
} from './members/organization-members.service';

const MEMBER_PUBLIC_EXAMPLE = {
  membershipId: '33333333-3333-4333-8333-333333333333',
  userId: '11111111-1111-4111-8111-111111111111',
  fullName: 'Ada Lovelace',
  role: 'MEMBER',
  status: 'ACTIVE',
  startedAt: '2026-12-01T10:00:00.000Z',
  endedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
} as const;

const MEMBER_PRIVILEGED_EXAMPLE = {
  ...MEMBER_PUBLIC_EXAMPLE,
  email: 'ada@example.com',
  phone: '+14155552671',
  userStatus: 'ACTIVE',
} as const;

@ApiTags('Organizations')
@ApiBearerAuth('bearer')
@Controller('organizations/:organizationId/members')
export class OrganizationMembersController {
  constructor(private readonly members: OrganizationMembersService) {}

  @Get()
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: ORGANIZATION_MEMBERS_LIST_SUMMARY })
  @ApiOkResponse({
    description:
      'Paginated organization memberships. Contact fields appear only for OWNER/ADMIN.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_MEMBERS_FETCHED_MESSAGE,
        data: {
          items: [MEMBER_PRIVILEGED_EXAMPLE],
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
    description: 'Caller cannot view membership history (INACTIVE/ALL).',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid organizationId, query, or cursor.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'Organization missing or caller is not an ACTIVE member.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_MEMBERS_FETCHED_MESSAGE)
  listMembers(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query() query: ListOrganizationMembersQueryDto,
  ): Promise<OrganizationMembersListResult> {
    return this.members.listMembers(auth, organizationId, query);
  }

  @Get(':membershipId')
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: ORGANIZATION_MEMBER_DETAIL_SUMMARY })
  @ApiOkResponse({
    description:
      'Membership detail. Contact fields appear only for OWNER/ADMIN.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_MEMBER_DETAIL_FETCHED_MESSAGE,
        data: MEMBER_PUBLIC_EXAMPLE,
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
    description: 'Caller cannot view an INACTIVE membership.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_MEMBERS_HISTORY_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid organizationId or membershipId UUID.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'Organization missing, caller is not an ACTIVE member, or membership not in this organization.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_MEMBER_DETAIL_FETCHED_MESSAGE)
  getMemberById(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ): Promise<OrganizationMemberItem> {
    return this.members.getMemberById(auth, organizationId, membershipId);
  }

  @Patch(':membershipId/role')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: ORGANIZATION_MEMBER_ROLE_UPDATE_SUMMARY })
  @ApiOkResponse({
    description: 'Membership role updated. OWNER cannot be assigned.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_MEMBER_ROLE_UPDATED_MESSAGE,
        data: MEMBER_PRIVILEGED_EXAMPLE,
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
      'Caller cannot change this role, attempted self-role change, or ADMIN targeted an OWNER.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_MEMBERS_MANAGE_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Organization is not ACTIVE, or the last ACTIVE OWNER would be demoted.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_LAST_OWNER_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid UUID or role body.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'Caller is not an ACTIVE member, or the membership is missing, inactive, or in another organization.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_MEMBER_ROLE_UPDATED_MESSAGE)
  changeMemberRole(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() body: UpdateOrganizationMemberRoleDto,
  ): Promise<OrganizationMemberItem> {
    return this.members.changeMemberRole(
      auth,
      organizationId,
      membershipId,
      body.role,
    );
  }

  @Delete(':membershipId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: ORGANIZATION_MEMBER_REMOVE_SUMMARY })
  @ApiOkResponse({
    description: 'Membership soft-ended. History is preserved.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_MEMBER_REMOVED_MESSAGE,
        data: {
          ...MEMBER_PRIVILEGED_EXAMPLE,
          status: 'INACTIVE',
          endedAt: '2026-12-18T10:00:00.000Z',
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
    description: 'Caller cannot remove this member, or attempted self-removal.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_MEMBER_SELF_REMOVE_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Organization is not ACTIVE, or the last ACTIVE OWNER would be removed.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_MEMBERS_STATUS_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid organizationId or membershipId UUID.',
    schema: {
      example: {
        success: false,
        message: 'Validation failed (uuid is expected)',
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'Caller is not an ACTIVE member, or the membership is missing, inactive, or in another organization.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_MEMBER_REMOVED_MESSAGE)
  removeMember(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
  ): Promise<OrganizationMemberItem> {
    return this.members.removeMember(auth, organizationId, membershipId);
  }
}
