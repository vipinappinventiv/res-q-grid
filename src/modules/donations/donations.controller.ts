import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE,
  DONATION_CATALOG_OPTIONS_SUMMARY,
  SESSION_UNAUTHORIZED_MESSAGE,
} from '../../constants/messages.constants';
import {
  DONATION_CATALOG_SEED_DEPENDENT_OPTIONS,
  DONATION_CATALOG_SEED_OPTIONS,
} from '../../database/seeds/donation-catalog-options.seed';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import {
  DonationCatalogService,
  groupCatalogOptions,
  type DonationCatalogOptionsResult,
} from './catalog/donation-catalog.service';

const EXAMPLE_SIZED_ITEM_TYPES = ['SHIRT', 'JEANS'];

/** Swagger example: the seeded V1 catalog with placeholder ids and a sample of sizes. */
const CATALOG_OPTIONS_EXAMPLE = buildCatalogOptionsExample();

function buildCatalogOptionsExample(): DonationCatalogOptionsResult {
  const exampleId = (index: number) =>
    `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
  const roots = DONATION_CATALOG_SEED_OPTIONS.map((option, index) => ({
    ...option,
    id: exampleId(index),
    parentOptionId: null,
  }));
  const idByKey = new Map(
    roots.map((root) => [
      `${root.category}:${root.fieldKey}:${root.value}`,
      root.id,
    ]),
  );
  const sizes = DONATION_CATALOG_SEED_DEPENDENT_OPTIONS.filter((option) =>
    EXAMPLE_SIZED_ITEM_TYPES.includes(option.parentValue),
  ).map(({ parentFieldKey, parentValue, ...option }, index) => ({
    ...option,
    id: exampleId(roots.length + index),
    parentOptionId:
      idByKey.get(`${option.category}:${parentFieldKey}:${parentValue}`) ??
      null,
  }));
  return groupCatalogOptions([...roots, ...sizes]);
}

@ApiTags('Donations')
@Controller('donations')
export class DonationsController {
  constructor(private readonly catalog: DonationCatalogService) {}

  @Get('catalog-options')
  @UseGuards(SessionAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: DONATION_CATALOG_OPTIONS_SUMMARY,
    description:
      'Returns active `donation_catalog_options` grouped by category and field. Every field of the contract is always present; an empty list means no active option is configured. Options are ordered by `sortOrder`, then `label`. `quantityPrecision` is the number of decimal places allowed for a unit; `requiresSize` marks clothing item types that need a size; `parentOptionId` links a dependent option, such as a clothing size, to the option it belongs to. A dependent option is returned only while its parent is active. The example lists only the SHIRT and JEANS sizes; the response contains the sizes of every sized item type.',
  })
  @ApiOkResponse({
    description: 'Active catalog options grouped by category and field.',
    schema: {
      example: {
        success: true,
        message: DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE,
        data: CATALOG_OPTIONS_EXAMPLE,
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
  @ResponseMessage(DONATION_CATALOG_OPTIONS_FETCHED_MESSAGE)
  listCatalogOptions(): Promise<DonationCatalogOptionsResult> {
    return this.catalog.listActiveOptions();
  }
}
