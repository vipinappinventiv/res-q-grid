import {
  ORGANIZATION_SEARCH_GEO_MAX_RING_METERS,
  ORGANIZATION_SEARCH_RANKING_VERSION,
} from '../../../constants/organization-search.constants';
import { ORGANIZATION_SEARCH_RANK_WEIGHTS_V1 } from './organization-search-ranking';
import {
  ORGANIZATION_SEARCH_NAME_SIMILARITY_THRESHOLD,
  buildOrganizationSearchSql,
} from './organization-search-sql';

function renderSql(params: Parameters<typeof buildOrganizationSearchSql>[0]): {
  sql: string;
  params: unknown[];
} {
  return buildOrganizationSearchSql(params).toQuery({
    escapeName: (name) => `"${name}"`,
    escapeParam: (index) => `$${index}`,
  });
}

const baseParams = {
  nameKeywords: null as string | null,
  organizationTypes: [] as Array<
    'NGO' | 'RESTAURANT' | 'HOTEL' | 'TRANSPORT_PROVIDER'
  >,
  capability: null as 'DONATE' | 'RECEIVE' | 'TRANSPORT' | null,
  capabilityExplicit: false,
  city: null as string | null,
  state: null as string | null,
  nearbyIntent: false,
  latitude: null as number | null,
  longitude: null as number | null,
  fetchLimit: 21,
  cursorRankScore: null as number | null,
  cursorOrganizationId: null as string | null,
};

describe('buildOrganizationSearchSql', () => {
  it('documents ranking version 2 with SQL similarity authority', () => {
    expect(ORGANIZATION_SEARCH_RANKING_VERSION).toBe(2);
  });

  it('includes SQL ranking weights and similarity for name signals', () => {
    const { sql: text, params } = renderSql({
      ...baseParams,
      nameKeywords: 'helping hands',
    });

    expect(text).toContain('similarity(');
    expect(text).toContain('starts_with(');
    expect(text).toContain('ROUND(');
    expect(text).toContain('exp(');
    expect(params).toContain('helping hands');
    expect(params).toContain(ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.nameExact);
    expect(params).toContain(ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.namePrefix);
    expect(params).toContain(ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.nameFuzzyMax);
    expect(params).toContain(ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.distanceMax);
    expect(params).toContain(ORGANIZATION_SEARCH_NAME_SIMILARITY_THRESHOLD);
  });

  it('includes type, capability, city and state ranking signals', () => {
    const { params } = renderSql({
      ...baseParams,
      organizationTypes: ['NGO'],
      capability: 'RECEIVE',
      capabilityExplicit: false,
      city: 'Noida',
      state: 'Uttar Pradesh',
    });

    expect(params).toContain(ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.typeMatch);
    expect(params).toContain(
      ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.capabilityMatch,
    );
    expect(params).toContain(ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.cityMatch);
    expect(params).toContain(ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.stateMatch);
    expect(params).toContain('NGO');
    expect(params).toContain('RECEIVE');
    expect(params).toContain('Noida');
    expect(params).toContain('Uttar Pradesh');
  });

  it('uses PostGIS ST_DWithin and ST_Distance with the max ring for nearby', () => {
    const { sql: text, params } = renderSql({
      ...baseParams,
      latitude: 28.53551,
      longitude: 77.39101,
    });

    expect(text).toContain('ST_DWithin(');
    expect(text).toContain('ST_Distance(');
    expect(text).toContain('ST_MakePoint(');
    expect(text).toContain("status = 'ACTIVE'");
    expect(text).toContain("type <> 'HOUSEHOLD'");
    expect(params).toContain(ORGANIZATION_SEARCH_GEO_MAX_RING_METERS);
    expect(params).toContain(28.53551);
    expect(params).toContain(77.39101);
  });

  it('collapses locations with city priority then nearest then primary', () => {
    const { sql: text } = renderSql({
      ...baseParams,
      nameKeywords: 'ngo trust',
      city: 'Delhi',
      latitude: 28.6,
      longitude: 77.2,
    });

    expect(text).toContain('ROW_NUMBER()');
    expect(text).toContain('PARTITION BY');
    expect(text).toContain('distance_meters ASC NULLS LAST');
    expect(text).toContain('is_primary DESC');
  });

  it('keeps name matches outside the ring when nearbyIntent is false', () => {
    const { sql: text, params } = renderSql({
      ...baseParams,
      nameKeywords: 'helping hands',
      nearbyIntent: false,
      latitude: 28.5,
      longitude: 77.4,
    });

    expect(text).toMatch(/starts_with\(lower\(d\.name\)/);
    expect(text).toContain('similarity(lower(d.name)');
    // Soft coords: nearby hard-filter flag is false.
    expect(params).toContain(false);
  });

  it('requires ST_DWithin when nearbyIntent is true with coordinates', () => {
    const { sql: text, params } = renderSql({
      ...baseParams,
      organizationTypes: ['HOTEL'],
      capability: 'DONATE',
      nearbyIntent: true,
      latitude: 19.076,
      longitude: 72.8777,
    });

    expect(text).toContain('ST_DWithin(');
    expect(params).toContain(true);
    expect(params).toContain(ORGANIZATION_SEARCH_GEO_MAX_RING_METERS);
  });

  it('requires an ACTIVE matching city location (hard AND, not type-only OR)', () => {
    const { sql: text, params } = renderSql({
      ...baseParams,
      organizationTypes: ['NGO'],
      capability: 'RECEIVE',
      capabilityExplicit: false,
      city: 'Delhi',
      state: 'Delhi',
    });

    expect(text).toContain('lower(loc_city.city)');
    expect(params).toContain('Delhi');
    // City hard-filter uses AND with content predicates (NOT ... OR city alone as candidate).
    expect(text).toMatch(/NOT .*::boolean\s*\n\s*OR/s);
  });

  it('does not use inferred capability as an eligibility OR path', () => {
    const { sql: text, params } = renderSql({
      ...baseParams,
      organizationTypes: ['NGO'],
      capability: 'RECEIVE',
      capabilityExplicit: false,
    });

    // Type is a hard AND; inferred capability is ranking-only (false explicit flag).
    expect(params).toContain(false);
    expect(text).toContain('d.type = ANY(');
  });

  it('uses explicit capability as a hard eligibility AND', () => {
    const { sql: text, params } = renderSql({
      ...baseParams,
      capability: 'RECEIVE',
      capabilityExplicit: true,
    });

    expect(params).toContain(true);
    expect(params).toContain('RECEIVE');
    expect(text).toContain('d.capability =');
  });

  it('applies mixed-direction keyset and limit+1 fetch', () => {
    const { sql: text, params } = renderSql({
      ...baseParams,
      nameKeywords: 'hands',
      fetchLimit: 21,
      cursorRankScore: 900.123456,
      cursorOrganizationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    });

    expect(text).toContain('rank_score <');
    expect(text).toContain('organization_id >');
    expect(text).toContain(
      'ORDER BY scored.rank_score DESC, scored.organization_id ASC',
    );
    expect(params).toContain(21);
    expect(params).toContain(900.123456);
    expect(params).toContain('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  });

  it('parameterizes hostile name input (SQL injection resistance)', () => {
    const hostile = "'; DROP TABLE organizations; --";
    const { sql: text, params } = renderSql({
      ...baseParams,
      nameKeywords: hostile,
    });

    expect(text).not.toContain('DROP TABLE');
    expect(params).toContain(hostile);
  });

  it('filters only ACTIVE locations and excludes HOUSEHOLD', () => {
    const { sql: text } = renderSql({
      ...baseParams,
      organizationTypes: ['NGO'],
    });

    expect(text).toContain("l.status = 'ACTIVE'");
    expect(text).toContain("o.status = 'ACTIVE'");
    expect(text).toContain("o.type <> 'HOUSEHOLD'");
  });
});
