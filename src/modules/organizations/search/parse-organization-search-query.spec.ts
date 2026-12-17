import { parseOrganizationSearchQuery } from './parse-organization-search-query';

describe('parseOrganizationSearchQuery', () => {
  it('normalizes whitespace and punctuation', () => {
    const intent = parseOrganizationSearchQuery('  NGO,   Noida!! ');

    expect(intent.normalizedQuery).toBe('ngo noida');
    expect(intent.organizationTypes).toEqual(['NGO']);
    expect(intent.city).toBe('Noida');
    expect(intent.state).toBe('Uttar Pradesh');
    expect(intent.nameKeywords).toBe('');
  });

  it('parses a bare organization type', () => {
    const intent = parseOrganizationSearchQuery('NGO');

    expect(intent.organizationTypes).toEqual(['NGO']);
    expect(intent.capability).toBe('RECEIVE');
    expect(intent.capabilityExplicit).toBe(false);
    expect(intent.nameKeywords).toBe('');
    expect(intent.nearbyIntent).toBe(false);
  });

  it('preserves unknown name keywords', () => {
    const intent = parseOrganizationSearchQuery('Helping Hands Foundation');

    expect(intent.organizationTypes).toEqual([]);
    expect(intent.capability).toBeNull();
    expect(intent.capabilityExplicit).toBe(false);
    expect(intent.city).toBeNull();
    expect(intent.nameKeywords).toBe('helping hands foundation');
    expect(intent.nameTokens).toEqual(['helping', 'hands', 'foundation']);
  });

  it('keeps misspelled name tokens for fuzzy search', () => {
    const intent = parseOrganizationSearchQuery('Helpping Hands');

    expect(intent.nameKeywords).toBe('helpping hands');
    expect(intent.organizationTypes).toEqual([]);
  });

  it('parses type plus explicit city', () => {
    const intent = parseOrganizationSearchQuery('NGO Noida');

    expect(intent.organizationTypes).toEqual(['NGO']);
    expect(intent.capability).toBe('RECEIVE');
    expect(intent.city).toBe('Noida');
    expect(intent.nameKeywords).toBe('');
  });

  it('parses restaurant with city', () => {
    const intent = parseOrganizationSearchQuery('Restaurant Delhi');

    expect(intent.organizationTypes).toEqual(['RESTAURANT']);
    expect(intent.capability).toBe('DONATE');
    expect(intent.city).toBe('Delhi');
    expect(intent.state).toBe('Delhi');
  });

  it('maps transport alias to TRANSPORT_PROVIDER', () => {
    const intent = parseOrganizationSearchQuery('Transport Ghaziabad');

    expect(intent.organizationTypes).toEqual(['TRANSPORT_PROVIDER']);
    expect(intent.capability).toBe('TRANSPORT');
    expect(intent.city).toBe('Ghaziabad');
  });

  it('recognizes food donation nearby intent', () => {
    const intent = parseOrganizationSearchQuery('Food donation near me');

    expect(intent.nearbyIntent).toBe(true);
    expect(intent.capability).toBe('DONATE');
    expect(intent.capabilityExplicit).toBe(true);
    expect(intent.organizationTypes).toEqual([]);
    expect(intent.nameKeywords).toBe('');
  });

  it('marks capability inferred from type as not explicit', () => {
    const ngo = parseOrganizationSearchQuery('NGO');
    const restaurant = parseOrganizationSearchQuery('Restaurant');

    expect(ngo.capability).toBe('RECEIVE');
    expect(ngo.capabilityExplicit).toBe(false);
    expect(restaurant.capability).toBe('DONATE');
    expect(restaurant.capabilityExplicit).toBe(false);
  });

  it('marks standalone capability phrases as explicit', () => {
    const intent = parseOrganizationSearchQuery('receive');

    expect(intent.organizationTypes).toEqual([]);
    expect(intent.capability).toBe('RECEIVE');
    expect(intent.capabilityExplicit).toBe(true);
  });

  it('treats independently explicit type and capability as both present', () => {
    const intent = parseOrganizationSearchQuery('NGO receive');

    expect(intent.organizationTypes).toEqual(['NGO']);
    expect(intent.capability).toBe('RECEIVE');
    expect(intent.capabilityExplicit).toBe(true);
  });

  it('recognizes collection center phrase', () => {
    const intent = parseOrganizationSearchQuery('Collection center');

    expect(intent.organizationTypes).toEqual(['COLLECTION_CENTER']);
    expect(intent.capability).toBe('RECEIVE');
  });

  it('recognizes hotel near me', () => {
    const intent = parseOrganizationSearchQuery('Hotel near me');

    expect(intent.organizationTypes).toEqual(['HOTEL']);
    expect(intent.capability).toBe('DONATE');
    expect(intent.nearbyIntent).toBe(true);
    expect(intent.nameKeywords).toBe('');
  });

  it('treats empty and null queries as empty intent', () => {
    expect(parseOrganizationSearchQuery('').nameKeywords).toBe('');
    expect(parseOrganizationSearchQuery(null).normalizedQuery).toBe('');
    expect(parseOrganizationSearchQuery(undefined).nearbyIntent).toBe(false);
  });

  it('leaves unknown place tokens in name keywords', () => {
    const intent = parseOrganizationSearchQuery('NGO Smallville');

    expect(intent.organizationTypes).toEqual(['NGO']);
    expect(intent.city).toBeNull();
    expect(intent.nameKeywords).toBe('smallville');
  });
});
