import { parseOrganizationSearchQuery } from './parse-organization-search-query';
import {
  ORGANIZATION_SEARCH_RANK_WEIGHTS_V1,
  compareOrganizationSearchRank,
  computeOrganizationSearchRankScore,
  nameSimilarity,
  roundRankScore,
} from './organization-search-ranking';

describe('organization-search-ranking', () => {
  const baseOrg = {
    organizationId: '11111111-1111-1111-1111-111111111111',
    organizationName: 'Helping Hands Foundation',
    organizationType: 'NGO' as const,
    capability: 'RECEIVE' as const,
    matchedCity: 'Noida' as string | null,
    matchedState: 'Uttar Pradesh' as string | null,
    distanceMeters: null as number | null,
  };

  it('scores exact name highest among name signals', () => {
    const intent = parseOrganizationSearchQuery('Helping Hands Foundation');
    const exact = computeOrganizationSearchRankScore({
      ...baseOrg,
      intent,
    });
    const prefix = computeOrganizationSearchRankScore({
      ...baseOrg,
      organizationName: 'Helping Hands Foundation Trust',
      intent: parseOrganizationSearchQuery('Helping Hands'),
    });
    const fuzzy = computeOrganizationSearchRankScore({
      ...baseOrg,
      intent: parseOrganizationSearchQuery('Helpping Hands Foundation'),
    });

    expect(exact.rankScore).toBe(ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.nameExact);
    expect(prefix.rankScore).toBe(
      ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.namePrefix,
    );
    expect(fuzzy.rankScore).toBeGreaterThan(0);
    expect(fuzzy.rankScore).toBeLessThan(
      ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.nameExact,
    );
    expect(exact.rankScore).toBeGreaterThan(prefix.rankScore);
    expect(prefix.rankScore).toBeGreaterThan(fuzzy.rankScore);
  });

  it('adds type, capability, and city weights deterministically', () => {
    const intent = parseOrganizationSearchQuery('NGO Noida');
    const scored = computeOrganizationSearchRankScore({
      ...baseOrg,
      organizationName: 'Other Name',
      intent,
    });

    expect(scored.rankScore).toBe(
      roundRankScore(
        ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.typeMatch +
          ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.capabilityMatch +
          ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.cityMatch +
          ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.stateMatch,
      ),
    );
  });

  it('applies continuous distance decay without using ring membership', () => {
    const intent = parseOrganizationSearchQuery('NGO');
    const near = computeOrganizationSearchRankScore({
      ...baseOrg,
      organizationName: 'X',
      distanceMeters: 0,
      intent,
    });
    const far = computeOrganizationSearchRankScore({
      ...baseOrg,
      organizationName: 'X',
      distanceMeters: 10_000,
      intent,
    });

    expect(near.rankScore).toBeGreaterThan(far.rankScore);
    expect(near.rankScore).toBe(
      roundRankScore(
        ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.typeMatch +
          ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.capabilityMatch +
          ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.distanceMax,
      ),
    );
  });

  it('is deterministic across repeated calls', () => {
    const intent = parseOrganizationSearchQuery('Helpping Hands');
    const input = {
      ...baseOrg,
      distanceMeters: 2400,
      intent,
    };

    expect(computeOrganizationSearchRankScore(input)).toEqual(
      computeOrganizationSearchRankScore(input),
    );
  });

  it('orders by rankScore desc then organizationId asc', () => {
    const left = {
      rankScore: 10,
      organizationId: 'b',
    };
    const right = {
      rankScore: 10,
      organizationId: 'a',
    };

    expect(compareOrganizationSearchRank(left, right)).toBeGreaterThan(0);
    expect(
      compareOrganizationSearchRank(
        { rankScore: 11, organizationId: 'z' },
        { rankScore: 10, organizationId: 'a' },
      ),
    ).toBeLessThan(0);
  });

  it('computes bounded name similarity', () => {
    expect(nameSimilarity('abc', 'abc')).toBe(1);
    expect(nameSimilarity('helping', 'helpping')).toBeGreaterThan(0.5);
    expect(nameSimilarity('', 'x')).toBe(0);
  });
});
