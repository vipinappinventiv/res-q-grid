import {
  ORGANIZATION_TYPE_CAPABILITY,
  PARTICIPATION_TYPES,
  type OrganizationCapability,
  type OrganizationType,
} from '../organization-participation.catalog';

export interface LexiconPhraseMatch<T> {
  /** Normalized phrase (lowercase, single spaces). */
  phrase: string;
  value: T;
}

/**
 * Builds type phrases from the participation catalog plus common aliases.
 * Longer phrases are matched before shorter ones.
 */
export function buildOrganizationTypePhrases(): LexiconPhraseMatch<OrganizationType>[] {
  const fromCatalog: LexiconPhraseMatch<OrganizationType>[] =
    PARTICIPATION_TYPES.flatMap((group) =>
      group.organizationTypes.map((type) => ({
        phrase: normalizeLexiconText(type.label),
        value: type.value,
      })),
    );

  const aliases: LexiconPhraseMatch<OrganizationType>[] = [
    { phrase: 'ngo', value: 'NGO' },
    { phrase: 'shelter', value: 'SHELTER' },
    { phrase: 'community kitchen', value: 'COMMUNITY_KITCHEN' },
    { phrase: 'collection center', value: 'COLLECTION_CENTER' },
    { phrase: 'collection centre', value: 'COLLECTION_CENTER' },
    { phrase: 'restaurant', value: 'RESTAURANT' },
    { phrase: 'hotel', value: 'HOTEL' },
    { phrase: 'grocery', value: 'GROCERY_STORE' },
    { phrase: 'grocery store', value: 'GROCERY_STORE' },
    { phrase: 'food business', value: 'FOOD_BUSINESS' },
    { phrase: 'event organizer', value: 'EVENT_ORGANIZER' },
    { phrase: 'event organiser', value: 'EVENT_ORGANIZER' },
    { phrase: 'transport', value: 'TRANSPORT_PROVIDER' },
    { phrase: 'transport provider', value: 'TRANSPORT_PROVIDER' },
    { phrase: 'transporter', value: 'TRANSPORT_PROVIDER' },
    { phrase: 'household', value: 'HOUSEHOLD' },
  ];

  return dedupePhrases([...fromCatalog, ...aliases]).sort(
    (a, b) => b.phrase.length - a.phrase.length,
  );
}

export function buildCapabilityPhrases(): LexiconPhraseMatch<OrganizationCapability>[] {
  const phrases: LexiconPhraseMatch<OrganizationCapability>[] = [
    { phrase: 'donate', value: 'DONATE' },
    { phrase: 'donation', value: 'DONATE' },
    { phrase: 'food donation', value: 'DONATE' },
    { phrase: 'donations', value: 'DONATE' },
    { phrase: 'receive', value: 'RECEIVE' },
    { phrase: 'receiver', value: 'RECEIVE' },
    { phrase: 'transport', value: 'TRANSPORT' },
  ];

  return dedupePhrases(phrases).sort(
    (a, b) => b.phrase.length - a.phrase.length,
  );
}

/**
 * Curated place lexicon for explicit city/state intent.
 * Values are canonical display forms; matching is case-insensitive.
 */
export const ORGANIZATION_SEARCH_CITY_PHRASES: LexiconPhraseMatch<{
  city: string;
  state: string | null;
}>[] = sortPhrases([
  { phrase: 'new delhi', city: 'New Delhi', state: 'Delhi' },
  { phrase: 'delhi', city: 'Delhi', state: 'Delhi' },
  { phrase: 'noida', city: 'Noida', state: 'Uttar Pradesh' },
  { phrase: 'ghaziabad', city: 'Ghaziabad', state: 'Uttar Pradesh' },
  { phrase: 'gurugram', city: 'Gurugram', state: 'Haryana' },
  { phrase: 'gurgaon', city: 'Gurugram', state: 'Haryana' },
  { phrase: 'faridabad', city: 'Faridabad', state: 'Haryana' },
  { phrase: 'mumbai', city: 'Mumbai', state: 'Maharashtra' },
  { phrase: 'pune', city: 'Pune', state: 'Maharashtra' },
  { phrase: 'bengaluru', city: 'Bengaluru', state: 'Karnataka' },
  { phrase: 'bangalore', city: 'Bengaluru', state: 'Karnataka' },
  { phrase: 'hyderabad', city: 'Hyderabad', state: 'Telangana' },
  { phrase: 'chennai', city: 'Chennai', state: 'Tamil Nadu' },
  { phrase: 'kolkata', city: 'Kolkata', state: 'West Bengal' },
  { phrase: 'jaipur', city: 'Jaipur', state: 'Rajasthan' },
  { phrase: 'lucknow', city: 'Lucknow', state: 'Uttar Pradesh' },
  { phrase: 'chandigarh', city: 'Chandigarh', state: 'Chandigarh' },
  { phrase: 'ahmedabad', city: 'Ahmedabad', state: 'Gujarat' },
]).map(({ phrase, city, state }) => ({
  phrase,
  value: { city, state },
}));

export const ORGANIZATION_SEARCH_STATE_PHRASES: LexiconPhraseMatch<string>[] =
  sortPhrases([
    { phrase: 'uttar pradesh', value: 'Uttar Pradesh' },
    { phrase: 'madhya pradesh', value: 'Madhya Pradesh' },
    { phrase: 'himachal pradesh', value: 'Himachal Pradesh' },
    { phrase: 'tamil nadu', value: 'Tamil Nadu' },
    { phrase: 'west bengal', value: 'West Bengal' },
    { phrase: 'andhra pradesh', value: 'Andhra Pradesh' },
    { phrase: 'maharashtra', value: 'Maharashtra' },
    { phrase: 'karnataka', value: 'Karnataka' },
    { phrase: 'telangana', value: 'Telangana' },
    { phrase: 'rajasthan', value: 'Rajasthan' },
    { phrase: 'gujarat', value: 'Gujarat' },
    { phrase: 'haryana', value: 'Haryana' },
    { phrase: 'punjab', value: 'Punjab' },
    { phrase: 'kerala', value: 'Kerala' },
    { phrase: 'bihar', value: 'Bihar' },
    { phrase: 'odisha', value: 'Odisha' },
    { phrase: 'delhi', value: 'Delhi' },
  ]);

/** Phrases that mark nearby intent and are consumed from the query. */
export const ORGANIZATION_SEARCH_NEARBY_PHRASES = sortByLengthDesc([
  'near me',
  'near by',
  'nearby',
  'around me',
  'close to me',
]);

export function capabilityForOrganizationType(
  type: OrganizationType,
): OrganizationCapability {
  return ORGANIZATION_TYPE_CAPABILITY[type];
}

export function normalizeLexiconText(value: string): string {
  /**
   * Normalizes text by trimming whitespace, converting to lowercase,
   * replacing special characters with spaces, and collapsing multiple spaces.
   *
   * Example:
   * Input:  "  Fresh@FOOD!!!   Rescue #2026  "
   * Output: "fresh food rescue 2026"
   */
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function dedupePhrases<T>(
  phrases: LexiconPhraseMatch<T>[],
): LexiconPhraseMatch<T>[] {
  const seen = new Set<string>();
  const result: LexiconPhraseMatch<T>[] = [];

  for (const entry of phrases) {
    const phrase = normalizeLexiconText(entry.phrase);
    if (phrase.length === 0 || seen.has(phrase)) {
      continue;
    }
    seen.add(phrase);
    result.push({ phrase, value: entry.value });
  }

  return result;
}

function sortPhrases<T extends { phrase: string }>(entries: T[]): T[] {
  return [...entries].sort((a, b) => b.phrase.length - a.phrase.length);
}

function sortByLengthDesc(values: string[]): string[] {
  return [...values].sort((a, b) => b.length - a.length);
}
