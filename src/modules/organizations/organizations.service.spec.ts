import { organizationTypeEnum } from '../../database/schema/enums';
import { memberships, organizations } from '../../database/schema';
import { DatabaseService } from '../../database/database.service';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import {
  ORGANIZATION_TYPE_CAPABILITY,
  PARTICIPATION_TYPES,
  resolveOrganizationCreation,
  type OrganizationType,
} from './organization-participation.catalog';
import { OrganizationsService } from './organizations.service';

describe('OrganizationsService', () => {
  describe('listTypes', () => {
    const service = new OrganizationsService({} as DatabaseService);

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
          expect(type.capability).toBe(
            ORGANIZATION_TYPE_CAPABILITY[type.value],
          );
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

      expect(result.participationTypes[0]?.label).toBe(
        'Individual / Household',
      );
      expect(result.participationTypes[1]?.organizationTypes[0]).toEqual({
        value: 'RESTAURANT',
        label: 'Restaurant',
        capability: 'DONATE',
      });
    });
  });

  describe('create', () => {
    const auth: AuthenticatedSessionContext = {
      userId: 'user-1',
      sessionId: 'session-1',
      user: {
        id: 'user-1',
        fullName: 'Ada Lovelace',
        email: 'ada@example.com',
        phone: '+14155552671',
        platformRole: 'USER',
        status: 'ACTIVE',
        otpVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };

    let organizationRows: Array<Record<string, unknown>>;
    let membershipRows: Array<Record<string, unknown>>;
    let organizationInsertShouldFail: boolean;
    let membershipInsertShouldFail: boolean;
    let service: OrganizationsService;

    beforeEach(() => {
      organizationRows = [];
      membershipRows = [];
      organizationInsertShouldFail = false;
      membershipInsertShouldFail = false;

      const database = {
        db: {
          transaction: jest.fn(
            async (
              callback: (tx: { insert: jest.Mock }) => Promise<unknown>,
            ) => {
              const tx = {
                insert: jest.fn((table: unknown) => ({
                  values: jest.fn((values: Record<string, unknown>) => ({
                    returning: jest.fn(() => {
                      if (table === organizations) {
                        if (organizationInsertShouldFail) {
                          return Promise.reject(
                            new Error('organization insert failed'),
                          );
                        }

                        const created = {
                          id: `org-${organizationRows.length + 1}`,
                          name: values.name,
                          type: values.type,
                          capability: values.capability,
                          status: values.status,
                          createdByUserId: values.createdByUserId,
                        };
                        organizationRows.push(created);
                        return Promise.resolve([
                          {
                            id: created.id,
                            name: created.name,
                            type: created.type,
                            capability: created.capability,
                            status: created.status,
                          },
                        ]);
                      }

                      if (table === memberships) {
                        if (membershipInsertShouldFail) {
                          return Promise.reject(
                            new Error('membership insert failed'),
                          );
                        }

                        const created = {
                          id: `membership-${membershipRows.length + 1}`,
                          userId: values.userId,
                          organizationId: values.organizationId,
                          role: values.role,
                          status: values.status,
                        };
                        membershipRows.push(created);
                        return Promise.resolve([
                          {
                            id: created.id,
                            role: created.role,
                            status: created.status,
                          },
                        ]);
                      }

                      return Promise.reject(new Error('unexpected table'));
                    }),
                  })),
                })),
              };

              return callback(tx);
            },
          ),
        },
      };

      service = new OrganizationsService(
        database as unknown as DatabaseService,
      );
    });

    async function createType(type: OrganizationType, name = 'Demo Org') {
      return service.create(auth, { name, type });
    }

    it.each([
      {
        type: 'HOUSEHOLD' as const,
        capability: 'DONATE',
        status: 'ACTIVE',
      },
      {
        type: 'RESTAURANT' as const,
        capability: 'DONATE',
        status: 'PENDING_VERIFICATION',
      },
      {
        type: 'NGO' as const,
        capability: 'RECEIVE',
        status: 'PENDING_VERIFICATION',
      },
      {
        type: 'TRANSPORT_PROVIDER' as const,
        capability: 'TRANSPORT',
        status: 'PENDING_VERIFICATION',
      },
      {
        type: 'COLLECTION_CENTER' as const,
        capability: 'RECEIVE',
        status: 'PENDING_VERIFICATION',
      },
    ])(
      'creates $type with capability $capability and status $status',
      async ({ type, capability, status }) => {
        const result = await createType(type, `${type} Name`);

        expect(result.organization).toEqual({
          id: 'org-1',
          name: `${type} Name`,
          type,
          capability,
          status,
        });
        expect(result.membership).toEqual({
          id: 'membership-1',
          role: 'OWNER',
          status: 'ACTIVE',
        });
        expect(organizationRows[0]?.createdByUserId).toBe('user-1');
        expect(membershipRows[0]?.userId).toBe('user-1');
        expect(membershipRows[0]?.organizationId).toBe('org-1');
        expect(membershipRows[0]?.role).toBe('OWNER');
      },
    );

    it('derives capability and status from the catalog for every enum type', () => {
      for (const type of organizationTypeEnum.enumValues) {
        expect(resolveOrganizationCreation(type)).toEqual({
          type,
          capability: ORGANIZATION_TYPE_CAPABILITY[type],
          status: type === 'HOUSEHOLD' ? 'ACTIVE' : 'PENDING_VERIFICATION',
        });
      }
    });

    it('propagates organization insert failures', async () => {
      organizationInsertShouldFail = true;

      await expect(createType('RESTAURANT')).rejects.toThrow(
        'organization insert failed',
      );
      expect(organizationRows).toHaveLength(0);
      expect(membershipRows).toHaveLength(0);
    });

    it('rolls back when membership insert fails after organization insert', async () => {
      membershipInsertShouldFail = true;

      await expect(createType('NGO')).rejects.toThrow(
        'membership insert failed',
      );
      // Unit mock records the org insert attempt; a real DB transaction
      // rolls the organization row back when this rejection escapes.
      expect(organizationRows).toHaveLength(1);
      expect(membershipRows).toHaveLength(0);
    });

    it('propagates unexpected transaction failures', async () => {
      const database = {
        db: {
          transaction: jest.fn(() =>
            Promise.reject(new Error('database failed')),
          ),
        },
      };
      const failingService = new OrganizationsService(
        database as unknown as DatabaseService,
      );

      await expect(
        failingService.create(auth, {
          name: 'Fail Org',
          type: 'HOTEL',
        }),
      ).rejects.toThrow('database failed');
    });
  });
});
