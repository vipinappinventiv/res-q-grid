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
  Post,
  Query,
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
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { RateLimitGuard } from '../../common/rate-limit/rate-limit.guard';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  CREATE_ORGANIZATION_LOCATION_SUCCESS_MESSAGE,
  CREATE_ORGANIZATION_LOCATION_SUMMARY,
  CREATE_ORGANIZATION_SUCCESS_MESSAGE,
  CREATE_ORGANIZATION_SUMMARY,
  ORGANIZATION_DETAIL_SUCCESS_MESSAGE,
  ORGANIZATION_DETAIL_SUMMARY,
  ORGANIZATION_LEAVE_SUMMARY,
  ORGANIZATION_LEFT_MESSAGE,
  ORGANIZATION_LOCATION_DELETED_MESSAGE,
  ORGANIZATION_LOCATION_DELETE_SUMMARY,
  ORGANIZATION_LOCATION_DETAIL_SUMMARY,
  ORGANIZATION_LOCATION_FETCHED_MESSAGE,
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_UPDATED_MESSAGE,
  ORGANIZATION_LOCATION_UPDATE_EMPTY_MESSAGE,
  ORGANIZATION_LOCATION_UPDATE_SUMMARY,
  ORGANIZATION_LOCATIONS_FETCHED_MESSAGE,
  ORGANIZATION_LOCATIONS_LIST_SUMMARY,
  ORGANIZATION_NOT_FOUND_MESSAGE,
  ORGANIZATION_OWNER_LEAVE_CONFLICT_MESSAGE,
  ORGANIZATION_TYPES_SUCCESS_MESSAGE,
  ORGANIZATION_TYPES_SUMMARY,
  RATE_LIMIT_EXCEEDED_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
  SEARCH_COORDINATES_REQUIRED_MESSAGE,
  SEARCH_LAT_LNG_PAIR_MESSAGE,
  SEARCH_ORGANIZATIONS_SUCCESS_MESSAGE,
  SEARCH_ORGANIZATIONS_SUMMARY,
  SEARCH_QUERY_OR_COORDINATES_MESSAGE,
  SESSION_UNAUTHORIZED_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
} from '../../constants/messages.constants';
import { CurrentAuth, SessionAuthGuard } from '../auth/session-auth.guard';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { CreateOrganizationLocationDto } from './dto/create-organization-location.dto';
import { UpdateOrganizationLocationDto } from './dto/update-organization-location.dto';
import { GetOrganizationDetailQueryDto } from './dto/get-organization-detail-query.dto';
import { SearchOrganizationsDto } from './dto/search-organizations.dto';
import {
  CREATE_ORGANIZATION_LOCATION_RATE_LIMIT,
  CREATE_ORGANIZATION_RATE_LIMIT,
  SEARCH_ORGANIZATIONS_RATE_LIMIT,
} from './organizations.rate-limit';
import {
  OrganizationMembersService,
  type OrganizationMemberItem,
} from './members/organization-members.service';
import {
  OrganizationsService,
  type CreateOrganizationLocationResult,
  type CreateOrganizationResult,
  type OrganizationDetailResult,
  type OrganizationLocationResult,
  type OrganizationLocationsListResult,
  type OrganizationTypesResult,
} from './organizations.service';
import {
  OrganizationSearchService,
  type OrganizationSearchApiResult,
} from './search/organization-search.service';

const ORGANIZATION_LOCATION_EXAMPLE = {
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
  updatedAt: '2026-12-12T10:00:00.000Z',
} as const;

@ApiTags('Organizations')
@Controller('organizations')
export class OrganizationsController {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly organizationSearch: OrganizationSearchService,
    private readonly organizationMembers: OrganizationMembersService,
  ) {}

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

  @Get('search')
  @UseGuards(SessionAuthGuard, RateLimitGuard)
  @RateLimit(SEARCH_ORGANIZATIONS_RATE_LIMIT)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: SEARCH_ORGANIZATIONS_SUMMARY,
    description:
      'Searches ACTIVE non-HOUSEHOLD organizations. Supports keyword, type, capability, city, and nearby modes. Ranking is computed in PostgreSQL. Requires a valid session (including during onboarding).',
  })
  @ApiOkResponse({
    description: 'Discoverable organizations matching the search request.',
    schema: {
      example: {
        success: true,
        message: SEARCH_ORGANIZATIONS_SUCCESS_MESSAGE,
        data: {
          items: [
            {
              organizationId: '0a222222-2222-4222-8222-222222222222',
              name: 'ABC NGO',
              organizationType: 'NGO',
              capability: 'RECEIVE',
              verificationBadge: 'VERIFIED',
              matchedLocation: {
                locationId: '0a222222-2222-4222-8222-222222222201',
                city: 'Mumbai',
                state: 'Maharashtra',
                country: 'IN',
              },
              distanceMeters: 2400,
              viewerRelationship: 'NO_RELATIONSHIP',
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
  @ApiBadRequestResponse({
    description:
      'Invalid query parameters, missing query/coordinates, invalid cursor, or nearby intent without coordinates.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
        errors: [
          SEARCH_QUERY_OR_COORDINATES_MESSAGE,
          SEARCH_LAT_LNG_PAIR_MESSAGE,
          SEARCH_COORDINATES_REQUIRED_MESSAGE,
        ],
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Organization search rate limit exceeded.',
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
  @ResponseMessage(SEARCH_ORGANIZATIONS_SUCCESS_MESSAGE)
  search(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Query() query: SearchOrganizationsDto,
  ): Promise<OrganizationSearchApiResult> {
    return this.organizationSearch.searchForApi({
      q: query.q,
      latitude: query.lat,
      longitude: query.lng,
      limit: query.limit,
      cursor: query.cursor,
      viewerUserId: auth.userId,
    });
  }

  @Get(':organizationId')
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: ORGANIZATION_DETAIL_SUMMARY,
    description:
      'Returns organization details and ACTIVE locations. ACTIVE members can access their organization in any status (including HOUSEHOLD). Non-members can only access ACTIVE non-HOUSEHOLD organizations. Invalid or inaccessible organization/location IDs return 404.',
  })
  @ApiOkResponse({
    description: 'Organization details visible to the authenticated viewer.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_DETAIL_SUCCESS_MESSAGE,
        data: {
          organization: {
            id: '0a222222-2222-4222-8222-222222222222',
            name: 'ABC NGO',
            type: 'NGO',
            capability: 'RECEIVE',
            verificationBadge: 'VERIFIED',
          },
          selectedLocation: {
            id: '0a222222-2222-4222-8222-222222222201',
            label: 'Main branch',
            addressLine1: '1 Marine Drive',
            addressLine2: null,
            city: 'Mumbai',
            state: 'Maharashtra',
            country: 'IN',
            postalCode: '400001',
          },
          otherLocations: [],
          viewerAccess: 'PUBLIC',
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
    description: 'Invalid organizationId or locationId UUID.',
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
      'Organization missing, inaccessible to the viewer, or locationId invalid/inactive/foreign.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_DETAIL_SUCCESS_MESSAGE)
  getDetail(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query() query: GetOrganizationDetailQueryDto,
  ): Promise<OrganizationDetailResult> {
    return this.organizations.getDetail(auth, organizationId, query.locationId);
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

  @Post(':organizationId/leave')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: ORGANIZATION_LEAVE_SUMMARY })
  @ApiOkResponse({
    description:
      'Caller left the organization. OWNER cannot leave. Membership history is preserved.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_LEFT_MESSAGE,
        data: {
          membershipId: '33333333-3333-4333-8333-333333333333',
          userId: '11111111-1111-4111-8111-111111111111',
          fullName: 'Ada Lovelace',
          role: 'MEMBER',
          status: 'INACTIVE',
          startedAt: '2026-12-01T10:00:00.000Z',
          endedAt: '2026-12-18T10:00:00.000Z',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-18T10:00:00.000Z',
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
  @ApiConflictResponse({
    description: 'OWNER cannot leave the organization.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_OWNER_LEAVE_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid organizationId UUID.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description: 'Caller has no ACTIVE membership in this organization.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_LEFT_MESSAGE)
  leaveOrganization(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ): Promise<OrganizationMemberItem> {
    return this.organizationMembers.leave(auth, organizationId);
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
          location: ORGANIZATION_LOCATION_EXAMPLE,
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
    description: 'Invalid organizationId UUID or location payload.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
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
  @ApiConflictResponse({
    description:
      'Organization status does not allow location creation (SUSPENDED or REJECTED).',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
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

  @Get(':organizationId/locations')
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: ORGANIZATION_LOCATIONS_LIST_SUMMARY })
  @ApiOkResponse({
    description:
      'ACTIVE locations for an organization the caller belongs to. Primary first, then createdAt, then id.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_LOCATIONS_FETCHED_MESSAGE,
        data: {
          items: [ORGANIZATION_LOCATION_EXAMPLE],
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
    description: 'Invalid organizationId UUID.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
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
  @ResponseMessage(ORGANIZATION_LOCATIONS_FETCHED_MESSAGE)
  listLocations(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ): Promise<OrganizationLocationsListResult> {
    return this.organizations.listLocations(auth, organizationId);
  }

  @Get(':organizationId/locations/:locationId')
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: ORGANIZATION_LOCATION_DETAIL_SUMMARY })
  @ApiOkResponse({
    description: 'One ACTIVE location belonging to the organization.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_LOCATION_FETCHED_MESSAGE,
        data: {
          location: ORGANIZATION_LOCATION_EXAMPLE,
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
    description: 'Invalid organizationId or locationId UUID.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiNotFoundResponse({
    description:
      'Organization missing, caller has no active membership, or location is missing, inactive, or foreign.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_LOCATION_FETCHED_MESSAGE)
  getLocation(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<OrganizationLocationResult> {
    return this.organizations.getLocation(auth, organizationId, locationId);
  }

  @Patch(':organizationId/locations/:locationId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: ORGANIZATION_LOCATION_UPDATE_SUMMARY })
  @ApiOkResponse({
    description: 'ACTIVE organization location updated.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_LOCATION_UPDATED_MESSAGE,
        data: {
          location: ORGANIZATION_LOCATION_EXAMPLE,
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
    description:
      'Organization missing, caller has no active membership, or location is missing, inactive, or foreign.',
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
      'Organization status does not allow location updates (SUSPENDED or REJECTED).',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description:
      'Invalid UUID, empty update, or invalid location fields and coordinates.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_LOCATION_UPDATE_EMPTY_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_LOCATION_UPDATED_MESSAGE)
  updateLocation(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() body: UpdateOrganizationLocationDto,
  ): Promise<OrganizationLocationResult> {
    return this.organizations.updateLocation(
      auth,
      organizationId,
      locationId,
      body,
    );
  }

  @Delete(':organizationId/locations/:locationId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: ORGANIZATION_LOCATION_DELETE_SUMMARY })
  @ApiOkResponse({
    description:
      'Location soft-deleted. The row is retained with status INACTIVE.',
    schema: {
      example: {
        success: true,
        message: ORGANIZATION_LOCATION_DELETED_MESSAGE,
        data: {
          location: {
            ...ORGANIZATION_LOCATION_EXAMPLE,
            isPrimary: false,
            status: 'INACTIVE',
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
    description:
      'Organization missing, caller has no active membership, or location is missing, inactive, or foreign.',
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
      'Organization status does not allow location deletion, or this is the last ACTIVE location.',
    schema: {
      example: {
        success: false,
        message: ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Invalid organizationId or locationId UUID.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(ORGANIZATION_LOCATION_DELETED_MESSAGE)
  deleteLocation(
    @CurrentAuth() auth: AuthenticatedSessionContext,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<OrganizationLocationResult> {
    return this.organizations.deleteLocation(auth, organizationId, locationId);
  }
}
