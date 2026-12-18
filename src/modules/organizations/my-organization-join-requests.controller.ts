import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  JOIN_REQUESTS_FETCHED_MESSAGE,
  JOIN_REQUESTS_LIST_MINE_SUMMARY,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../constants/messages.constants';
import { CurrentAuth, SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { ListJoinRequestsQueryDto } from './dto/list-join-requests-query.dto';
import {
  OrganizationJoinRequestsService,
  type JoinRequestListResult,
  type MyJoinRequestItem,
} from './join-requests/organization-join-requests.service';

@ApiTags('Auth')
@ApiBearerAuth('bearer')
@Controller('auth')
export class MyOrganizationJoinRequestsController {
  constructor(private readonly joinRequests: OrganizationJoinRequestsService) {}

  @Get('organization-join-requests')
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: JOIN_REQUESTS_LIST_MINE_SUMMARY })
  @ApiOkResponse({
    description: 'Join requests submitted by the authenticated user.',
    schema: {
      example: {
        success: true,
        message: JOIN_REQUESTS_FETCHED_MESSAGE,
        data: {
          items: [
            {
              id: '55555555-5555-4555-8555-555555555555',
              organization: {
                id: '22222222-2222-4222-8222-222222222222',
                name: 'ABC NGO',
                type: 'NGO',
                capability: 'RECEIVE',
                status: 'ACTIVE',
              },
              message: 'I would like to join.',
              status: 'PENDING',
              createdAt: '2026-12-17T10:00:00.000Z',
              reviewedAt: null,
              reviewNote: null,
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
  @ResponseMessage(JOIN_REQUESTS_FETCHED_MESSAGE)
  listMine(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Query() query: ListJoinRequestsQueryDto,
  ): Promise<JoinRequestListResult<MyJoinRequestItem>> {
    return this.joinRequests.listMine(auth, query);
  }
}
