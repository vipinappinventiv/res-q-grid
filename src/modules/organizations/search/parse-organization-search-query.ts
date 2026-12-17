import type {
  OrganizationCapability,
  OrganizationType,
} from '../organization-participation.catalog';
import {
  ORGANIZATION_SEARCH_CITY_PHRASES,
  ORGANIZATION_SEARCH_NEARBY_PHRASES,
  ORGANIZATION_SEARCH_STATE_PHRASES,
  buildCapabilityPhrases,
  buildOrganizationTypePhrases,
  capabilityForOrganizationType,
  normalizeLexiconText,
  type LexiconPhraseMatch,
} from './organization-search-lexicon';
import type { OrganizationSearchIntent } from './organization-search.types';

const TYPE_PHRASES = buildOrganizationTypePhrases();
const CAPABILITY_PHRASES = buildCapabilityPhrases();

type ConsumedKind = 'type' | 'capability' | 'city' | 'state' | 'nearby';

interface TokenSpanMatch {
  start: number;
  end: number;
  kind: ConsumedKind;
  organizationType?: OrganizationType;
  capability?: OrganizationCapability;
  city?: string;
  state?: string | null;
}

/**
 * Deterministic query intent parser. No I/O — safe to unit test in isolation.
 */
export function parseOrganizationSearchQuery(
  rawQuery: string | null | undefined,
): OrganizationSearchIntent {
  const raw = rawQuery ?? '';
  //raw = "Restaurant# Delhi"
  const normalizedQuery = normalizeLexiconText(raw);
  //normalizedQuery = "restaurant delhi"
  const tokens = normalizedQuery.length === 0 ? [] : normalizedQuery.split(' ');
  //tokens = ["restaurant", "delhi"]
  const nearbyIntent = detectNearbyIntent(tokens);
  //nearbyIntent = false
  const spans = matchLexiconSpans(tokens, nearbyIntent);
  // spans = [
  //   {
  //     start: 0,
  //     end: 1,
  //     kind: 'type',
  //     organizationType: 'RESTAURANT',
  //   },
  //   {
  //     start: 2,
  //     end: 3,
  //     kind: 'city',
  //     city: 'Delhi',
  //   },
  // ]

  const organizationTypes = uniqueTypes(
    spans
      .map((span) => span.organizationType)
      .filter((type): type is OrganizationType => type !== undefined),
  );
  // organizationTypes = ['RESTAURANT']

  let explicitCapability: OrganizationCapability | null = null;
  for (const span of spans) {
    if (span.kind === 'capability' && span.capability) {
      explicitCapability = span.capability;
      break;
    }
  }
  // explicitCapability = null

  // Inferred from type for ranking only — must not widen eligibility alone.
  let capability: OrganizationCapability | null = explicitCapability;
  if (capability === null && organizationTypes.length === 1) {
    capability = capabilityForOrganizationType(organizationTypes[0]);
  }
  // capability = 'DONATE'

  let city: string | null = null;
  let state: string | null = null;
  for (const span of spans) {
    if (span.kind === 'city' && span.city && city === null) {
      // city = 'Delhi'
      city = span.city;
      // state = null
      state = span.state ?? null;
    }
    if (
      span.kind === 'state' &&
      span.state &&
      state === null &&
      city === null
    ) {
      state = span.state;
    }
  }

  const consumed = new Set<number>();
  for (const span of spans) {
    for (let index = span.start; index < span.end; index += 1) {
      consumed.add(index);
    }
  }

  const nameTokens = tokens.filter((_, index) => !consumed.has(index));
  const nameKeywords = nameTokens.join(' ');

  return {
    rawQuery: raw,
    normalizedQuery,
    organizationTypes,
    capability,
    capabilityExplicit: explicitCapability !== null,
    city,
    state,
    nearbyIntent,
    nameKeywords,
    nameTokens,
  };
}

function detectNearbyIntent(tokens: string[]): boolean {
  if (tokens.length === 0) {
    return false;
  }

  const joined = tokens.join(' ');
  return ORGANIZATION_SEARCH_NEARBY_PHRASES.some((phrase) =>
    includesPhrase(joined, phrase),
  );
}

function matchLexiconSpans(
  tokens: string[],
  nearbyIntent: boolean,
): TokenSpanMatch[] {
  const spans: TokenSpanMatch[] = [];
  const covered = new Array<boolean>(tokens.length).fill(false);

  if (nearbyIntent) {
    for (const phrase of ORGANIZATION_SEARCH_NEARBY_PHRASES) {
      const match = findPhraseTokens(tokens, phrase, covered);
      if (match) {
        markCovered(covered, match.start, match.end);
        spans.push({ start: match.start, end: match.end, kind: 'nearby' });
      }
    }
  }

  collectPhraseMatches(
    tokens,
    covered,
    spans,
    TYPE_PHRASES,
    (start, end, value) => ({
      start,
      end,
      kind: 'type',
      organizationType: value,
    }),
  );

  collectPhraseMatches(
    tokens,
    covered,
    spans,
    ORGANIZATION_SEARCH_CITY_PHRASES,
    (start, end, value) => ({
      start,
      end,
      kind: 'city',
      city: value.city,
      state: value.state,
    }),
  );

  collectPhraseMatches(
    tokens,
    covered,
    spans,
    ORGANIZATION_SEARCH_STATE_PHRASES,
    (start, end, value) => ({
      start,
      end,
      kind: 'state',
      state: value,
    }),
  );

  collectPhraseMatches(
    tokens,
    covered,
    spans,
    CAPABILITY_PHRASES,
    (start, end, value) => ({
      start,
      end,
      kind: 'capability',
      capability: value,
    }),
  );

  return spans.sort((a, b) => a.start - b.start);
}

function collectPhraseMatches<T>(
  tokens: string[],
  covered: boolean[],
  spans: TokenSpanMatch[],
  phrases: LexiconPhraseMatch<T>[],
  toSpan: (start: number, end: number, value: T) => TokenSpanMatch,
): void {
  for (const entry of phrases) {
    const match = findPhraseTokens(tokens, entry.phrase, covered);
    if (!match) {
      continue;
    }
    markCovered(covered, match.start, match.end);
    spans.push(toSpan(match.start, match.end, entry.value));
  }
}

function findPhraseTokens(
  tokens: string[],
  phrase: string,
  covered: boolean[],
): { start: number; end: number } | null {
  const phraseTokens = phrase.split(' ').filter((part) => part.length > 0);
  if (phraseTokens.length === 0 || phraseTokens.length > tokens.length) {
    return null;
  }

  for (
    let start = 0;
    start <= tokens.length - phraseTokens.length;
    start += 1
  ) {
    if (rangeIntersectsCovered(covered, start, start + phraseTokens.length)) {
      continue;
    }

    let matches = true;
    for (let offset = 0; offset < phraseTokens.length; offset += 1) {
      if (tokens[start + offset] !== phraseTokens[offset]) {
        matches = false;
        break;
      }
    }

    if (matches) {
      return { start, end: start + phraseTokens.length };
    }
  }

  return null;
}

function rangeIntersectsCovered(
  covered: boolean[],
  start: number,
  end: number,
): boolean {
  for (let index = start; index < end; index += 1) {
    if (covered[index]) {
      return true;
    }
  }
  return false;
}

function markCovered(covered: boolean[], start: number, end: number): void {
  for (let index = start; index < end; index += 1) {
    covered[index] = true;
  }
}

function includesPhrase(haystack: string, phrase: string): boolean {
  if (haystack === phrase) {
    return true;
  }
  return (
    haystack.startsWith(`${phrase} `) ||
    haystack.endsWith(` ${phrase}`) ||
    haystack.includes(` ${phrase} `)
  );
}

function uniqueTypes(types: OrganizationType[]): OrganizationType[] {
  const seen = new Set<OrganizationType>();
  const result: OrganizationType[] = [];
  for (const type of types) {
    if (!seen.has(type)) {
      seen.add(type);
      result.push(type);
    }
  }
  return result;
}

/**
 * Parses a user's natural-language organization search query into structured search intent.
 *
 * Example input:
 *   "NGO Delhi Helping Hands"
 *
 * Execution flow:
 * 1. Normalize the raw query:
 *    - Convert to lowercase.
 *    - Remove unnecessary punctuation and extra spaces.
 *
 * 2. Split the normalized query into tokens (words).
 *
 * 3. Detect nearby intent:
 *    - Identify phrases like "near me", "nearby", "aas paas".
 *    - Store whether the user wants nearby organizations.
 *
 * 4. Match known phrases using the search lexicon:
 *    - Organization types: NGO, Restaurant, Hotel, etc.
 *    - Cities and states: Delhi, Noida, Uttar Pradesh, etc.
 *    - Capabilities: Donate, Receive, Transport, etc.
 *    - Nearby phrases.
 *
 * 5. Extract organization types:
 *    - Collect detected types.
 *    - Remove duplicate types.
 *
 * 6. Detect explicitly requested capability:
 *    - Example: "Food donation" explicitly means DONATE.
 *    - If capability is not explicit, infer it from a single detected organization type.
 *    - Inferred capability is used for ranking, not as an eligibility filter.
 *
 * 7. Extract city and state:
 *    - Save the detected city and its associated state.
 *    - If only a state is detected, save the state separately.
 *
 * 8. Track consumed token positions:
 *    - Mark words already identified as type, location, capability, or nearby intent.
 *
 * 9. Extract remaining name keywords:
 *    - Keep only words that were not consumed.
 *    - Join them into a search string for organization-name matching.
 *
 * 10. Return the structured search intent to OrganizationSearchService.
 *
 * Example output for "NGO Delhi Helping Hands":
 * {
 *   rawQuery: "NGO Delhi Helping Hands",
 *   normalizedQuery: "ngo delhi helping hands",
 *   organizationTypes: ["NGO"],
 *   capability: "RECEIVE",
 *   capabilityExplicit: false,
 *   city: "Delhi",
 *   state: "Delhi", // Depends on the city lexicon entry.
 *   nearbyIntent: false,
 *   nameKeywords: "helping hands",
 *   nameTokens: ["helping", "hands"]
 * }
 *
 * Purpose:
 * Converts one natural-language search input into structured information
 * so the search service can find and rank relevant organizations.
 *
 * Note:
 * This parser only understands the query. It does not access the database
 * or fetch organization records.
 */
