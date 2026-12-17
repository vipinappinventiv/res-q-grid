import { ORGANIZATION_SEARCH_RANKING_VERSION } from '../../../constants/organization-search.constants';
import { normalizeLexiconText } from './organization-search-lexicon';
import type {
  OrganizationSearchIntent,
  OrganizationSearchRankInput,
  OrganizationSearchRankResult,
} from './organization-search.types';

/**
 * Ranking weights (ranking version 2+).
 *
 * Production ranking is computed in PostgreSQL (see organization-search-sql.ts).
 * Fuzzy name uses pg_trgm `similarity()`, not application Dice bigrams.
 * Ring membership is intentionally not a factor — only continuous distance.
 *
 * Score composition (additive):
 * - Name: exact 1000 | prefix 700 | fuzzy up to 400 (`similarity()` in SQL)
 * - Type match: 250
 * - Capability match: 120
 * - Explicit city match: 200
 * - Explicit state match: 80
 * - Distance: up to 150 via exp(-d / 5000m) when coords + distance exist
 *
 * Final score is rounded to {@link ORGANIZATION_SEARCH_RANK_SCORE_DECIMALS}
 * for stable cursor keysets.
 */
export const ORGANIZATION_SEARCH_RANK_WEIGHTS_V1 = {
  nameExact: 1000,
  namePrefix: 700,
  nameFuzzyMax: 400,
  typeMatch: 250,
  capabilityMatch: 120,
  cityMatch: 200,
  stateMatch: 80,
  distanceMax: 150,
  /** Meters scale for continuous distance decay. */
  distanceScaleMeters: 5_000,
} as const;

/** Decimal places kept on the published rank score. */
export const ORGANIZATION_SEARCH_RANK_SCORE_DECIMALS = 6;

export function getOrganizationSearchRankingVersion(): number {
  return ORGANIZATION_SEARCH_RANKING_VERSION;
}

/**
 * Non-authoritative local score helper for unit tests of weight stacking.
 * Production ordering must use SQL `rank_score` (pg_trgm similarity for fuzzy).
 * Higher is better. Tie-break is `organizationId` ascending (caller / SQL).
 */
export function computeOrganizationSearchRankScore(
  input: OrganizationSearchRankInput,
): OrganizationSearchRankResult {
  const nameScore = scoreName(input.organizationName, input.intent);
  const typeScore = scoreType(input.organizationType, input.intent);
  const capabilityScore = scoreCapability(input.capability, input.intent);
  const placeScore = scorePlace(
    input.matchedCity,
    input.matchedState,
    input.intent,
  );
  const distanceScore = scoreDistance(input.distanceMeters);

  const raw =
    nameScore + typeScore + capabilityScore + placeScore + distanceScore;

  return {
    rankScore: roundRankScore(raw),
    organizationId: input.organizationId,
  };
}

/**
 * Stable comparator for org-level results after scoring.
 * Sort key: rankScore DESC, organizationId ASC.
 */
export function compareOrganizationSearchRank(
  left: OrganizationSearchRankResult,
  right: OrganizationSearchRankResult,
): number {
  if (left.rankScore !== right.rankScore) {
    return right.rankScore - left.rankScore;
  }
  return left.organizationId < right.organizationId
    ? -1
    : left.organizationId > right.organizationId
      ? 1
      : 0;
}

export function roundRankScore(score: number): number {
  const factor = 10 ** ORGANIZATION_SEARCH_RANK_SCORE_DECIMALS;
  return Math.round(score * factor) / factor;
}

/**
 * Character-bigram Dice coefficient in [0, 1] for offline unit tests only.
 * Production fuzzy ranking uses PostgreSQL `similarity()` from pg_trgm.
 */
export function nameSimilarity(left: string, right: string): number {
  const a = normalizeLexiconText(left);
  const b = normalizeLexiconText(right);

  if (a.length === 0 || b.length === 0) {
    return 0;
  }
  if (a === b) {
    return 1;
  }

  const aGrams = bigrams(a);
  const bGrams = bigrams(b);
  if (aGrams.size === 0 || bGrams.size === 0) {
    return a === b ? 1 : 0;
  }

  let intersection = 0;
  for (const [gram, count] of aGrams) {
    const other = bGrams.get(gram) ?? 0;
    intersection += Math.min(count, other);
  }

  let aTotal = 0;
  for (const count of aGrams.values()) {
    aTotal += count;
  }
  let bTotal = 0;
  for (const count of bGrams.values()) {
    bTotal += count;
  }

  return (2 * intersection) / (aTotal + bTotal);
}

function scoreName(
  organizationName: string,
  intent: OrganizationSearchIntent,
): number {
  const keywords = intent.nameKeywords;
  if (keywords.length === 0) {
    return 0;
  }

  const name = normalizeLexiconText(organizationName);
  const query = normalizeLexiconText(keywords);
  const weights = ORGANIZATION_SEARCH_RANK_WEIGHTS_V1;

  if (name === query) {
    return weights.nameExact;
  }
  if (name.startsWith(query)) {
    return weights.namePrefix;
  }

  return weights.nameFuzzyMax * nameSimilarity(name, query);
}

function scoreType(
  organizationType: OrganizationSearchRankInput['organizationType'],
  intent: OrganizationSearchIntent,
): number {
  if (intent.organizationTypes.length === 0) {
    return 0;
  }
  return intent.organizationTypes.includes(organizationType)
    ? ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.typeMatch
    : 0;
}

function scoreCapability(
  capability: OrganizationSearchRankInput['capability'],
  intent: OrganizationSearchIntent,
): number {
  if (intent.capability === null) {
    return 0;
  }
  return intent.capability === capability
    ? ORGANIZATION_SEARCH_RANK_WEIGHTS_V1.capabilityMatch
    : 0;
}

function scorePlace(
  matchedCity: string | null,
  matchedState: string | null,
  intent: OrganizationSearchIntent,
): number {
  const weights = ORGANIZATION_SEARCH_RANK_WEIGHTS_V1;
  let score = 0;

  if (
    intent.city &&
    matchedCity &&
    normalizeLexiconText(matchedCity) === normalizeLexiconText(intent.city)
  ) {
    score += weights.cityMatch;
  }

  if (
    intent.state &&
    matchedState &&
    normalizeLexiconText(matchedState) === normalizeLexiconText(intent.state)
  ) {
    score += weights.stateMatch;
  }

  return score;
}

function scoreDistance(distanceMeters: number | null): number {
  if (distanceMeters === null || !Number.isFinite(distanceMeters)) {
    return 0;
  }
  if (distanceMeters < 0) {
    return 0;
  }

  // Soft geo when distance is known. Nearby intent affects retrieval only.
  const weights = ORGANIZATION_SEARCH_RANK_WEIGHTS_V1;
  const decay = Math.exp(-distanceMeters / weights.distanceScaleMeters);
  return weights.distanceMax * decay;
}

function bigrams(value: string): Map<string, number> {
  const grams = new Map<string, number>();
  if (value.length < 2) {
    grams.set(value, 1);
    return grams;
  }

  for (let index = 0; index < value.length - 1; index += 1) {
    const gram = value.slice(index, index + 2);
    grams.set(gram, (grams.get(gram) ?? 0) + 1);
  }
  return grams;
}
/**
 * ORGANIZATION SEARCH RANKING
 *
 * PURPOSE:
 * Decides the relevance order of organizations in search results.
 * Higher rank score means a more relevant organization.
 *
 * PRODUCTION NOTE:
 * Actual production ranking is calculated in PostgreSQL
 * inside organization-search-sql.ts.
 *
 * This TypeScript file contains ranking weights and helper
 * functions, mainly for unit testing and understanding the logic.
 *
 * RANKING FACTORS:
 * 1. Name match:
 *    - Exact name: 1000 points
 *    - Prefix match: 700 points
 *    - Fuzzy match: up to 400 points
 *
 * 2. Organization type match: 250 points
 * 3. Capability match: 120 points
 * 4. City match: 200 points
 * 5. State match: 80 points
 * 6. Distance: up to 150 points
 *
 * MAIN FUNCTIONS:
 *
 * getOrganizationSearchRankingVersion()
 * - Returns the current ranking algorithm version.
 *
 * computeOrganizationSearchRankScore()
 * - Calculates the combined score using individual scoring helpers.
 *
 * compareOrganizationSearchRank()
 * - Compares two organizations.
 * - Higher score comes first.
 * - Equal scores are ordered by organizationId ASC.
 *
 * roundRankScore()
 * - Rounds scores to 6 decimal places for stable comparisons.
 *
 * nameSimilarity()
 * - Calculates text similarity using character bigrams
 *   and the Dice coefficient.
 * - Used for offline unit tests only.
 *
 * PRIVATE HELPERS:
 * - scoreName(): Calculates organization name match score.
 * - scoreType(): Calculates organization type match score.
 * - scoreCapability(): Calculates capability match score.
 * - scorePlace(): Calculates city and state match score.
 * - scoreDistance(): Calculates distance-based relevance score.
 * - bigrams(): Breaks text into two-character groups.
 *
 * IMPORTANT:
 * Production fuzzy matching uses PostgreSQL pg_trgm similarity(),
 * not the TypeScript Dice coefficient.
 */
