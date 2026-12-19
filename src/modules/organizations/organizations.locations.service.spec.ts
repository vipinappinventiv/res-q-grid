import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import {
  ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
  ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
  ORGANIZATION_LOCATION_UPDATE_EMPTY_MESSAGE,
  ORGANIZATION_NOT_FOUND_MESSAGE,
} from '../../constants/messages.constants';
import { geographyPointFromCoordinates } from '../../database/geography-point';
import {
  memberships,
  organizationLocations,
  organizations,
} from '../../database/schema';
import { DatabaseService } from '../../database/database.service';
import type { AuthenticatedSessionContext } from '../auth/session-auth.types';
import { OrganizationsService } from './organizations.service';

describe('OrganizationsService location management', () => {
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
  const locationId = 'location-1';
  const secondaryLocationId = 'location-2';
  const createdAt = new Date('2026-12-12T10:00:00.000Z');
  const laterCreatedAt = new Date('2026-12-13T10:00:00.000Z');

  const primaryLocation = {
    id: locationId,
    organizationId,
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
    status: 'ACTIVE' as const,
    createdAt,
    updatedAt: createdAt,
  };

  const secondaryLocation = {
    ...primaryLocation,
    id: secondaryLocationId,
    name: 'Warehouse',
    isPrimary: false,
    createdAt: laterCreatedAt,
    updatedAt: laterCreatedAt,
  };

  describe('listLocations and getLocation', () => {
    let organizationExists: boolean;
    let membershipExists: boolean;
    let listedLocations: Array<typeof primaryLocation>;
    let detailLocation: typeof primaryLocation | undefined;
    let service: OrganizationsService;

    beforeEach(() => {
      organizationExists = true;
      membershipExists = true;
      listedLocations = [primaryLocation, secondaryLocation];
      detailLocation = primaryLocation;

      const database = {
        db: {
          select: jest.fn(() => ({
            from: jest.fn((table: unknown) => ({
              where: jest.fn(() => {
                if (table === organizations) {
                  return {
                    limit: jest.fn(() =>
                      Promise.resolve(
                        organizationExists ? [{ id: organizationId }] : [],
                      ),
                    ),
                  };
                }
                if (table === memberships) {
                  return {
                    limit: jest.fn(() =>
                      Promise.resolve(
                        membershipExists ? [{ id: 'membership-1' }] : [],
                      ),
                    ),
                  };
                }
                return {
                  orderBy: jest.fn(() => Promise.resolve(listedLocations)),
                  limit: jest.fn(() =>
                    Promise.resolve(
                      detailLocation === undefined ? [] : [detailLocation],
                    ),
                  ),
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

    it('lists ACTIVE locations for an ACTIVE member', async () => {
      const result = await service.listLocations(auth, organizationId);
      expect(result.items.map((item) => item.id)).toEqual([
        locationId,
        secondaryLocationId,
      ]);
    });

    it('returns one ACTIVE location', async () => {
      const result = await service.getLocation(
        auth,
        organizationId,
        locationId,
      );
      expect(result.location).toEqual(primaryLocation);
    });

    it('hides missing organizations and non-members behind 404', async () => {
      organizationExists = false;
      await expect(
        service.listLocations(auth, organizationId),
      ).rejects.toMatchObject({
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
        status: HttpStatus.NOT_FOUND,
      });

      organizationExists = true;
      membershipExists = false;
      await expect(
        service.getLocation(auth, organizationId, locationId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns 404 for a missing, inactive, or foreign location', async () => {
      detailLocation = undefined;
      await expect(
        service.getLocation(auth, organizationId, locationId),
      ).rejects.toMatchObject({
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
      });
    });
  });

  describe('updateLocation and deleteLocation', () => {
    let organizationExists: boolean;
    let organizationStatus:
      'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';
    let membership: { role: string } | undefined;
    let lockedLocation: typeof primaryLocation | undefined;
    let remainingLocations: Array<{ id: string; createdAt: Date }>;
    let updateShouldFail: boolean;
    let promoteShouldFail: boolean;
    let updateValues: Record<string, unknown> | undefined;
    let updateSets: Array<Record<string, unknown>>;
    let organizationLockCount: number;
    let locationLockCount: number;
    let remainingLockCount: number;
    let committedUpdates: number;
    let service: OrganizationsService;

    beforeEach(() => {
      organizationExists = true;
      organizationStatus = 'ACTIVE';
      membership = { role: 'OWNER' };
      lockedLocation = { ...primaryLocation };
      remainingLocations = [
        { id: secondaryLocationId, createdAt: laterCreatedAt },
      ];
      updateShouldFail = false;
      promoteShouldFail = false;
      updateValues = undefined;
      updateSets = [];
      organizationLockCount = 0;
      locationLockCount = 0;
      remainingLockCount = 0;
      committedUpdates = 0;

      const createSelect = () => ({
        from: jest.fn((table: unknown) => ({
          where: jest.fn(() => {
            const locationLimit = () =>
              lockedLocation === undefined ? [] : [lockedLocation];
            const remainingResult = () => remainingLocations;

            return {
              limit: jest.fn(() => ({
                for: jest.fn((mode: string) => {
                  if (mode === 'update' && table === organizations) {
                    organizationLockCount += 1;
                    return Promise.resolve(
                      organizationExists
                        ? [{ id: organizationId, status: organizationStatus }]
                        : [],
                    );
                  }
                  if (mode === 'update' && table === organizationLocations) {
                    locationLockCount += 1;
                    return Promise.resolve(locationLimit());
                  }
                  return Promise.resolve([]);
                }),
                then: (
                  onfulfilled?: (value: unknown) => unknown,
                  onrejected?: (reason: unknown) => unknown,
                ) => {
                  if (table === memberships) {
                    return Promise.resolve(
                      membership === undefined ? [] : [membership],
                    ).then(onfulfilled, onrejected);
                  }
                  return Promise.resolve(locationLimit()).then(
                    onfulfilled,
                    onrejected,
                  );
                },
              })),
              orderBy: jest.fn(() => ({
                for: jest.fn((mode: string) => {
                  if (mode === 'update') {
                    remainingLockCount += 1;
                  }
                  return Promise.resolve(remainingResult());
                }),
              })),
            };
          }),
        })),
      });

      const tx = {
        select: jest.fn(() => createSelect()),
        update: jest.fn(() => ({
          set: jest.fn((values: Record<string, unknown>) => ({
            where: jest.fn(() => ({
              returning: jest.fn(() => {
                if (updateShouldFail) {
                  return Promise.reject(new Error('location update failed'));
                }
                updateValues = values;
                updateSets.push(values);
                committedUpdates += 1;
                const updated = {
                  ...(lockedLocation ?? primaryLocation),
                  ...values,
                  latitude:
                    typeof values.location === 'undefined'
                      ? (lockedLocation ?? primaryLocation).latitude
                      : 13.1,
                  longitude: (lockedLocation ?? primaryLocation).longitude,
                  status:
                    values.status ?? (lockedLocation ?? primaryLocation).status,
                  isPrimary:
                    values.isPrimary ??
                    (lockedLocation ?? primaryLocation).isPrimary,
                };
                return Promise.resolve([updated]);
              }),
              then: (
                onfulfilled?: (value: unknown) => unknown,
                onrejected?: (reason: unknown) => unknown,
              ) => {
                if (promoteShouldFail) {
                  return Promise.reject(
                    new Error('primary promotion failed'),
                  ).then(onfulfilled, onrejected);
                }
                updateSets.push(values);
                committedUpdates += 1;
                return Promise.resolve(undefined).then(onfulfilled, onrejected);
              },
            })),
          })),
        })),
      };

      const database = {
        db: {
          transaction: jest.fn(
            async (callback: (executor: typeof tx) => unknown) => {
              const snapshot = committedUpdates;
              try {
                return await callback(tx);
              } catch (error) {
                committedUpdates = snapshot;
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
      'allows %s to update a location',
      async (role) => {
        membership = { role };

        const result = await service.updateLocation(
          auth,
          organizationId,
          locationId,
          { name: 'Updated Kitchen' },
        );

        expect(result.location.name).toBe('Updated Kitchen');
        expect(updateValues?.updatedAt).toBeInstanceOf(Date);
        expect(organizationLockCount).toBe(1);
        expect(locationLockCount).toBe(1);
      },
    );

    it('rejects MEMBER updates and deletes', async () => {
      membership = { role: 'MEMBER' };

      await expect(
        service.updateLocation(auth, organizationId, locationId, {
          name: 'Nope',
        }),
      ).rejects.toMatchObject({
        message: ORGANIZATION_LOCATION_FORBIDDEN_MESSAGE,
        status: HttpStatus.FORBIDDEN,
      });
      await expect(
        service.deleteLocation(auth, organizationId, locationId),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it.each(['SUSPENDED', 'REJECTED'] as const)(
      'rejects mutations with 409 when organization is %s',
      async (status) => {
        organizationStatus = status;

        await expect(
          service.updateLocation(auth, organizationId, locationId, {
            city: 'Mysuru',
          }),
        ).rejects.toMatchObject({
          message: ORGANIZATION_LOCATION_MUTATION_STATUS_CONFLICT_MESSAGE,
          status: HttpStatus.CONFLICT,
        });
        await expect(
          service.deleteLocation(auth, organizationId, locationId),
        ).rejects.toBeInstanceOf(ConflictException);
      },
    );

    it('allows mutations while the organization is PENDING_VERIFICATION', async () => {
      organizationStatus = 'PENDING_VERIFICATION';

      await expect(
        service.updateLocation(auth, organizationId, locationId, {
          city: 'Mysuru',
        }),
      ).resolves.toMatchObject({
        location: { city: 'Mysuru' },
      });
    });

    it('rejects an empty update payload', async () => {
      await expect(
        service.updateLocation(auth, organizationId, locationId, {}),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.updateLocation(auth, organizationId, locationId, {}),
      ).rejects.toThrow(ORGANIZATION_LOCATION_UPDATE_EMPTY_MESSAGE);
    });

    it('combines a latitude-only change with the existing longitude', async () => {
      await service.updateLocation(auth, organizationId, locationId, {
        latitude: 13.1,
      });

      const expected = geographyPointFromCoordinates(
        primaryLocation.longitude,
        13.1,
      );
      expect(JSON.stringify(updateValues?.location)).toBe(
        JSON.stringify(expected),
      );
    });

    it('combines a longitude-only change with the existing latitude', async () => {
      await service.updateLocation(auth, organizationId, locationId, {
        longitude: 78.1,
      });

      const expected = geographyPointFromCoordinates(
        78.1,
        primaryLocation.latitude,
      );
      expect(JSON.stringify(updateValues?.location)).toBe(
        JSON.stringify(expected),
      );
    });

    it('returns 404 when updating a missing or inactive location', async () => {
      lockedLocation = undefined;

      await expect(
        service.updateLocation(auth, organizationId, locationId, {
          name: 'Missing',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);

      lockedLocation = { ...primaryLocation, status: 'INACTIVE' };
      await expect(
        service.deleteLocation(auth, organizationId, locationId),
      ).rejects.toMatchObject({
        message: ORGANIZATION_NOT_FOUND_MESSAGE,
      });
    });

    it('soft-deletes a non-primary location without promoting another row', async () => {
      lockedLocation = { ...secondaryLocation };

      const result = await service.deleteLocation(
        auth,
        organizationId,
        secondaryLocationId,
      );

      expect(result.location.status).toBe('INACTIVE');
      expect(updateValues).toMatchObject({
        status: 'INACTIVE',
        isPrimary: false,
      });
      expect(updateSets).toHaveLength(1);
      expect(remainingLockCount).toBe(1);
    });

    it('promotes the oldest remaining ACTIVE location when deleting the primary', async () => {
      remainingLocations = [
        {
          id: 'location-newer',
          createdAt: new Date('2026-12-14T10:00:00.000Z'),
        },
        { id: secondaryLocationId, createdAt: laterCreatedAt },
      ];

      const result = await service.deleteLocation(
        auth,
        organizationId,
        locationId,
      );

      expect(result.location.status).toBe('INACTIVE');
      expect(updateSets).toHaveLength(2);
      expect(updateSets[1]).toMatchObject({ isPrimary: true });
    });

    it('rejects deleting the last ACTIVE location', async () => {
      remainingLocations = [];

      await expect(
        service.deleteLocation(auth, organizationId, locationId),
      ).rejects.toMatchObject({
        message: ORGANIZATION_LOCATION_LAST_ACTIVE_CONFLICT_MESSAGE,
        status: HttpStatus.CONFLICT,
      });
      expect(committedUpdates).toBe(0);
    });

    it('rolls back when the location update fails', async () => {
      updateShouldFail = true;

      await expect(
        service.updateLocation(auth, organizationId, locationId, {
          name: 'Broken',
        }),
      ).rejects.toThrow('location update failed');
      expect(committedUpdates).toBe(0);
    });

    it('rolls back primary deletion when replacement promotion fails', async () => {
      promoteShouldFail = true;

      await expect(
        service.deleteLocation(auth, organizationId, locationId),
      ).rejects.toThrow('primary promotion failed');
      expect(committedUpdates).toBe(0);
    });
  });
});
