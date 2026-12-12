import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  ORGANIZATION_TYPES_SUCCESS_MESSAGE,
  ORGANIZATION_TYPES_SUMMARY,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../constants/messages.constants';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import {
  OrganizationsService,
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
}
