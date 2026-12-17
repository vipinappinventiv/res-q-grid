import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SQL } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import { SEARCH_COORDINATES_REQUIRED_MESSAGE } from '../../../constants/messages.constants';
import { ORGANIZATION_SEARCH_RANKING_VERSION } from '../../../constants/organization-search.constants';
import type { DatabaseService } from '../../../database/database.service';
import {
  decodeOrganizationSearchCursor,
  encodeOrganizationSearchCursor,
  hashOrganizationSearchIntent,
} from './organization-search-cursor';
import { OrganizationSearchService } from './organization-search.service';
import { parseOrganizationSearchQuery } from './parse-organization-search-query';
import { roundRankScore } from './organization-search-ranking';

const CURSOR_SECRET = 'test-only-search-cursor-hmac-secret!!';

function configService(): ConfigService<AppConfig, true> {
  return {
    get: (key: keyof AppConfig) => {
      if (key === 'SEARCH_CURSOR_HMAC_SECRET') {
        return CURSOR_SECRET;
      }
      throw new Error(`Unexpected config key ${String(key)}`);
    },
  } as unknown as ConfigService<AppConfig, true>;
}

function searchRow(overrides: Record<string, unknown> = {}) {
  return {
    organization_id: '11111111-1111-1111-1111-111111111111',
    organization_name: 'Helping Hands Foundation',
    organization_type: 'NGO',
    organization_capability: 'RECEIVE',
    approved_at: new Date('2026-01-01T00:00:00.000Z'),
    matched_location_id: '22222222-2222-2222-2222-222222222222',
    matched_city: 'Noida',
    matched_state: 'Uttar Pradesh',
    matched_country: 'IN',
    distance_meters: 2400,
    rank_score: 1250.5,
    ...overrides,
  };
}

describe('OrganizationSearchService', () => {
  let execute: jest.Mock;
  let membershipWhere: jest.Mock;
  let service: OrganizationSearchService;

  beforeEach(() => {
    execute = jest.fn();
    membershipWhere = jest.fn().mockResolvedValue([]);

    const database = {
      db: {
        execute,
        select: jest.fn(() => ({
          from: jest.fn(() => ({
            where: membershipWhere,
          })),
        })),
      },
    } as unknown as DatabaseService;

    service = new OrganizationSearchService(database, configService());
  });

  it('requires coordinates when there is no text intent', async () => {
    await expect(
      service.search({ viewerUserId: 'user-1', q: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.search({ viewerUserId: 'user-1', q: null }),
    ).rejects.toThrow(SEARCH_COORDINATES_REQUIRED_MESSAGE);

    expect(execute).not.toHaveBeenCalled();
  });

  it('requires coordinates when nearbyIntent is set without coordinates', async () => {
    await expect(
      service.search({ viewerUserId: 'user-1', q: 'Hotel near me' }),
    ).rejects.toThrow(SEARCH_COORDINATES_REQUIRED_MESSAGE);

    expect(execute).not.toHaveBeenCalled();
  });

  it('maps SQL rows including null matched locations and distances', async () => {
    execute.mockResolvedValue([
      searchRow({
        matched_location_id: null,
        matched_city: null,
        matched_state: null,
        matched_country: null,
        distance_meters: null,
        rank_score: '1000.000000',
      }),
    ]);

    const result = await service.search({
      viewerUserId: 'user-1',
      q: 'Helping Hands Foundation',
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      organizationId: '11111111-1111-1111-1111-111111111111',
      name: 'Helping Hands Foundation',
      verificationBadge: 'VERIFIED',
      matchedLocation: null,
      distanceMeters: null,
      rankScore: 1000,
      viewerRelationship: 'NO_RELATIONSHIP',
    });
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it('maps null approved_at to UNVERIFIED', async () => {
    execute.mockResolvedValue([searchRow({ approved_at: null })]);

    const result = await service.search({
      viewerUserId: 'user-1',
      q: 'NGO',
    });

    expect(result.items[0]?.verificationBadge).toBe('UNVERIFIED');
  });

  it('searchForApi strips internal fields and wraps pagination', async () => {
    execute.mockResolvedValue([
      searchRow(),
      searchRow({
        organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        rank_score: 800,
      }),
    ]);

    const result = await service.searchForApi({
      viewerUserId: 'user-1',
      q: 'NGO',
      limit: 1,
    });

    expect(result).toEqual({
      items: [
        {
          organizationId: '11111111-1111-1111-1111-111111111111',
          name: 'Helping Hands Foundation',
          organizationType: 'NGO',
          capability: 'RECEIVE',
          verificationBadge: 'VERIFIED',
          matchedLocation: {
            locationId: '22222222-2222-2222-2222-222222222222',
            city: 'Noida',
            state: 'Uttar Pradesh',
            country: 'IN',
          },
          distanceMeters: 2400,
          viewerRelationship: 'NO_RELATIONSHIP',
        },
      ],
      pagination: {
        limit: 1,
        hasMore: true,
        nextCursor: expect.any(String),
      },
    });
    expect(result.items[0]).not.toHaveProperty('rankScore');
  });

  it('batches membership lookups and marks MEMBER relationships', async () => {
    execute.mockResolvedValue([
      searchRow({ organization_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }),
      searchRow({
        organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        organization_name: 'Other NGO',
        rank_score: 200,
      }),
    ]);
    membershipWhere.mockResolvedValue([
      { organizationId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' },
    ]);

    const result = await service.search({
      viewerUserId: 'user-1',
      q: 'NGO',
      limit: 20,
    });

    expect(membershipWhere).toHaveBeenCalledTimes(1);
    expect(result.items[0]?.viewerRelationship).toBe('NO_RELATIONSHIP');
    expect(result.items[1]?.viewerRelationship).toBe('MEMBER');
  });

  it('paginates with limit+1 and encodes cursor from SQL-rounded score', async () => {
    const rounded = roundRankScore(900.123456789);
    execute.mockResolvedValue([
      searchRow({
        organization_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        rank_score: rounded,
      }),
      searchRow({
        organization_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        rank_score: 800,
      }),
      searchRow({
        organization_id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        rank_score: 700,
      }),
    ]);

    const result = await service.search({
      viewerUserId: 'user-1',
      q: 'NGO',
      limit: 2,
    });

    expect(result.items).toHaveLength(2);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toEqual(expect.any(String));

    const intent = parseOrganizationSearchQuery('NGO');
    const intentHash = hashOrganizationSearchIntent({
      intent,
      latitude: null,
      longitude: null,
    });
    const decoded = decodeOrganizationSearchCursor({
      cursor: result.nextCursor!,
      expectedIntentHash: intentHash,
      hmacSecret: CURSOR_SECRET,
    });

    // Cursor encodes the last item on the page (2nd of limit 2).
    expect(decoded.rankScore).toBe(800);
    expect(decoded.organizationId).toBe('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
    expect(decoded.v).toBe(ORGANIZATION_SEARCH_RANKING_VERSION);
    expect(result.items[0]?.rankScore).toBe(rounded);
  });

  it('rejects cursors whose intent hash does not match the current query', async () => {
    const foreignIntent = parseOrganizationSearchQuery('Hotel Delhi');
    const foreignHash = hashOrganizationSearchIntent({
      intent: foreignIntent,
      latitude: null,
      longitude: null,
    });
    const cursor = encodeOrganizationSearchCursor({
      intentHash: foreignHash,
      rankScore: 10,
      organizationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      hmacSecret: CURSOR_SECRET,
    });

    await expect(
      service.search({
        viewerUserId: 'user-1',
        q: 'NGO Noida',
        cursor,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(execute).not.toHaveBeenCalled();
  });

  it('passes cursor score and organization id into the SQL builder path', async () => {
    const intent = parseOrganizationSearchQuery('NGO');
    const intentHash = hashOrganizationSearchIntent({
      intent,
      latitude: 28.53551,
      longitude: 77.39101,
    });
    const cursor = encodeOrganizationSearchCursor({
      intentHash,
      rankScore: 500.5,
      organizationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      hmacSecret: CURSOR_SECRET,
    });

    execute.mockResolvedValue([]);

    await service.search({
      viewerUserId: 'user-1',
      q: 'NGO',
      latitude: 28.53551,
      longitude: 77.39101,
      cursor,
      limit: 10,
    });

    expect(execute).toHaveBeenCalledTimes(1);
    const executeCalls = execute.mock.calls as Array<[SQL]>;
    const sqlQuery = executeCalls[0]?.[0];
    expect(sqlQuery).toBeDefined();
    const rendered = sqlQuery.toQuery({
      escapeName: (name: string) => `"${name}"`,
      escapeParam: (index: number) => `$${index}`,
    });

    expect(rendered.sql).toContain('rank_score <');
    expect(rendered.sql).toContain('organization_id >');
    expect(rendered.params).toContain(500.5);
    expect(rendered.params).toContain('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
    expect(rendered.params).toContain(11); // limit+1
  });

  it('supports nearby-only search when coordinates are provided', async () => {
    execute.mockResolvedValue([
      searchRow({
        distance_meters: 1500,
        rank_score: 120,
      }),
    ]);

    const result = await service.search({
      viewerUserId: 'user-1',
      latitude: 28.61,
      longitude: 77.2,
    });

    expect(result.items[0]?.distanceMeters).toBe(1500);
    expect(result.intent.nameKeywords).toBe('');
    expect(execute).toHaveBeenCalled();
  });

  it('does not query memberships when the page is empty', async () => {
    execute.mockResolvedValue([]);

    const result = await service.search({
      viewerUserId: 'user-1',
      q: 'Unknown Org Name',
    });

    expect(result.items).toEqual([]);
    expect(membershipWhere).not.toHaveBeenCalled();
  });
});
