import { sql, type SQL } from 'drizzle-orm';
import {
  ORGANIZATION_SEARCH_GEO_MAX_RING_METERS,
  ORGANIZATION_SEARCH_RANKING_VERSION,
} from '../../../constants/organization-search.constants';
import { ORGANIZATION_SEARCH_RANK_WEIGHTS_V1 } from './organization-search-ranking';
import { buildOrganizationSearchKeysetPredicate } from './organization-search-keyset';
import type {
  OrganizationCapability,
  OrganizationType,
} from '../organization-participation.catalog';

/** Minimum pg_trgm similarity for name-based candidate inclusion. */
export const ORGANIZATION_SEARCH_NAME_SIMILARITY_THRESHOLD = 0.1;

export interface OrganizationSearchSqlParams {
  nameKeywords: string | null;
  organizationTypes: OrganizationType[];
  /** Used for ranking (may be inferred from type). */
  capability: OrganizationCapability | null;
  /**
   * When true, capability is an eligibility hard filter.
   * Inferred capability must not widen type-only searches.
   */
  capabilityExplicit: boolean;
  city: string | null;
  state: string | null;
  /** When true with coordinates, hard-filter with ST_DWithin (max ring). */
  nearbyIntent: boolean;
  latitude: number | null;
  longitude: number | null;
  /** Fetch limit + 1 for hasMore. */
  fetchLimit: number;
  cursorRankScore: number | null;
  cursorOrganizationId: string | null;
  maxRingMeters?: number;
}

/**
 * Builds the authoritative organization search query.
 *
 * Ranking (SQL, version {@link ORGANIZATION_SEARCH_RANKING_VERSION}):
 *   exact 1000 | prefix 700 | 400 * similarity() | type 250 | capability 120
 *   | city 200 | state 80 | 150 * exp(-distance/5000)
 * rounded to 6 decimal places.
 *
 * Multi-location: all ACTIVE locations; one org row; matched location via
 * city priority → nearest → primary → location id.
 */
export function buildOrganizationSearchSql(
  params: OrganizationSearchSqlParams,
): SQL {
  const weights = ORGANIZATION_SEARCH_RANK_WEIGHTS_V1;
  const maxRing =
    params.maxRingMeters ?? ORGANIZATION_SEARCH_GEO_MAX_RING_METERS;
  const hasName =
    params.nameKeywords !== null && params.nameKeywords.length > 0;
  const nameKeywords = hasName ? params.nameKeywords : '';
  const hasTypes = params.organizationTypes.length > 0;
  /** Ranking signal — includes capability inferred from type. */
  const hasCapabilityForRank = params.capability !== null;
  /** Eligibility hard filter — explicit capability phrases only. */
  const hasExplicitCapability =
    params.capabilityExplicit === true && params.capability !== null;
  const hasCity = params.city !== null && params.city.length > 0;
  const hasState = params.state !== null && params.state.length > 0;
  const hasCoords =
    params.latitude !== null &&
    params.longitude !== null &&
    Number.isFinite(params.latitude) &&
    Number.isFinite(params.longitude);
  const hasTextIntent =
    hasName || hasTypes || hasExplicitCapability || hasCity || hasState;
  const geoOnly = !hasTextIntent;
  const requireNearby = params.nearbyIntent === true && hasCoords;
  const cityOnly =
    hasCity && !hasName && !hasTypes && !hasExplicitCapability && !hasState;

  const typesArraySql = (): SQL =>
    hasTypes
      ? sql`ARRAY[${sql.join(
          params.organizationTypes.map((type) => sql`${type}`),
          sql`, `,
        )}]::text[]`
      : sql`ARRAY[]::text[]`;

  const keysetSql =
    params.cursorRankScore !== null && params.cursorOrganizationId !== null
      ? sql`AND ${buildOrganizationSearchKeysetPredicate({
          lastRankScore: params.cursorRankScore,
          lastOrganizationId: params.cursorOrganizationId,
          rankScoreColumn: sql`scored.rank_score`,
          organizationIdColumn: sql`scored.organization_id`,
        })}`
      : sql``;

  // Fresh SQL fragments per call — reusing one SQL object twice breaks params.
  const nearbyExists = (): SQL => sql`
    EXISTS (
      SELECT 1
      FROM organization_locations loc_near
      CROSS JOIN user_point up_near
      WHERE loc_near.organization_id = d.id
        AND loc_near.status = 'ACTIVE'
        AND up_near.geog IS NOT NULL
        AND ST_DWithin(
          loc_near.location,
          up_near.geog,
          ${maxRing}::double precision
        )
    )
  `;

  const cityExists = (): SQL => sql`
    EXISTS (
      SELECT 1
      FROM organization_locations loc_city
      WHERE loc_city.organization_id = d.id
        AND loc_city.status = 'ACTIVE'
        AND lower(loc_city.city) = lower(${hasCity ? params.city : ''}::text)
    )
  `;

  // Ranking version is referenced so callers/tests can assert SQL authority.
  void ORGANIZATION_SEARCH_RANKING_VERSION;

  return sql`
    WITH user_point AS (
      SELECT
        CASE
          WHEN ${hasCoords}::boolean THEN
            ST_SetSRID(
              ST_MakePoint(
                ${hasCoords ? params.longitude : 0}::double precision,
                ${hasCoords ? params.latitude : 0}::double precision
              ),
              4326
            )::geography
          ELSE NULL
        END AS geog
    ),
    discoverable AS (
      SELECT
        o.id,
        o.name,
        o.type::text AS type,
        o.capability::text AS capability,
        o.approved_at
      FROM organizations o
      WHERE o.status = 'ACTIVE'
        AND o.type <> 'HOUSEHOLD'
    ),
    active_locations AS (
      SELECT
        l.id AS location_id,
        l.organization_id,
        l.city,
        l.state,
        l.country,
        l.is_primary,
        l.location,
        CASE
          WHEN up.geog IS NOT NULL THEN ST_Distance(l.location, up.geog)
          ELSE NULL
        END AS distance_meters
      FROM organization_locations l
      CROSS JOIN user_point up
      INNER JOIN discoverable d ON d.id = l.organization_id
      WHERE l.status = 'ACTIVE'
    ),
    ranked_locations AS (
      SELECT
        al.*,
        ROW_NUMBER() OVER (
          PARTITION BY al.organization_id
          ORDER BY
            CASE
              WHEN ${hasCity}::boolean
                AND lower(al.city) = lower(${hasCity ? params.city : ''}::text)
              THEN 0
              ELSE 1
            END,
            al.distance_meters ASC NULLS LAST,
            al.is_primary DESC,
            al.location_id ASC
        ) AS rn
      FROM active_locations al
    ),
    matched AS (
      SELECT
        location_id,
        organization_id,
        city,
        state,
        country,
        distance_meters
      FROM ranked_locations
      WHERE rn = 1
    ),
    scored AS (
      SELECT
        d.id AS organization_id,
        d.name AS organization_name,
        d.type AS organization_type,
        d.capability AS organization_capability,
        d.approved_at,
        m.location_id AS matched_location_id,
        m.city AS matched_city,
        m.state AS matched_state,
        m.country AS matched_country,
        m.distance_meters,
        ROUND((
          CASE
            WHEN ${hasName}::boolean THEN
              CASE
                WHEN lower(d.name) = ${nameKeywords}::text THEN ${weights.nameExact}::double precision
                WHEN starts_with(lower(d.name), ${nameKeywords}::text) THEN ${weights.namePrefix}::double precision
                ELSE ${weights.nameFuzzyMax}::double precision
                  * similarity(lower(d.name), ${nameKeywords}::text)
              END
            ELSE 0::double precision
          END
          + CASE
              WHEN ${hasTypes}::boolean
                AND d.type = ANY(${typesArraySql()})
              THEN ${weights.typeMatch}::double precision
              ELSE 0::double precision
            END
          + CASE
              WHEN ${hasCapabilityForRank}::boolean
                AND d.capability = ${hasCapabilityForRank ? params.capability : ''}::text
              THEN ${weights.capabilityMatch}::double precision
              ELSE 0::double precision
            END
          + CASE
              WHEN ${hasCity}::boolean
                AND m.city IS NOT NULL
                AND lower(m.city) = lower(${hasCity ? params.city : ''}::text)
              THEN ${weights.cityMatch}::double precision
              ELSE 0::double precision
            END
          + CASE
              WHEN ${hasState}::boolean
                AND m.state IS NOT NULL
                AND lower(m.state) = lower(${hasState ? params.state : ''}::text)
              THEN ${weights.stateMatch}::double precision
              ELSE 0::double precision
            END
          + CASE
              WHEN m.distance_meters IS NOT NULL THEN
                ${weights.distanceMax}::double precision
                * exp(
                  -m.distance_meters
                  / ${weights.distanceScaleMeters}::double precision
                )
              ELSE 0::double precision
            END
        )::numeric, 6)::double precision AS rank_score
      FROM discoverable d
      LEFT JOIN matched m ON m.organization_id = d.id
      WHERE
        (
          ${geoOnly}::boolean
          AND ${nearbyExists()}
        )
        OR (
          NOT ${geoOnly}::boolean
          AND (
            (
              (
                ${hasName}::boolean
                AND (
                  lower(d.name) = ${nameKeywords}::text
                  OR starts_with(lower(d.name), ${nameKeywords}::text)
                  OR similarity(lower(d.name), ${nameKeywords}::text)
                    > ${ORGANIZATION_SEARCH_NAME_SIMILARITY_THRESHOLD}::double precision
                )
              )
              OR ${hasTypes}::boolean
              OR ${hasExplicitCapability}::boolean
              OR (
                ${hasState}::boolean
                AND EXISTS (
                  SELECT 1
                  FROM organization_locations loc_state
                  WHERE loc_state.organization_id = d.id
                    AND loc_state.status = 'ACTIVE'
                    AND lower(loc_state.state) = lower(${hasState ? params.state : ''}::text)
                )
              )
              OR ${cityOnly}::boolean
            )
            AND (
              NOT ${hasTypes}::boolean
              OR d.type = ANY(${typesArraySql()})
            )
            AND (
              NOT ${hasExplicitCapability}::boolean
              OR d.capability = ${hasExplicitCapability ? params.capability : ''}::text
            )
            AND (
              NOT ${hasCity}::boolean
              OR ${cityExists()}
            )
            AND (
              NOT ${requireNearby}::boolean
              OR ${nearbyExists()}
            )
          )
        )
    )
    SELECT
      scored.organization_id,
      scored.organization_name,
      scored.organization_type,
      scored.organization_capability,
      scored.approved_at,
      scored.matched_location_id,
      scored.matched_city,
      scored.matched_state,
      scored.matched_country,
      scored.distance_meters,
      scored.rank_score
    FROM scored
    WHERE TRUE
      ${keysetSql}
    ORDER BY scored.rank_score DESC, scored.organization_id ASC
    LIMIT ${params.fetchLimit}::int
  `;
}

/**
 * ORGANIZATION SEARCH SQL — EXECUTION FLOW
 *
 * This query is divided into multiple CTEs (WITH clauses).
 * Each CTE performs one small task, and the output of one step
 * is used by the next step.
 *
 * Overall execution flow:
 *
 * 1. user_point
 *    - Stores the user's latitude and longitude as a geographic point.
 *    - Used later to calculate distance between the user and organizations.
 *    - If coordinates are not provided, distance remains NULL.
 *
 * 2. discoverable
 *    - Finds organizations that are allowed to appear in public search.
 *    - Includes only ACTIVE organizations.
 *    - Excludes HOUSEHOLD organizations.
 *    - This prevents private or inactive organizations from appearing.
 *
 * 3. active_locations
 *    - Gets all ACTIVE locations belonging to discoverable organizations.
 *    - Calculates the distance between the user's location and each
 *      organization location when user coordinates are available.
 *    - An organization can have multiple active locations.
 *
 * 4. ranked_locations
 *    - Ranks each organization's active locations.
 *    - Prefers a location matching the requested city.
 *    - Then considers distance, primary-location preference,
 *      and a stable location ID order.
 *    - ROW_NUMBER() assigns a rank to each location within its organization.
 *
 * 5. matched
 *    - Selects the best-ranked location for each organization.
 *    - Keeps only the location with ROW_NUMBER() = 1.
 *    - This ensures that one organization appears only once in search results.
 *
 * 6. scored
 *    - Applies search conditions and calculates a relevance score
 *      for each matching organization.
 *    - Considers organization name, type, capability, city, state,
 *      and distance.
 *    - A higher score means a more relevant search result.
 *
 * 7. FINAL SELECT
 *    - Returns the matching organizations and their selected locations.
 *    - Applies cursor-based pagination conditions when a cursor is provided.
 *    - Sorts results by rank_score DESC and organization_id ASC.
 *    - Fetches only the requested number of records.
 *
 * IMPORTANT:
 * - These are logical query stages, not separate database requests.
 * - PostgreSQL executes the complete SQL statement as one query.
 * - Each CTE makes the overall search logic easier to understand and maintain.
 */
