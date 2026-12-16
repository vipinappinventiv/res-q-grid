import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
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
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { RateLimitGuard } from '../../common/rate-limit/rate-limit.guard';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  CREATE_ORGANIZATION_LOCATION_SUCCESS_MESSAGE,
  CREATE_ORGANIZATION_LOCATION_SUMMARY,
  CREATE_ORGANIZATION_SUCCESS_MESSAGE,
  CREATE_ORGANIZATION_SUMMARY,
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_TYPES_SUCCESS_MESSAGE,
  ORGANIZATION_TYPES_SUMMARY,
  RATE_LIMIT_EXCEEDED_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../constants/messages.constants';
import { CurrentAuth, SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { CreateOrganizationLocationDto } from './dto/create-organization-location.dto';
import {
  CREATE_ORGANIZATION_LOCATION_RATE_LIMIT,
  CREATE_ORGANIZATION_RATE_LIMIT,
} from './organizations.rate-limit';
import {
  OrganizationsService,
  type CreateOrganizationLocationResult,
  type CreateOrganizationResult,
  type OrganizationTypesResult,
} from './organizations.service';

@ApiTags('Organizations')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get('types')
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: ORGANIZATION_TYPES_SUMMARY })
  @ApiOkResponse({
    description: 'Participation groups and concrete organization types.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_TYPES_SUCCESS_MESSAGE,
        data: {
          participationTypes: [
            {
              key: 'HOUSEHOLD',
              label: 'Individual / Household',
              organizationTypes: [
                {
                  value: 'HOUSEHOLD',
                  label: 'Household',
                  capability: 'DONATE',
                },
              ],
            },
            {
              key: 'BUSINESS',
              label: 'Business',
              organizationTypes: [
                {
                  value: 'RESTAURANT',
                  label: 'Restaurant',
                  capability: 'DONATE',
                },
              ],
            },
            {
              key: 'NGO',
              label: 'NGO',
              organizationTypes: [
                {
                  value: 'NGO',
                  label: 'NGO',
                  capability: 'RECEIVE',
                },
              ],
            },
            {
              key: 'TRANSPORT',
              label: 'Transport',
              organizationTypes: [
                {
                  value: 'TRANSPORT_PROVIDER',
                  label: 'Transport Provider',
                  capability: 'TRANSPORT',
                },
              ],
            },
            {
              key: 'COLLECTION_CENTER',
              label: 'Collection Center',
              organizationTypes: [
                {
                  value: 'COLLECTION_CENTER',
                  label: 'Collection Center',
                  capability: 'RECEIVE',
                },
              ],
            },
          ],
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
  @ResponseMessage(ORGANIZATION_TYPES_SUCCESS_MESSAGE)
  listTypes(): OrganizationTypesResult {
    return this.organizations.listTypes();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit(CREATE_ORGANIZATION_RATE_LIMIT)
  @ApiOperation({ summary: CREATE_ORGANIZATION_SUMMARY })
  @ApiCreatedResponse({
    description:
      'Organization and creator OWNER membership created in one transaction.',
    schema: {
      example: {
        success: true,
        message: CREATE_ORGANIZATION_SUCCESS_MESSAGE,
        data: {
          organization: {
            id: '22222222-2222-4222-8222-222222222222',
            name: 'My Restaurant',
            type: 'RESTAURANT',
            capability: 'DONATE',
            status: 'PENDING_VERIFICATION',
          },
          membership: {
            id: '33333333-3333-4333-8333-333333333333',
            role: 'OWNER',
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
  @ApiTooManyRequestsResponse({
    description: 'Organization creation rate limit exceeded.',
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
  @ResponseMessage(CREATE_ORGANIZATION_SUCCESS_MESSAGE)
  create(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Body() body: CreateOrganizationDto,
  ): Promise<CreateOrganizationResult> {
    return this.organizations.create(auth, body);
  }

  @Post(':organizationId/locations')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit(CREATE_ORGANIZATION_LOCATION_RATE_LIMIT)
  @ApiOperation({ summary: CREATE_ORGANIZATION_LOCATION_SUMMARY })
  @ApiCreatedResponse({
    description: 'Organization location created.',
    schema: {
      example: {
        success: true,
        message: CREATE_ORGANIZATION_LOCATION_SUCCESS_MESSAGE,
        data: {
          location: {
            id: '44444444-4444-4444-8444-444444444444',
            organizationId: '22222222-2222-4222-8222-222222222222',
            name: 'Main Kitchen',
            addressLine1: '12 MG Road',
            addressLine2: null,
            city: 'Bengaluru',
            state: 'Karnataka',
            postalCode: '560001',
            country: 'IN',
            latitude: 12.9716,
            longitude: 77.5946,
            isPrimary: true,
            status: 'ACTIVE',
            createdAt: '2026-12-12T10:00:00.000Z',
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
    description: 'Authenticated member lacks permission to manage locations.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'Organization missing or caller has no active membership.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Organization location creation rate limit exceeded.',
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
  @ResponseMessage(CREATE_ORGANIZATION_LOCATION_SUCCESS_MESSAGE)
  createLocation(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() body: CreateOrganizationLocationDto,
  ): Promise<CreateOrganizationLocationResult> {
    return this.organizations.createLocation(auth, organizationId, body);
  }
}
