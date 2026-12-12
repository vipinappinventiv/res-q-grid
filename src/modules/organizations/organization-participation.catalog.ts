import {
  organizationCapabilityEnum,
  organizationStatusEnum,
  organizationTypeEnum,
} from '../../database/schema/enums';

export type OrganizationType = (typeof organizationTypeEnum.enumValues)[number];
export type OrganizationCapability =
  (typeof organizationCapabilityEnum.enumValues)[number];
export type OrganizationStatus =
  (typeof organizationStatusEnum.enumValues)[number];

export const ORGANIZATION_TYPES = organizationTypeEnum.enumValues;

export type ParticipationTypeKey =
  'HOUSEHOLD' | 'BUSINESS' | 'NGO' | 'TRANSPORT' | 'COLLECTION_CENTER';

export interface OrganizationTypeOption {
  value: OrganizationType;
  label: string;
  capability: OrganizationCapability;
}

export interface ParticipationTypeOption {
  key: ParticipationTypeKey;
  label: string;
  organizationTypes: OrganizationTypeOption[];
}

/**
 * Capability mapping mirrors `organizations_type_capability_check` in the schema.
 */
export const ORGANIZATION_TYPE_CAPABILITY: Record<
  OrganizationType,
  OrganizationCapability
> = {
  HOUSEHOLD: 'DONATE',
  RESTAURANT: 'DONATE',
  HOTEL: 'DONATE',
  GROCERY_STORE: 'DONATE',
  FOOD_BUSINESS: 'DONATE',
  EVENT_ORGANIZER: 'DONATE',
  OTHER: 'DONATE',
  NGO: 'RECEIVE',
  SHELTER: 'RECEIVE',
  COMMUNITY_KITCHEN: 'RECEIVE',
  COLLECTION_CENTER: 'RECEIVE',
  TRANSPORT_PROVIDER: 'TRANSPORT',
};

function organizationType(
  value: OrganizationType,
  label: string,
): OrganizationTypeOption {
  return {
    value,
    label,
    capability: ORGANIZATION_TYPE_CAPABILITY[value],
  };
}

/**
 * Static participation catalog for mobile onboarding.
 * Not stored in the database.
 */
export const PARTICIPATION_TYPES: ParticipationTypeOption[] = [
  {
    key: 'HOUSEHOLD',
    label: 'Individual / Household',
    organizationTypes: [organizationType('HOUSEHOLD', 'Household')],
  },
  {
    key: 'BUSINESS',
    label: 'Business',
    organizationTypes: [
      organizationType('RESTAURANT', 'Restaurant'),
      organizationType('HOTEL', 'Hotel'),
      organizationType('GROCERY_STORE', 'Grocery Store'),
      organizationType('FOOD_BUSINESS', 'Food Business'),
      organizationType('EVENT_ORGANIZER', 'Event Organizer'),
      organizationType('OTHER', 'Other'),
    ],
  },
  {
    key: 'NGO',
    label: 'NGO',
    organizationTypes: [
      organizationType('NGO', 'NGO'),
      organizationType('SHELTER', 'Shelter'),
      organizationType('COMMUNITY_KITCHEN', 'Community Kitchen'),
    ],
  },
  {
    key: 'TRANSPORT',
    label: 'Transport',
    organizationTypes: [
      organizationType('TRANSPORT_PROVIDER', 'Transport Provider'),
    ],
  },
  {
    key: 'COLLECTION_CENTER',
    label: 'Collection Center',
    organizationTypes: [
      organizationType('COLLECTION_CENTER', 'Collection Center'),
    ],
  },
];

/**
 * Initial organization status: household is active immediately;
 * every other type waits for verification / Super Admin approval.
 */
export function initialOrganizationStatus(
  type: OrganizationType,
): OrganizationStatus {
  return type === 'HOUSEHOLD' ? 'ACTIVE' : 'PENDING_VERIFICATION';
}

export function resolveOrganizationCreation(type: OrganizationType): {
  type: OrganizationType;
  capability: OrganizationCapability;
  status: OrganizationStatus;
} {
  return {
    type,
    capability: ORGANIZATION_TYPE_CAPABILITY[type],
    status: initialOrganizationStatus(type),
  };
}

assertCatalogCoversEveryOrganizationType();

function assertCatalogCoversEveryOrganizationType(): void {
  const catalogValues = PARTICIPATION_TYPES.flatMap((group) =>
    group.organizationTypes.map((type) => type.value),
  );
  const unique = new Set(catalogValues);

  if (unique.size !== catalogValues.length) {
    throw new Error(
      'Participation catalog lists the same organization type more than once.',
    );
  }

  for (const value of organizationTypeEnum.enumValues) {
    if (!unique.has(value)) {
      throw new Error(
        `Participation catalog is missing organization type ${value}.`,
      );
    }
  }
}
