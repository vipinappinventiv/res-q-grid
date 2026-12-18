import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { RateLimitGuard } from '../../common/rate-limit/rate-limit.guard';
import {
  ResponseMessage,
  setResponseMessage,
} from '../../common/response/response.interceptor';
import {
  JOIN_REQUEST_APPROVED_MESSAGE,
  JOIN_REQUEST_CANCEL_SUMMARY,
  JOIN_REQUEST_CANCELLED_MESSAGE,
  JOIN_REQUEST_DECIDE_SUMMARY,
  JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE,
  JOIN_REQUEST_FORBIDDEN_MESSAGE,
  JOIN_REQUEST_NOT_FOUND_MESSAGE,
  JOIN_REQUEST_NOT_JOINABLE_MESSAGE,
  JOIN_REQUEST_REJECTED_MESSAGE,
  JOIN_REQUEST_STATE_CONFLICT_MESSAGE,
  JOIN_REQUEST_SUBMIT_SUMMARY,
  JOIN_REQUEST_SUBMITTED_MESSAGE,
  JOIN_REQUESTS_FETCHED_MESSAGE,
  JOIN_REQUESTS_LIST_INCOMING_SUMMARY,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  RATE_LIMIT_EXCEEDED_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
} from '../../constants/messages.constants';
import { CurrentAuth, SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { DecideJoinRequestDto } from './dto/decide-join-request.dto';
import { ListJoinRequestsQueryDto } from './dto/list-join-requests-query.dto';
import { SubmitJoinRequestDto } from './dto/submit-join-request.dto';
import {
  OrganizationJoinRequestsService,
  type IncomingJoinRequestItem,
  type JoinRequestListResult,
  type JoinRequestSummary,
} from './join-requests/organization-join-requests.service';
import {
  CANCEL_JOIN_REQUEST_RATE_LIMIT,
  DECIDE_JOIN_REQUEST_RATE_LIMIT,
  SUBMIT_JOIN_REQUEST_RATE_LIMIT,
} from './organizations.rate-limit';

@ApiTags('Organizations')
@ApiBearerAuth('bearer')
@Controller('organizations')
export class OrganizationJoinRequestsController {
  constructor(private readonly joinRequests: OrganizationJoinRequestsService) {}

  @Post(':organizationId/join-requests')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit(SUBMIT_JOIN_REQUEST_RATE_LIMIT)
  @ApiOperation({ summary: JOIN_REQUEST_SUBMIT_SUMMARY })
  @ApiCreatedResponse({
    description: 'Join request created in PENDING status.',
    schema: {
      example: {
        success: true,
        message: JOIN_REQUEST_SUBMITTED_MESSAGE,
        data: {
          request: {
            id: '55555555-5555-4555-8555-555555555555',
            organizationId: '22222222-2222-4222-8222-222222222222',
            status: 'PENDING',
            message: 'I would like to contribute to your organization.',
            createdAt: '2026-12-17T10:00:00.000Z',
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
  @ApiBadRequestResponse({
    description: 'Invalid organizationId or request body.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'Organization missing or not joinable.',
    schema: {
      example: {
        success: false,
        message: JOIN_REQUEST_NOT_JOINABLE_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiConflictResponse({
    description: 'Active membership or duplicate pending request.',
    schema: {
      example: {
        success: false,
        message: JOIN_REQUEST_DUPLICATE_PENDING_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Join request submit rate limit exceeded.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_EXCEEDED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Rate-limit storage is unavailable.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_UNAVAILABLE_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(JOIN_REQUEST_SUBMITTED_MESSAGE)
  submit(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() body: SubmitJoinRequestDto,
  ): Promise<{ request: JoinRequestSummary }> {
    return this.joinRequests.submit(auth, organizationId, body.message);
  }

  @Get(':organizationId/join-requests')
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: JOIN_REQUESTS_LIST_INCOMING_SUMMARY })
  @ApiOkResponse({
    description: 'Incoming join requests for the organization.',
    schema: {
      example: {
        success: true,
        message: JOIN_REQUESTS_FETCHED_MESSAGE,
        data: {
          items: [
            {
              id: '55555555-5555-4555-8555-555555555555',
              organizationId: '22222222-2222-4222-8222-222222222222',
              user: {
                id: '11111111-1111-4111-8111-111111111111',
                name: 'Ada Lovelace',
                email: 'ada@example.com',
              },
              message: 'I would like to join.',
              status: 'PENDING',
              createdAt: '2026-12-17T10:00:00.000Z',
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
    description: 'Caller is not an ACTIVE OWNER or ADMIN of the organization.',
    schema: {
      example: {
        success: false,
        message: JOIN_REQUEST_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'Organization missing or inaccessible.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(JOIN_REQUESTS_FETCHED_MESSAGE)
  listIncoming(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query() query: ListJoinRequestsQueryDto,
  ): Promise<JoinRequestListResult<IncomingJoinRequestItem>> {
    return this.joinRequests.listIncoming(auth, organizationId, query);
  }

  @Post(':organizationId/join-requests/:requestId/decide')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit(DECIDE_JOIN_REQUEST_RATE_LIMIT)
  @ApiOperation({ summary: JOIN_REQUEST_DECIDE_SUMMARY })
  @ApiOkResponse({
    description: 'Join request approved or rejected.',
    schema: {
      example: {
        success: true,
        message: JOIN_REQUEST_APPROVED_MESSAGE,
        data: {
          request: {
            id: '55555555-5555-4555-8555-555555555555',
            status: 'APPROVED',
            reviewedAt: '2026-12-17T10:05:00.000Z',
            reviewNote: 'Welcome to our organization.',
          },
          membership: {
            id: '66666666-6666-4666-8666-666666666666',
            role: 'MANAGER',
            status: 'ACTIVE',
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
  @ApiBadRequestResponse({
    description: 'Invalid decision payload.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiForbiddenResponse({
    description:
      'Caller lacks OWNER/ADMIN authority or role assignment rights.',
    schema: {
      example: {
        success: false,
        message: JOIN_REQUEST_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'Join request missing or inaccessible.',
    schema: {
      example: {
        success: false,
        message: JOIN_REQUEST_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiConflictResponse({
    description:
      'Request already processed or requester already an active member.',
    schema: {
      example: {
        success: false,
        message: JOIN_REQUEST_STATE_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Join request decision rate limit exceeded.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_EXCEEDED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Rate-limit storage is unavailable.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_UNAVAILABLE_MESSAGE,
        errors: [],
      },
    },
  })
  async decide(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() body: DecideJoinRequestDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{
    request: {
      id: string;
      status: string;
      reviewedAt: Date | null;
      reviewNote: string | null;
    };
    membership?: { id: string; role: string; status: string };
  }> {
    const result = await this.joinRequests.decide(
      auth,
      organizationId,
      requestId,
      body,
    );
    setResponseMessage(
      response,
      body.decision === 'APPROVE'
        ? JOIN_REQUEST_APPROVED_MESSAGE
        : JOIN_REQUEST_REJECTED_MESSAGE,
    );
    return result;
  }

  @Post(':organizationId/join-requests/:requestId/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit(CANCEL_JOIN_REQUEST_RATE_LIMIT)
  @ApiOperation({ summary: JOIN_REQUEST_CANCEL_SUMMARY })
  @ApiOkResponse({
    description: 'Pending join request cancelled by the requester.',
    schema: {
      example: {
        success: true,
        message: JOIN_REQUEST_CANCELLED_MESSAGE,
        data: {
          request: {
            id: '55555555-5555-4555-8555-555555555555',
            organizationId: '22222222-2222-4222-8222-222222222222',
            status: 'CANCELLED',
            message: 'I would like to contribute to your organization.',
            createdAt: '2026-12-17T10:00:00.000Z',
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
  @ApiNotFoundResponse({
    description: 'Join request missing or not owned by the caller.',
    schema: {
      example: {
        success: false,
        message: JOIN_REQUEST_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiConflictResponse({
    description: 'Join request is not PENDING.',
    schema: {
      example: {
        success: false,
        message: JOIN_REQUEST_STATE_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Join request cancel rate limit exceeded.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_EXCEEDED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Rate-limit storage is unavailable.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_UNAVAILABLE_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(JOIN_REQUEST_CANCELLED_MESSAGE)
  cancel(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
  ): Promise<{ request: JoinRequestSummary }> {
    return this.joinRequests.cancel(auth, organizationId, requestId);
  }
}
