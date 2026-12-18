import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import { RATE_LIMIT_METADATA_KEY } from '../../common/rate-limit/rate-limit.constants';
import { RateLimitGuard } from '../../common/rate-limit/rate-limit.guard';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { assertValidRateLimitOptions } from '../../common/rate-limit/rate-limit.utils';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { OrganizationJoinRequestsController } from './organization-join-requests.controller';
import { OrganizationsController } from './organizations.controller';
import {
  CANCEL_JOIN_REQUEST_RATE_LIMIT,
  CREATE_ORGANIZATION_LOCATION_RATE_LIMIT,
  CREATE_ORGANIZATION_RATE_LIMIT,
  DECIDE_JOIN_REQUEST_RATE_LIMIT,
  SEARCH_ORGANIZATIONS_RATE_LIMIT,
  SUBMIT_JOIN_REQUEST_RATE_LIMIT,
} from './organizations.rate-limit';

describe('organization rate-limit policies', () => {
  it('defines valid create organization, location, search, and join-request policies', () => {
    expect(() =>
      assertValidRateLimitOptions(CREATE_ORGANIZATION_RATE_LIMIT),
    ).not.toThrow();
    expect(() =>
      assertValidRateLimitOptions(CREATE_ORGANIZATION_LOCATION_RATE_LIMIT),
    ).not.toThrow();
    expect(() =>
      assertValidRateLimitOptions(SEARCH_ORGANIZATIONS_RATE_LIMIT),
    ).not.toThrow();
    expect(() =>
      assertValidRateLimitOptions(SUBMIT_JOIN_REQUEST_RATE_LIMIT),
    ).not.toThrow();
    expect(() =>
      assertValidRateLimitOptions(DECIDE_JOIN_REQUEST_RATE_LIMIT),
    ).not.toThrow();
    expect(() =>
      assertValidRateLimitOptions(CANCEL_JOIN_REQUEST_RATE_LIMIT),
    ).not.toThrow();
  });

  it('runs SessionAuthGuard before RateLimitGuard on protected mutations and search', () => {
    const create = Object.getOwnPropertyDescriptor(
      OrganizationsController.prototype,
      'create',
    )?.value as ((...args: never[]) => unknown) | undefined;
    const createLocation = Object.getOwnPropertyDescriptor(
      OrganizationsController.prototype,
      'createLocation',
    )?.value as ((...args: never[]) => unknown) | undefined;
    const search = Object.getOwnPropertyDescriptor(
      OrganizationsController.prototype,
      'search',
    )?.value as ((...args: never[]) => unknown) | undefined;

    expect(Reflect.getMetadata(GUARDS_METADATA, create)).toEqual([
      SessionAuthGuard,
      RateLimitGuard,
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, createLocation)).toEqual([
      SessionAuthGuard,
      RateLimitGuard,
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, search)).toEqual([
      SessionAuthGuard,
      RateLimitGuard,
    ]);

    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, create)).toEqual(
      CREATE_ORGANIZATION_RATE_LIMIT,
    );
    expect(
      Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, createLocation),
    ).toEqual(CREATE_ORGANIZATION_LOCATION_RATE_LIMIT);
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, search)).toEqual(
      SEARCH_ORGANIZATIONS_RATE_LIMIT,
    );
  });

  it('does not rate-limit the organization types listing endpoint', () => {
    const listTypes = Object.getOwnPropertyDescriptor(
      OrganizationsController.prototype,
      'listTypes',
    )?.value as ((...args: never[]) => unknown) | undefined;

    expect(
      Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, listTypes),
    ).toBeUndefined();
  });

  it('runs SessionAuthGuard before RateLimitGuard on join-request mutations', () => {
    const submit = Object.getOwnPropertyDescriptor(
      OrganizationJoinRequestsController.prototype,
      'submit',
    )?.value as ((...args: never[]) => unknown) | undefined;
    const decide = Object.getOwnPropertyDescriptor(
      OrganizationJoinRequestsController.prototype,
      'decide',
    )?.value as ((...args: never[]) => unknown) | undefined;
    const cancel = Object.getOwnPropertyDescriptor(
      OrganizationJoinRequestsController.prototype,
      'cancel',
    )?.value as ((...args: never[]) => unknown) | undefined;

    expect(Reflect.getMetadata(GUARDS_METADATA, submit)).toEqual([
      SessionAuthGuard,
      RateLimitGuard,
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, decide)).toEqual([
      SessionAuthGuard,
      RateLimitGuard,
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, cancel)).toEqual([
      SessionAuthGuard,
      RateLimitGuard,
    ]);

    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, submit)).toEqual(
      SUBMIT_JOIN_REQUEST_RATE_LIMIT,
    );
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, decide)).toEqual(
      DECIDE_JOIN_REQUEST_RATE_LIMIT,
    );
    expect(Reflect.getMetadata(RATE_LIMIT_METADATA_KEY, cancel)).toEqual(
      CANCEL_JOIN_REQUEST_RATE_LIMIT,
    );
  });
});

describe('organization RateLimitGuard application', () => {
  let reflector: { getAllAndOverride: jest.Mock };
  let rateLimit: { consume: jest.Mock };
  let guard: RateLimitGuard;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValue(CREATE_ORGANIZATION_RATE_LIMIT),
    };
    rateLimit = {
      consume: jest.fn().mockResolvedValue({ allowed: true }),
    };
    guard = new RateLimitGuard(
      reflector as unknown as Reflector,
      rateLimit as unknown as RateLimitService,
      {
        setContext: jest.fn(),
        error: jest.fn(),
      } as unknown as PinoLogger,
    );
  });

  it('uses authenticated user ID and IP for organization create policies', async () => {
    await expect(
      guard.canActivate(
        createContext({
          ip: '203.0.113.50',
          auth: { userId: 'user-42' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimit.consume).toHaveBeenCalledWith([
      {
        name: 'create-organization-user',
        identity: 'user-42',
        limit: 10,
        windowSeconds: 3600,
      },
      {
        name: 'create-organization-ip',
        identity: '203.0.113.50',
        limit: 20,
        windowSeconds: 3600,
      },
    ]);
  });

  it('uses authenticated user ID for location create policies', async () => {
    reflector.getAllAndOverride.mockReturnValue(
      CREATE_ORGANIZATION_LOCATION_RATE_LIMIT,
    );

    await expect(
      guard.canActivate(
        createContext({
          ip: '203.0.113.50',
          auth: { userId: 'user-99' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimit.consume).toHaveBeenCalledWith([
      {
        name: 'create-organization-location-user',
        identity: 'user-99',
        limit: 10,
        windowSeconds: 3600,
      },
      {
        name: 'create-organization-location-ip',
        identity: '203.0.113.50',
        limit: 20,
        windowSeconds: 3600,
      },
    ]);
  });

  it('uses authenticated user ID and IP for organization search policies', async () => {
    reflector.getAllAndOverride.mockReturnValue(
      SEARCH_ORGANIZATIONS_RATE_LIMIT,
    );

    await expect(
      guard.canActivate(
        createContext({
          ip: '203.0.113.50',
          auth: { userId: 'user-77' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimit.consume).toHaveBeenCalledWith([
      {
        name: 'search-organizations-user',
        identity: 'user-77',
        limit: 60,
        windowSeconds: 900,
      },
      {
        name: 'search-organizations-ip',
        identity: '203.0.113.50',
        limit: 120,
        windowSeconds: 900,
      },
    ]);
  });

  it('rejects unauthenticated AUTH_USER resolution without calling Redis', async () => {
    await expect(
      guard.canActivate(createContext({ ip: '203.0.113.50' })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(rateLimit.consume).not.toHaveBeenCalled();
  });

  function createContext(input: {
    ip?: string;
    auth?: { userId: string };
  }): ExecutionContext {
    return {
      getHandler: () => jest.fn(),
      getClass: () => OrganizationsController,
      switchToHttp: () => ({
        getRequest: () => ({
          ip: input.ip,
          body: {},
          auth: input.auth,
        }),
        getResponse: () => ({
          setHeader: jest.fn(),
        }),
      }),
    } as unknown as ExecutionContext;
  }
});
