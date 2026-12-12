import { organizationTypeEnum } from '../../database/schema/enums';
import {
  ORGANIZATION_TYPE_CAPABILITY,
  PARTICIPATION_TYPES,
} from './organization-participation.catalog';
import { OrganizationsService } from './organizations.service';

describe('OrganizationsService', () => {
  const service = new OrganizationsService();

  it('returns all five participation groups', () => {
    const result = service.listTypes();

    expect(result.participationTypes.map((group) => group.key)).toEqual([
      'HOUSEHOLD',
      'BUSINESS',
      'NGO',
      'TRANSPORT',
      'COLLECTION_CENTER',
    ]);
  });

  it('groups concrete organization types under the correct participation keys', () => {
    const result = service.listTypes();
    const byKey = Object.fromEntries(
      result.participationTypes.map((group) => [
        group.key,
        group.organizationTypes.map((type) => type.value),
      ]),
    );

    expect(byKey).toEqual({
      HOUSEHOLD: ['HOUSEHOLD'],
      BUSINESS: [
        'RESTAURANT',
        'HOTEL',
        'GROCERY_STORE',
        'FOOD_BUSINESS',
        'EVENT_ORGANIZER',
        'OTHER',
      ],
      NGO: ['NGO', 'SHELTER', 'COMMUNITY_KITCHEN'],
      TRANSPORT: ['TRANSPORT_PROVIDER'],
      COLLECTION_CENTER: ['COLLECTION_CENTER'],
    });
  });

  it('returns capabilities that match the schema type-capability check', () => {
    const result = service.listTypes();

    for (const group of result.participationTypes) {
      for (const type of group.organizationTypes) {
        expect(type.capability).toBe(ORGANIZATION_TYPE_CAPABILITY[type.value]);
      }
    }

    expect(
      result.participationTypes.find(
        (group) => group.key === 'COLLECTION_CENTER',
      )?.organizationTypes[0]?.capability,
    ).toBe('RECEIVE');
    expect(
      result.participationTypes.find((group) => group.key === 'TRANSPORT')
        ?.organizationTypes[0]?.capability,
    ).toBe('TRANSPORT');
    expect(
      result.participationTypes.find((group) => group.key === 'HOUSEHOLD')
        ?.organizationTypes[0]?.capability,
    ).toBe('DONATE');
  });

  it('does not return a VOLUNTEER participation type', () => {
    const result = service.listTypes();
    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain('VOLUNTEER');
    expect(result.participationTypes.map((group) => group.key)).not.toContain(
      'VOLUNTEER',
    );
  });

  it('covers every organization_type enum value exactly once', () => {
    const values = PARTICIPATION_TYPES.flatMap((group) =>
      group.organizationTypes.map((type) => type.value),
    );

    expect(new Set(values).size).toBe(values.length);
    expect([...values].sort()).toEqual(
      [...organizationTypeEnum.enumValues].sort(),
    );
  });

  it('exposes human-readable labels for groups and types', () => {
    const result = service.listTypes();

    expect(result.participationTypes[0]?.label).toBe('Individual / Household');
    expect(result.participationTypes[1]?.organizationTypes[0]).toEqual({
      value: 'RESTAURANT',
      label: 'Restaurant',
      capability: 'DONATE',
    });
  });
});
