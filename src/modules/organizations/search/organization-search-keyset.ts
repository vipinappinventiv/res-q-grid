import { sql, type SQL } from 'drizzle-orm';

/**
 * Mixed-direction keyset continuation for:
 *   ORDER BY rank_score DESC, organization_id ASC
 *
 * Equivalent predicate (do not use a simple tuple `<` comparison):
 *   rank_score < lastScore
 *   OR (rank_score = lastScore AND organization_id > lastOrganizationId)
 */
export function buildOrganizationSearchKeysetPredicate(input: {
  lastRankScore: number;
  lastOrganizationId: string;
  rankScoreColumn?: SQL;
  organizationIdColumn?: SQL;
}): SQL {
  const rankScore = input.rankScoreColumn ?? sql`rank_score`;
  const organizationId = input.organizationIdColumn ?? sql`organization_id`;

  return sql`(
    ${rankScore} < ${input.lastRankScore}::double precision
    OR (
      ${rankScore} = ${input.lastRankScore}::double precision
      AND ${organizationId} > ${input.lastOrganizationId}::uuid
    )
  )`;
}

/** Pure helper for unit tests mirroring the SQL keyset rule. */
export function organizationSearchKeysetContinues(input: {
  candidateRankScore: number;
  candidateOrganizationId: string;
  lastRankScore: number;
  lastOrganizationId: string;
}): boolean {
  if (input.candidateRankScore < input.lastRankScore) {
    return true;
  }
  if (input.candidateRankScore > input.lastRankScore) {
    return false;
  }
  return input.candidateOrganizationId > input.lastOrganizationId;
}

/**
 * ORGANIZATION SEARCH KEYSET PAGINATION
 *
 * PURPOSE:
 * Fetch the next page of search results without repeating
 * organizations from the previous page.
 *
 * SORTING RULE:
 * ORDER BY rank_score DESC, organization_id ASC
 *
 * This means:
 * 1. Higher rank score comes first.
 * 2. If scores are equal, organization_id decides the order.
 *
 * 1. buildOrganizationSearchKeysetPredicate()
 *    - Builds the SQL condition for fetching the next page.
 *    - Receives the last organization's rank score and ID.
 *    - Fetches records where:
 *        a) rank_score is lower than the last result's score, OR
 *        b) rank_score is equal, but organization_id is greater.
 *    - Returns a Drizzle SQL condition used by the search query.
 *
 * 2. organizationSearchKeysetContinues()
 *    - Implements the same pagination rule in JavaScript.
 *    - Used by unit tests to verify pagination behavior.
 *    - Returns true if a candidate belongs after the last result.
 *
 * WHY KEYSET PAGINATION?
 * - Avoids repeatedly skipping records using OFFSET.
 * - Prevents already-seen records from repeating under stable data.
 * - Works efficiently with an appropriate database index/query plan.
 *
 * IMPORTANT:
 * The comparison directions must match the ORDER BY directions.
 * Do not replace this mixed-direction condition with a simple
 * tuple comparison.
 */
