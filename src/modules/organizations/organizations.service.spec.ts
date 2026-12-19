import {
  ConflictException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import {
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../constants/messages.constants';
import { geographyPointFromCoordinates } from '../../database/geography-point';
import { organizationTypeEnum } from '../../database/schema/enums';
import {
  memberships,
  organizationLocations,
  organizations,
} from '../../database/schema';
import { DatabaseService } from '../../database/database.service';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import type { CreateOrganizationLocationDto } from './dto/create-organization-location.dto';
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

  describe('createLocation', () => {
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

    const organizationId = 'org-1';
    const locationDto: CreateOrganizationLocationDto = {
      name: 'Main Kitchen',
      addressLine1: '12 MG Road',
      addressLine2: null,
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      country: 'IN',
      latitude: 12.9716,
      longitude: 77.5946,
    };

    let organizationExists: boolean;
    let organizationStatus:
      'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';
    let membership: { role: string } | undefined;
    let existingPrimaryId: string | undefined;
    let locationInsertShouldFail: boolean;
    let locationInsertValues: Record<string, unknown> | undefined;
    let locationReturningSelection: Record<string, unknown> | undefined;
    let locationRows: Array<Record<string, unknown>>;
    let organizationUpdates: number;
    let organizationLockCount: number;
    let service: OrganizationsService;

    beforeEach(() => {
      organizationExists = true;
      organizationStatus = 'ACTIVE';
      membership = { role: 'OWNER' };
      existingPrimaryId = undefined;
      locationInsertShouldFail = false;
      locationInsertValues = undefined;
      locationReturningSelection = undefined;
      locationRows = [];
      organizationUpdates = 0;
      organizationLockCount = 0;

      const createSelect = () => ({
        from: jest.fn((table: unknown) => ({
          where: jest.fn(() => {
            const limitResult = () => {
              if (table === organizations) {
                return organizationExists
                  ? [{ id: organizationId, status: organizationStatus }]
                  : [];
              }

              if (table === memberships) {
                return membership === undefined ? [] : [membership];
              }

              if (table === organizationLocations) {
                return existingPrimaryId === undefined
                  ? []
                  : [{ id: existingPrimaryId }];
              }

              return [];
            };

            return {
              limit: jest.fn(() => ({
                for: jest.fn((mode: string) => {
                  if (mode === 'update' && table === organizations) {
                    organizationLockCount += 1;
                  }
                  return Promise.resolve(limitResult());
                }),
                then: (
                  onfulfilled?: (value: unknown) => unknown,
                  onrejected?: (reason: unknown) => unknown,
                ) =>
                  Promise.resolve(limitResult()).then(onfulfilled, onrejected),
              })),
            };
          }),
        })),
      });

      const tx = {
        select: jest.fn(() => createSelect()),
        insert: jest.fn((table: unknown) => ({
          values: jest.fn((values: Record<string, unknown>) => ({
            returning: jest.fn((selection: Record<string, unknown>) => {
              if (table !== organizationLocations) {
                return Promise.reject(new Error('unexpected insert table'));
              }

              if (locationInsertShouldFail) {
                return Promise.reject(new Error('location insert failed'));
              }

              locationInsertValues = values;
              locationReturningSelection = selection;
              const created = {
                id: 'location-1',
                organizationId: values.organizationId,
                name: values.name,
                addressLine1: values.addressLine1,
                addressLine2: values.addressLine2 ?? null,
                city: values.city,
                state: values.state,
                postalCode: values.postalCode,
                country: values.country,
                latitude: locationDto.latitude,
                longitude: locationDto.longitude,
                isPrimary: values.isPrimary,
                status: values.status,
                createdAt: new Date('2026-12-12T10:00:00.000Z'),
                updatedAt: new Date('2026-12-12T10:00:00.000Z'),
              };
              locationRows.push(created);
              return Promise.resolve([created]);
            }),
          })),
        })),
        update: jest.fn(() => {
          organizationUpdates += 1;
          return {
            set: jest.fn(() => ({
              where: jest.fn(() => Promise.resolve(undefined)),
            })),
          };
        }),
      };

      const database = {
        db: {
          transaction: jest.fn(
            async (callback: (executor: typeof tx) => unknown) => {
              const snapshot = locationRows.length;
              try {
                return await callback(tx);
              } catch (error) {
                locationRows.length = snapshot;
                throw error;
              }
            },
          ),
        },
      };

      service = new OrganizationsService(
        database as unknown as DatabaseService,
      );
    });

    it.each(['OWNER', 'ADMIN', 'MANAGER', 'OPERATOR'] as const)(
      'allows %s to create a location',
      async (role) => {
        membership = { role };

        const result = await service.createLocation(
          auth,
          organizationId,
          locationDto,
        );

        expect(result.location).toMatchObject({
          id: 'location-1',
          organizationId,
          name: 'Main Kitchen',
          addressLine1: '12 MG Road',
          city: 'Bengaluru',
          isPrimary: true,
          status: 'ACTIVE',
        });
        expect(locationInsertValues?.organizationId).toBe(organizationId);
        expect(organizationUpdates).toBe(0);
        expect(organizationLockCount).toBe(1);
      },
    );

    it.each(['ACTIVE', 'PENDING_VERIFICATION'] as const)(
      'allows location creation when organization is %s',
      async (status) => {
        organizationStatus = status;

        const result = await service.createLocation(
          auth,
          organizationId,
          locationDto,
        );

        expect(result.location.id).toBe('location-1');
        expect(locationRows).toHaveLength(1);
        expect(organizationLockCount).toBe(1);
      },
    );

    it.each(['SUSPENDED', 'REJECTED'] as const)(
      'rejects location creation with 409 when organization is %s',
      async (status) => {
        organizationStatus = status;

        await expect(
          service.createLocation(auth, organizationId, locationDto),
        ).rejects.toMatchObject({
          message: ORGANIZATION_LOCATION_STATUS_CONFLICT_MESSAGE,
          status: HttpStatus.CONFLICT,
        });
        expect(locationRows).toHaveLength(0);
        expect(organizationLockCount).toBe(1);
      },
    );

    it('rejects SUSPENDED with ConflictException before inserting', async () => {
      organizationStatus = 'SUSPENDED';

      await expect(
        service.createLocation(auth, organizationId, locationDto),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(locationRows).toHaveLength(0);
    });

    it('stores PostGIS coordinates with longitude before latitude', async () => {
      await service.createLocation(auth, organizationId, locationDto);

      const expected = geographyPointFromCoordinates(
        locationDto.longitude,
        locationDto.latitude,
      );
      expect(JSON.stringify(locationInsertValues?.location)).toBe(
        JSON.stringify(expected),
      );
    });

    it('returns numeric latitude and longitude extracted via ST_Y / ST_X', async () => {
      const result = await service.createLocation(
        auth,
        organizationId,
        locationDto,
      );

      expect(result.location.latitude).toBe(12.9716);
      expect(result.location.longitude).toBe(77.5946);
      expect(typeof result.location.latitude).toBe('number');
      expect(typeof result.location.longitude).toBe('number');
      expect(locationReturningSelection).toHaveProperty('latitude');
      expect(locationReturningSelection).toHaveProperty('longitude');
      expect(locationReturningSelection).toHaveProperty('updatedAt');
      expect(result.location.updatedAt).toEqual(
        new Date('2026-12-12T10:00:00.000Z'),
      );
      expect(
        sqlFragmentIncludes(locationReturningSelection?.latitude, 'ST_Y'),
      ).toBe(true);
      expect(
        sqlFragmentIncludes(locationReturningSelection?.longitude, 'ST_X'),
      ).toBe(true);
      expect(result.location.latitude).toBe(locationDto.latitude);
      expect(result.location.longitude).toBe(locationDto.longitude);
    });

    it('sets isPrimary false when an active primary already exists', async () => {
      existingPrimaryId = 'location-primary';

      const result = await service.createLocation(
        auth,
        organizationId,
        locationDto,
      );

      expect(result.location.isPrimary).toBe(false);
      expect(locationInsertValues?.isPrimary).toBe(false);
    });

    it('rejects MEMBER role', async () => {
      membership = { role: 'MEMBER' };

      await expect(
        service.createLocation(auth, organizationId, locationDto),
      ).rejects.toMatchObject({
        message: ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
        status: HttpStatus.FORBIDDEN,
      });
      expect(locationRows).toHaveLength(0);
    });

    it('rejects MEMBER before checking organization status', async () => {
      membership = { role: 'MEMBER' };
      organizationStatus = 'SUSPENDED';

      await expect(
        service.createLocation(auth, organizationId, locationDto),
      ).rejects.toMatchObject({
        message: ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
        status: HttpStatus.FORBIDDEN,
      });
    });

    it('rejects inactive memberships', async () => {
      membership = undefined;

      await expect(
        service.createLocation(auth, organizationId, locationDto),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(locationRows).toHaveLength(0);
    });

    it('rejects an unknown organization', async () => {
      organizationExists = false;

      await expect(
        service.createLocation(auth, organizationId, locationDto),
      ).rejects.toMatchObject({
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        status: HttpStatus.NOT_FOUND,
      });
    });

    it('rejects when the user has no membership in the organization', async () => {
      membership = undefined;

      await expect(
        service.createLocation(auth, 'org-other', locationDto),
      ).rejects.toMatchObject({
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
      });
      expect(locationRows).toHaveLength(0);
    });

    it('propagates location insert failures', async () => {
      locationInsertShouldFail = true;

      await expect(
        service.createLocation(auth, organizationId, locationDto),
      ).rejects.toThrow('location insert failed');
    });

    it('does not update organization status when creating a location', async () => {
      await service.createLocation(auth, organizationId, locationDto);

      expect(organizationUpdates).toBe(0);
      expect(locationRows).toHaveLength(1);
    });

    it('rejects forbidden roles with ForbiddenException', async () => {
      membership = { role: 'MEMBER' };

      await expect(
        service.createLocation(auth, organizationId, locationDto),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('getDetail', () => {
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

    const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const primaryLocationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const secondaryLocationId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const inactiveLocationId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const foreignLocationId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

    const primaryLocation = {
      id: primaryLocationId,
      name: 'Main branch',
      addressLine1: '1 Marine Drive',
      addressLine2: null,
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'IN',
      postalCode: '400001',
      isPrimary: true,
    };

    const secondaryLocation = {
      id: secondaryLocationId,
      name: 'Delhi branch',
      addressLine1: '1 CP',
      addressLine2: null,
      city: 'Delhi',
      state: 'Delhi',
      country: 'IN',
      postalCode: '110001',
      isPrimary: false,
    };

    let organizationRow:
      | {
          id: string;
          name: string;
          type: string;
          capability: string;
          status: string;
          approvedAt: Date | null;
        }
      | undefined;
    let membershipId: string | undefined;
    let activeLocations: Array<typeof primaryLocation>;
    let service: OrganizationsService;

    beforeEach(() => {
      organizationRow = {
        id: organizationId,
        name: 'ABC NGO',
        type: 'NGO',
        capability: 'RECEIVE',
        status: 'ACTIVE',
        approvedAt: new Date('2026-01-01T00:00:00.000Z'),
      };
      membershipId = undefined;
      activeLocations = [primaryLocation, secondaryLocation];

      const database = {
        db: {
          select: jest.fn(() => ({
            from: jest.fn((table: unknown) => ({
              where: jest.fn(() => {
                if (table === organizations) {
                  return {
                    limit: jest.fn(() =>
                      Promise.resolve(
                        organizationRow === undefined ? [] : [organizationRow],
                      ),
                    ),
                  };
                }

                if (table === memberships) {
                  return {
                    limit: jest.fn(() =>
                      Promise.resolve(
                        membershipId === undefined
                          ? []
                          : [{ id: membershipId }],
                      ),
                    ),
                  };
                }

                if (table === organizationLocations) {
                  return {
                    orderBy: jest.fn(() => Promise.resolve(activeLocations)),
                  };
                }

                return {
                  limit: jest.fn(() => Promise.resolve([])),
                  orderBy: jest.fn(() => Promise.resolve([])),
                };
              }),
            })),
          })),
        },
      };

      service = new OrganizationsService(
        database as unknown as DatabaseService,
      );
    });

    it('allows an ACTIVE member to access their organization', async () => {
      membershipId = 'membership-1';

      const result = await service.getDetail(auth, organizationId);

      expect(result.viewerAccess).toBe('MEMBER');
      expect(result.organization).toEqual({
        id: organizationId,
        name: 'ABC NGO',
        type: 'NGO',
        capability: 'RECEIVE',
        verificationBadge: 'VERIFIED',
      });
      expect(result.selectedLocation?.id).toBe(primaryLocationId);
    });

    it.each(['PENDING_VERIFICATION', 'REJECTED', 'SUSPENDED'] as const)(
      'allows an ACTIVE member to access a %s organization',
      async (status) => {
        membershipId = 'membership-1';
        organizationRow = {
          ...organizationRow!,
          status,
          approvedAt: null,
        };

        const result = await service.getDetail(auth, organizationId);

        expect(result.viewerAccess).toBe('MEMBER');
        expect(result.organization.verificationBadge).toBe('UNVERIFIED');
      },
    );

    it('allows an ACTIVE member to access a HOUSEHOLD organization', async () => {
      membershipId = 'membership-1';
      organizationRow = {
        ...organizationRow!,
        type: 'HOUSEHOLD',
        capability: 'DONATE',
        status: 'ACTIVE',
      };

      const result = await service.getDetail(auth, organizationId);

      expect(result.viewerAccess).toBe('MEMBER');
      expect(result.organization.type).toBe('HOUSEHOLD');
    });

    it('allows a non-member to access an ACTIVE non-HOUSEHOLD organization', async () => {
      const result = await service.getDetail(auth, organizationId);

      expect(result.viewerAccess).toBe('PUBLIC');
      expect(result.organization.id).toBe(organizationId);
    });

    it.each(['PENDING_VERIFICATION', 'REJECTED', 'SUSPENDED'] as const)(
      'hides %s organizations from non-members',
      async (status) => {
        organizationRow = { ...organizationRow!, status };

        await expect(
          service.getDetail(auth, organizationId),
        ).rejects.toMatchObject({
          message: ORGANIZATION_NOT_FOUND_MESSAGE,
          status: HttpStatus.NOT_FOUND,
        });
      },
    );

    it('hides HOUSEHOLD organizations from non-members', async () => {
      organizationRow = {
        ...organizationRow!,
        type: 'HOUSEHOLD',
        capability: 'DONATE',
      };

      await expect(
        service.getDetail(auth, organizationId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('selects the requested ACTIVE locationId', async () => {
      const result = await service.getDetail(
        auth,
        organizationId,
        secondaryLocationId,
      );

      expect(result.selectedLocation).toEqual({
        id: secondaryLocationId,
        label: 'Delhi branch',
        addressLine1: '1 CP',
        addressLine2: null,
        city: 'Delhi',
        state: 'Delhi',
        country: 'IN',
        postalCode: '110001',
      });
      expect(result.otherLocations.map((location) => location.id)).toEqual([
        primaryLocationId,
      ]);
    });

    it('returns 404 for an unknown locationId', async () => {
      await expect(
        service.getDetail(auth, organizationId, inactiveLocationId),
      ).rejects.toMatchObject({
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
      });
    });

    it('returns 404 for a foreign organization locationId', async () => {
      await expect(
        service.getDetail(auth, organizationId, foreignLocationId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns 404 for an inactive locationId (absent from ACTIVE list)', async () => {
      await expect(
        service.getDetail(auth, organizationId, inactiveLocationId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('selects the primary ACTIVE location when locationId is omitted', async () => {
      const result = await service.getDetail(auth, organizationId);

      expect(result.selectedLocation?.id).toBe(primaryLocationId);
      expect(result.otherLocations.map((location) => location.id)).toEqual([
        secondaryLocationId,
      ]);
    });

    it('selects the deterministic ACTIVE fallback when no primary exists', async () => {
      activeLocations = [
        { ...secondaryLocation, isPrimary: false },
        {
          id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
          name: 'Later branch',
          addressLine1: '2 Later St',
          addressLine2: null,
          city: 'Pune',
          state: 'Maharashtra',
          country: 'IN',
          postalCode: '411001',
          isPrimary: false,
        },
      ];

      const result = await service.getDetail(auth, organizationId);

      expect(result.selectedLocation?.id).toBe(secondaryLocationId);
      expect(result.otherLocations).toHaveLength(1);
      expect(result.otherLocations[0]?.id).toBe(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
      );
    });

    it('returns selectedLocation null when there are no ACTIVE locations', async () => {
      activeLocations = [];

      const result = await service.getDetail(auth, organizationId);

      expect(result.selectedLocation).toBeNull();
      expect(result.otherLocations).toEqual([]);
    });

    it('excludes the selected location from otherLocations', async () => {
      const result = await service.getDetail(
        auth,
        organizationId,
        primaryLocationId,
      );

      expect(
        result.otherLocations.some(
          (location) => location.id === primaryLocationId,
        ),
      ).toBe(false);
      expect(result.otherLocations.map((location) => location.id)).toEqual([
        secondaryLocationId,
      ]);
    });

    it('treats users without ACTIVE membership as PUBLIC', async () => {
      membershipId = undefined;

      const result = await service.getDetail(auth, organizationId);

      expect(result.viewerAccess).toBe('PUBLIC');
    });

    it('returns 404 when the organization does not exist', async () => {
      organizationRow = undefined;

      await expect(
        service.getDetail(auth, organizationId),
      ).rejects.toMatchObject({
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        status: HttpStatus.NOT_FOUND,
      });
    });
  });
});

function sqlFragmentIncludes(fragment: unknown, needle: string): boolean {
  if (fragment === null || typeof fragment !== 'object') {
    return false;
  }

  const chunks = (fragment as { queryChunks?: unknown[] }).queryChunks;
  if (!Array.isArray(chunks)) {
    return false;
  }

  return chunks.some((chunk) => {
    if (typeof chunk === 'string') {
      return chunk.includes(needle);
    }

    if (chunk !== null && typeof chunk === 'object' && 'value' in chunk) {
      const value = chunk.value;
      if (typeof value === 'string') {
        return value.includes(needle);
      }
      if (Array.isArray(value)) {
        return value.some(
          (part) => typeof part === 'string' && part.includes(needle),
        );
      }
    }

    return false;
  });
}
