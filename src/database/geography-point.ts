import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/**
 * Builds a PostGIS geography(Point, 4326) value.
 * Point argument order is longitude first, then latitude.
 */
export function geographyPointFromCoordinates(
  longitude: number,
  latitude: number,
): SQL {
  return sql`ST_SetSRID(ST_MakePoint(${longitude}::double precision, ${latitude}::double precision), 4326)::geography`;
}

/**
 * Extracts latitude (Y) from a geography(Point, 4326) column.
 * PostGIS: X = longitude, Y = latitude.
 */
export function latitudeFromGeography(column: SQLWrapper): SQL<number> {
  return sql<number>`ST_Y(${column}::geometry)`.mapWith(Number);
}

/**
 * Extracts longitude (X) from a geography(Point, 4326) column.
 * PostGIS: X = longitude, Y = latitude.
 */
export function longitudeFromGeography(column: SQLWrapper): SQL<number> {
  return sql<number>`ST_X(${column}::geometry)`.mapWith(Number);
}
