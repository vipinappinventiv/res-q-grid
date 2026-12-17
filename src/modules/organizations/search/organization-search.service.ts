import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.validation';
import {
  ORGANIZATION_SEARCH_DEFAULT_PAGE_SIZE,
  ORGANIZATION_SEARCH_MAX_PAGE_SIZE,
} from '../../../constants/organization-search.constants';
import { SEARCH_COORDINATES_REQUIRED_MESSAGE } from '../../../constants/messages.constants';
import { DatabaseService } from '../../../database/database.service';
import { memberships } from '../../../database/schema';
import type {
  OrganizationCapability,
  OrganizationType,
} from '../organization-participation.catalog';
import {
  decodeOrganizationSearchCursor,
  encodeOrganizationSearchCursor,
  hashOrganizationSearchIntent,
  roundSearchCoordinate,
} from './organization-search-cursor';
import { buildOrganizationSearchSql } from './organization-search-sql';
import { parseOrganizationSearchQuery } from './parse-organization-search-query';
import type { OrganizationSearchIntent } from './organization-search.types';

export type OrganizationSearchViewerRelationship = 'NO_RELATIONSHIP' | 'MEMBER';

export type OrganizationSearchVerificationBadge = 'VERIFIED' | 'UNVERIFIED';

export interface OrganizationSearchMatchedLocation {
  locationId: string;
  city: string;
  state: string;
  country: string;
}

export interface OrganizationSearchHit {
  organizationId: string;
  name: string;
  organizationType: OrganizationType;
  capability: OrganizationCapability;
  verificationBadge: OrganizationSearchVerificationBadge;
  matchedLocation: OrganizationSearchMatchedLocation | null;
  distanceMeters: number | null;
  rankScore: number;
  viewerRelationship: OrganizationSearchViewerRelationship;
}

export interface OrganizationSearchResult {
  items: OrganizationSearchHit[];
  nextCursor: string | null;
  hasMore: boolean;
  intent: OrganizationSearchIntent;
}

/** HTTP-facing search payload (no internal rankScore / intent). */
export interface OrganizationSearchApiItem {
  organizationId: string;
  name: string;
  organizationType: OrganizationType;
  capability: OrganizationCapability;
  verificationBadge: OrganizationSearchVerificationBadge;
  matchedLocation: OrganizationSearchMatchedLocation | null;
  distanceMeters: number | null;
  viewerRelationship: OrganizationSearchViewerRelationship;
}

export interface OrganizationSearchApiResult {
  items: OrganizationSearchApiItem[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export interface SearchOrganizationsInput {
  q?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  limit?: number | null;
  cursor?: string | null;
  viewerUserId: string;
}

interface SearchRow {
  organization_id: string;
  organization_name: string;
  organization_type: string;
  organization_capability: string;
  approved_at: Date | string | null;
  matched_location_id: string | null;
  matched_city: string | null;
  matched_state: string | null;
  matched_country: string | null;
  distance_meters: number | string | null;
  rank_score: number | string;
}

@Injectable()
export class OrganizationSearchService {
  private readonly cursorHmacSecret: string;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.cursorHmacSecret = config.get('SEARCH_CURSOR_HMAC_SECRET', {
      infer: true,
    });
  }

  async search(
    input: SearchOrganizationsInput,
  ): Promise<OrganizationSearchResult> {
    //Parser user ke sentence ko samajhkar batata hai — kya dhoondhna hai, kahan dhoondhna hai, aur kis organization ke naam se dhoondhna hai.
    const intent = parseOrganizationSearchQuery(input.q);
    const latitude = normalizeOptionalCoordinate(input.latitude);
    const longitude = normalizeOptionalCoordinate(input.longitude);
    const hasCoords = latitude !== null && longitude !== null;

    if (intent.nearbyIntent && !hasCoords) {
      throw new BadRequestException(SEARCH_COORDINATES_REQUIRED_MESSAGE);
    }

    if (!hasTextIntent(intent) && !hasCoords) {
      throw new BadRequestException(SEARCH_COORDINATES_REQUIRED_MESSAGE);
    }

    const intentHash = hashOrganizationSearchIntent({
      intent,
      latitude,
      longitude,
    });

    let cursorRankScore: number | null = null;
    let cursorOrganizationId: string | null = null;
    if (input.cursor) {
      const decoded = decodeOrganizationSearchCursor({
        cursor: input.cursor,
        expectedIntentHash: intentHash,
        hmacSecret: this.cursorHmacSecret,
      });
      cursorRankScore = decoded.rankScore;
      cursorOrganizationId = decoded.organizationId;
    }

    const limit = resolvePageSize(input.limit);
    const fetchLimit = limit + 1;

    const query = buildOrganizationSearchSql({
      nameKeywords: intent.nameKeywords.length > 0 ? intent.nameKeywords : null,
      organizationTypes: intent.organizationTypes,
      capability: intent.capability,
      capabilityExplicit: intent.capabilityExplicit,
      city: intent.city,
      state: intent.state,
      nearbyIntent: intent.nearbyIntent,
      latitude: hasCoords ? roundSearchCoordinate(latitude) : null,
      longitude: hasCoords ? roundSearchCoordinate(longitude) : null,
      fetchLimit,
      cursorRankScore,
      cursorOrganizationId,
    });

    const executed = await this.database.db.execute(query);
    const rows = [...executed] as unknown as SearchRow[];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    const organizationIds = pageRows.map((row) => row.organization_id);
    const memberOrganizationIds =
      await this.loadActiveMembershipOrganizationIds(
        input.viewerUserId,
        organizationIds,
      );

    const items = pageRows.map((row) =>
      mapSearchRow(row, memberOrganizationIds.has(row.organization_id)),
    );

    const lastItem = items[items.length - 1];
    const nextCursor =
      hasMore && lastItem
        ? encodeOrganizationSearchCursor({
            intentHash,
            rankScore: lastItem.rankScore,
            organizationId: lastItem.organizationId,
            hmacSecret: this.cursorHmacSecret,
          })
        : null;

    return {
      items,
      nextCursor,
      hasMore,
      intent,
    };
  }

  /** Controller-facing search with pagination envelope and no internal fields. */
  async searchForApi(
    input: SearchOrganizationsInput,
  ): Promise<OrganizationSearchApiResult> {
    const limit = resolvePageSize(input.limit);
    const result = await this.search({ ...input, limit });

    return {
      items: result.items.map((item) => ({
        organizationId: item.organizationId,
        name: item.name,
        organizationType: item.organizationType,
        capability: item.capability,
        verificationBadge: item.verificationBadge,
        matchedLocation: item.matchedLocation,
        distanceMeters: item.distanceMeters,
        viewerRelationship: item.viewerRelationship,
      })),
      pagination: {
        limit,
        hasMore: result.hasMore,
        nextCursor: result.nextCursor,
      },
    };
  }

  private async loadActiveMembershipOrganizationIds(
    viewerUserId: string,
    organizationIds: string[],
  ): Promise<Set<string>> {
    if (organizationIds.length === 0) {
      return new Set();
    }

    const rows = await this.database.db
      .select({ organizationId: memberships.organizationId })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, viewerUserId),
          eq(memberships.status, 'ACTIVE'),
          inArray(memberships.organizationId, organizationIds),
        ),
      );

    return new Set(rows.map((row) => row.organizationId));
  }
}

function hasTextIntent(intent: OrganizationSearchIntent): boolean {
  return (
    intent.nameKeywords.length > 0 ||
    intent.organizationTypes.length > 0 ||
    intent.capability !== null ||
    intent.city !== null ||
    intent.state !== null
  );
}

function resolvePageSize(limit: number | null | undefined): number {
  if (limit === null || limit === undefined) {
    return ORGANIZATION_SEARCH_DEFAULT_PAGE_SIZE;
  }
  if (!Number.isInteger(limit) || limit < 1) {
    return ORGANIZATION_SEARCH_DEFAULT_PAGE_SIZE;
  }
  return Math.min(limit, ORGANIZATION_SEARCH_MAX_PAGE_SIZE);
}

function normalizeOptionalCoordinate(
  value: number | null | undefined,
): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (!Number.isFinite(value)) {
    return null;
  }
  return value;
}

function mapSearchRow(
  row: SearchRow,
  isMember: boolean,
): OrganizationSearchHit {
  const matchedLocation =
    row.matched_location_id &&
    row.matched_city &&
    row.matched_state &&
    row.matched_country
      ? {
          locationId: row.matched_location_id,
          city: row.matched_city,
          state: row.matched_state,
          country: row.matched_country,
        }
      : null;

  return {
    organizationId: row.organization_id,
    name: row.organization_name,
    organizationType: row.organization_type as OrganizationType,
    capability: row.organization_capability as OrganizationCapability,
    verificationBadge:
      row.approved_at === null || row.approved_at === undefined
        ? 'UNVERIFIED'
        : 'VERIFIED',
    matchedLocation,
    distanceMeters: toNullableNumber(row.distance_meters),
    rankScore: toNumber(row.rank_score),
    viewerRelationship: isMember ? 'MEMBER' : 'NO_RELATIONSHIP',
  };
}

function toNumber(value: number | string): number {
  return typeof value === 'number' ? value : Number(value);
}

function toNullableNumber(value: number | string | null): number | null {
  if (value === null) {
    return null;
  }
  return toNumber(value);
}

/**
 * ================================================================
 * ORGANIZATION SEARCH API – COMPLETE LEARNING NOTES
 * ================================================================
 *
 * Example user request:
 *
 * GET /api/v1/organizations/search
 *     ?q=NGO Delhi
 *     &lat=28.6139
 *     &lng=77.2090
 *     &limit=20
 *
 * Overall purpose:
 * User natural language mein organization search karta hai.
 * Backend query ka meaning understand karta hai, relevant
 * organizations database se find karta hai, rank karta hai
 * aur paginated response return karta hai.
 *
 * ================================================================
 * PHASE 1: REQUEST RECEIVING AND VALIDATION
 * ================================================================
 *
 * STEP 1: Frontend sends search request.
 *
 * Input:
 * {
 *   q: "NGO Delhi",
 *   lat: 28.6139,
 *   lng: 77.2090,
 *   limit: 20,
 *   cursor: undefined
 * }
 *
 * STEP 2: SessionAuthGuard
 *
 * - Checks whether user has a valid authenticated session.
 * - Identifies the logged-in user.
 *
 * Example:
 * auth.userId = "user-uuid-123"
 *
 * STEP 3: RateLimitGuard
 *
 * - Checks whether user/IP has exceeded the allowed request rate.
 * - Rejects excessive requests.
 *
 * STEP 4: DTO validation
 *
 * - Validates latitude and longitude.
 * - Both coordinates must be supplied together.
 * - Validates limit (minimum 1, maximum 50).
 * - Validates query parameter formats.
 *
 * STEP 5: Controller forwards data to service.
 *
 * organizationSearch.searchForApi({
 *   q: query.q,
 *   latitude: query.lat,
 *   longitude: query.lng,
 *   limit: query.limit,
 *   cursor: query.cursor,
 *   viewerUserId: auth.userId
 * });
 *
 * Output passed to service:
 * {
 *   q: "NGO Delhi",
 *   latitude: 28.6139,
 *   longitude: 77.2090,
 *   limit: 20,
 *   cursor: undefined,
 *   viewerUserId: "user-uuid-123"
 * }
 *
 *
 * ================================================================
 * PHASE 2: QUERY NORMALIZATION AND INTENT PARSING
 * ================================================================
 *
 * STEP 6: Normalize search query.
 *
 * Function:
 * normalizeLexiconText()
 *
 * Purpose:
 * - Convert text to lowercase.
 * - Remove unnecessary punctuation.
 * - Normalize spaces.
 *
 * Input:
 * "  NGO   Delhi!! "
 *
 * Output:
 * "ngo delhi"
 *
 * STEP 7: Detect nearby intent.
 *
 * Function:
 * detectNearbyIntent()
 *
 * Purpose:
 * Identify whether user wants nearby organizations.
 *
 * Examples:
 * "Restaurant near me"       => nearbyIntent = true
 * "NGO nearby"               => nearbyIntent = true
 * "Food donation aas-paas"   => nearbyIntent = true
 * "NGO Delhi"                => nearbyIntent = false
 *
 * Current example:
 * "NGO Delhi"
 *
 * Output:
 * nearbyIntent = false
 *
 * STEP 8: Match predefined lexicon phrases.
 *
 * Function:
 * matchLexiconSpans()
 *
 * Purpose:
 * Match known organization types, capabilities, cities,
 * states and nearby phrases from the query.
 *
 * Current example:
 * "NGO Delhi"
 *
 * Identified values:
 * organizationType = NGO
 * inferredCapability = RECEIVE
 * city = Delhi
 *
 * STEP 9: Extract remaining name keywords.
 *
 * Purpose:
 * Words not consumed by recognized intent phrases
 * become organization-name search keywords.
 *
 * Example:
 * "Helping Hands NGO Delhi"
 *
 * Extracted:
 * organizationType = NGO
 * city = Delhi
 * nameKeywords = ["helping", "hands"]
 *
 * Current example:
 * "NGO Delhi"
 *
 * Output:
 * nameKeywords = []
 *
 * STEP 10: Build structured search intent.
 *
 * Function:
 * parseOrganizationSearchQuery()
 *
 * Output:
 * {
 *   rawQuery: "NGO Delhi",
 *   normalizedQuery: "ngo delhi",
 *   organizationTypes: ["NGO"],
 *   capability: "RECEIVE",
 *   capabilityExplicit: false,
 *   city: "Delhi",
 *   state: null,
 *   nearbyIntent: false,
 *   nameKeywords: [],
 *   nameTokens: []
 * }
 *
 * IMPORTANT:
 * NGO se RECEIVE capability automatically infer hui hai.
 * capabilityExplicit = false means user ne RECEIVE explicitly
 * search nahi kiya.
 *
 * Inferred capability ranking mein help karegi,
 * lekin separate hard eligibility filter nahi banegi.
 *
 *
 * ================================================================
 * PHASE 3: COORDINATE NORMALIZATION AND INTENT HASH
 * ================================================================
 *
 * STEP 11: Normalize optional coordinates.
 *
 * Function:
 * normalizeOptionalCoordinate()
 *
 * Purpose:
 * Validate and normalize optional latitude/longitude.
 *
 * Input:
 * latitude  = 28.6139
 * longitude = 77.2090
 *
 * STEP 12: Round coordinates.
 *
 * Function:
 * roundSearchCoordinate()
 *
 * Purpose:
 * Round coordinates to 5 decimal places so tiny floating
 * point differences do not unnecessarily change search identity.
 *
 * Example:
 * 28.61391234 => 28.61391
 * 77.20905678 => 77.20906
 *
 * STEP 13: Canonicalize search intent.
 *
 * Function:
 * canonicalizeOrganizationSearchIntent()
 *
 * Purpose:
 * Put search intent fields into a consistent structure.
 * Arrays are sorted where required so equivalent intents
 * generate the same canonical representation.
 *
 * Example canonical data (conceptual):
 * {
 *   organizationTypes: ["NGO"],
 *   capability: "RECEIVE",
 *   capabilityExplicit: false,
 *   city: "Delhi",
 *   state: null,
 *   nearbyIntent: false,
 *   nameKeywords: [],
 *   latitude: 28.6139,
 *   longitude: 77.209
 * }
 *
 * STEP 14: Generate SHA-256 intent hash.
 *
 * Function:
 * hashOrganizationSearchIntent()
 *
 * Flow:
 * Search intent
 *      |
 *      v
 * Canonical JSON
 *      |
 *      v
 * JSON.stringify()
 *      |
 *      v
 * SHA-256
 *      |
 *      v
 * Intent hash (hex string)
 *
 * Example:
 * intentHash = "a1b2c3...64-character-hash"
 *
 * Actual hash depends on the complete canonical JSON.
 *
 * Purpose:
 * Bind pagination cursor to the exact search intent.
 *
 * If user changes NGO Delhi to Restaurant Mumbai,
 * the intent hash will change.
 *
 *
 * ================================================================
 * PHASE 4: CURSOR VALIDATION AND PAGE SIZE
 * ================================================================
 *
 * STEP 15: Check whether cursor exists.
 *
 * First page:
 * cursor = undefined
 *
 * Next page:
 * cursor = "encoded-data.signature"
 *
 * STEP 16: Decode and verify cursor (only if supplied).
 *
 * Function:
 * decodeOrganizationSearchCursor()
 *
 * Cursor payload conceptually contains:
 * {
 *   v: 2,
 *   intentHash: "previous-search-hash",
 *   rankScore: 850.123456,
 *   organizationId: "last-organization-uuid",
 *   exp: 1790000000
 * }
 *
 * Backend verifies:
 * - Cursor format.
 * - HMAC signature.
 * - Expiry time.
 * - Ranking version.
 * - Intent hash matches current search.
 *
 * Invalid signature / expired cursor / different search intent
 * => Invalid cursor error.
 *
 * HMAC protects cursor integrity.
 * SHA-256 intent hash identifies the search intent.
 * These two serve different purposes.
 *
 * STEP 17: Resolve page size.
 *
 * Function:
 * resolvePageSize()
 *
 * Input:
 * requested limit = 20
 *
 * Output:
 * pageSize = 20
 * fetchLimit = 21
 *
 * One extra record is fetched to determine hasMore.
 *
 *
 * ================================================================
 * PHASE 5: SQL QUERY BUILDING AND EXECUTION
 * ================================================================
 *
 * STEP 18: Build SQL query.
 *
 * Function:
 * buildOrganizationSearchQuery()
 *
 * Inputs:
 * - Parsed search intent.
 * - Normalized coordinates.
 * - Optional decoded cursor.
 * - Fetch limit.
 *
 * Current input:
 * organizationTypes = ["NGO"]
 * capability = "RECEIVE"
 * capabilityExplicit = false
 * city = "Delhi"
 * nearbyIntent = false
 * latitude = 28.6139
 * longitude = 77.2090
 * fetchLimit = 21
 *
 * STEP 19: Execute SQL query.
 *
 * Function:
 * database.db.execute(query)
 *
 * PostgreSQL performs filtering, location matching,
 * ranking, ordering and pagination.
 *
 * SQL MINI ALGORITHM:
 *
 * A. USER POINT
 *    - Create optional PostGIS geography point from coordinates.
 *    - If coordinates are missing, skip distance calculation.
 *
 * B. DISCOVERABLE ORGANIZATIONS
 *    - Select only ACTIVE organizations.
 *    - Exclude HOUSEHOLD organizations.
 *
 * C. ACTIVE LOCATIONS
 *    - Retrieve all ACTIVE locations of eligible organizations.
 *    - Calculate distance when user coordinates are available.
 *
 * D. LOCATION FILTERING
 *    - Match explicit city/state intent.
 *    - Match organization type when type intent exists.
 *    - Apply capability as hard filter only when explicit.
 *    - Apply 100 km ST_DWithin boundary only for nearby intent.
 *
 * E. BEST LOCATION SELECTION
 *    - Prefer explicit city match.
 *    - Then nearest distance.
 *    - Then primary location.
 *    - Then stable location ID.
 *    - Organizations without ACTIVE locations get NULL matched location.
 *
 * F. RELEVANCE SCORING
 *    - Exact organization-name match.
 *    - Prefix organization-name match.
 *    - Fuzzy organization-name match.
 *    - Organization type match.
 *    - Capability match.
 *    - City/state match.
 *    - Distance-based soft score.
 *
 * G. SORTING
 *    - rank_score DESC.
 *    - organization_id ASC.
 *
 * H. KEYSET PAGINATION
 *    - First page: no previous cursor condition.
 *    - Next page: use last rank score and organization ID.
 *    - Return records after previous page boundary.
 *
 * I. FETCH LIMIT
 *    - Fetch requested page size + 1.
 *    - Extra row helps calculate hasMore.
 *
 * STEP 20: SQL returns database rows.
 *
 * Example conceptual row:
 * {
 *   organization_id: "org-uuid-1",
 *   name: "Helping Hands Delhi",
 *   organization_type: "NGO",
 *   capability: "RECEIVE",
 *   matched_location_id: "location-uuid-1",
 *   city: "Delhi",
 *   state: "Delhi",
 *   country: "IN",
 *   distance_meters: 2400,
 *   rank_score: 850.123456
 * }
 *
 * This is an illustrative row, not a guaranteed result.
 *
 *
 * ================================================================
 * PHASE 6: PAGINATION AND MEMBERSHIP LOOKUP
 * ================================================================
 *
 * STEP 21: Convert executed result into JS rows.
 *
 * const rows = [...executed] as SearchRow[];
 *
 * Purpose:
 * Materialize database result iterable into a JavaScript array.
 *
 * STEP 22: Determine hasMore.
 *
 * If 21 rows are received:
 * hasMore = true
 * Return only first 20 rows.
 *
 * If 20 or fewer rows are received:
 * hasMore = false
 *
 * STEP 23: Extract organization IDs.
 *
 * Example:
 * organizationIds = [
 *   "org-uuid-1",
 *   "org-uuid-2",
 *   "org-uuid-3"
 * ]
 *
 * STEP 24: Load current user's ACTIVE memberships.
 *
 * Function:
 * loadActiveMembershipOrganizationIds()
 *
 * Purpose:
 * Fetch memberships for all current page organizations
 * in one batch query instead of querying separately per organization.
 *
 * Example:
 * User has ACTIVE membership in:
 * ["org-uuid-1", "org-uuid-3"]
 *
 * STEP 25: Map viewer relationship.
 *
 * For each organization:
 *
 * If organization ID exists in active membership set:
 * viewerRelationship = "MEMBER"
 *
 * Otherwise:
 * viewerRelationship = "NO_RELATIONSHIP"
 *
 *
 * ================================================================
 * PHASE 7: API RESPONSE MAPPING AND CURSOR GENERATION
 * ================================================================
 *
 * STEP 26: Map database rows to API response.
 *
 * Function:
 * mapSearchRow()
 *
 * Internal database row:
 * {
 *   organization_id: "org-uuid-1",
 *   rank_score: 850.123456,
 *   ...
 * }
 *
 * API item:
 * {
 *   organizationId: "org-uuid-1",
 *   name: "Helping Hands Delhi",
 *   organizationType: "NGO",
 *   capability: "RECEIVE",
 *   verificationBadge: "VERIFIED",
 *   matchedLocation: {
 *     locationId: "location-uuid-1",
 *     city: "Delhi",
 *     state: "Delhi",
 *     country: "IN"
 *   },
 *   distanceMeters: 2400,
 *   viewerRelationship: "MEMBER"
 * }
 *
 * STEP 27: Identify last returned item.
 *
 * Example:
 * lastItem = items[items.length - 1]
 *
 * Internal values:
 * lastItem.rankScore = 850.123456
 * lastItem.organizationId = "org-uuid-20"
 *
 * STEP 28: Generate next cursor when hasMore is true.
 *
 * Function:
 * encodeOrganizationSearchCursor()
 *
 * Cursor payload:
 * {
 *   v: 2,
 *   intentHash: currentIntentHash,
 *   rankScore: lastItem.rankScore,
 *   organizationId: lastItem.organizationId,
 *   exp: expiryTimestamp
 * }
 *
 * Flow:
 * Payload JSON
 *      |
 *      v
 * Base64URL encode
 *      |
 *      v
 * HMAC-SHA256 signature
 *      |
 *      v
 * Final signed cursor
 *
 * If hasMore = false:
 * nextCursor = null
 *
 * STEP 29: Remove internal fields.
 *
 * Internal fields such as rankScore and parsed intent
 * are not exposed in the public API response.
 *
 * STEP 30: Return final API response.
 *
 * {
 *   success: true,
 *   message: "Organizations fetched successfully",
 *   data: {
 *     items: [...],
 *     pagination: {
 *       limit: 20,
 *       hasMore: true,
 *       nextCursor: "signed-cursor"
 *     }
 *   }
 * }
 *
 *
 * ================================================================
 * IMPORTANT CONCEPTS
 * ================================================================
 *
 * Parser:
 * Understands what user is searching for.
 *
 * Intent:
 * Structured representation of the search query.
 *
 * Intent hash:
 * Identifies the exact search intent for pagination validation.
 *
 * HMAC:
 * Detects cursor tampering.
 *
 * PostgreSQL:
 * Performs actual database filtering and ranking.
 *
 * PostGIS:
 * Handles geographic location and distance operations.
 *
 * Keyset pagination:
 * Fetches the next page after the previous page boundary.
 *
 * Membership lookup:
 * Identifies the current user's relationship with search results.
 *
 * Ranking:
 * Decides which matching organization should appear first.
 *
 * IMPORTANT ARCHITECTURE:
 *
 * Parser + Intent + Hash + Cursor:
 * Application layer.
 *
 * Candidate filtering + Location matching + Scoring +
 * Ordering + Keyset pagination:
 * PostgreSQL layer.
 *
 * Membership lookup + Response mapping + Next cursor:
 * Application layer.
 *
 * ================================================================
 */
