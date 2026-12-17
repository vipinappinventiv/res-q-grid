import type {
  OrganizationCapability,
  OrganizationType,
} from '../organization-participation.catalog';

/**
 * Deterministic query understanding produced before any database access.
 * Coordinates are optional request context, not parsed from `q`.
 */
export interface OrganizationSearchIntent {
  rawQuery: string;
  normalizedQuery: string;
  /** Empty means no type filter from the query text. */
  organizationTypes: OrganizationType[];
  /**
   * Capability for ranking (may be inferred from a detected type).
   * Eligibility must use {@link capabilityExplicit}, not inferred alone.
   */
  capability: OrganizationCapability | null;
  /** True only when the query text contained an explicit capability phrase. */
  capabilityExplicit: boolean;
  city: string | null;
  state: string | null;
  nearbyIntent: boolean;
  /** Remaining tokens joined for name matching (may be empty). */
  nameKeywords: string;
  nameTokens: string[];
}

/** Inputs required to hash pagination intent consistently with parse + coords. */
export interface OrganizationSearchIntentHashInput {
  intent: OrganizationSearchIntent;
  latitude: number | null;
  longitude: number | null;
}

export interface OrganizationSearchRankInput {
  organizationId: string;
  organizationName: string;
  organizationType: OrganizationType;
  capability: OrganizationCapability;
  matchedCity: string | null;
  matchedState: string | null;
  /** Null when the request has no coordinates or no matched location. */
  distanceMeters: number | null;
  intent: OrganizationSearchIntent;
}

export interface OrganizationSearchRankResult {
  rankScore: number;
  organizationId: string;
}

export interface OrganizationSearchCursorPayload {
  /** Cursor schema / ranking version. */
  v: number;
  intentHash: string;
  rankScore: number;
  organizationId: string;
  /** Unix epoch seconds when the cursor expires. */
  exp: number;
}
