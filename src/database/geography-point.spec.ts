import { sql } from 'drizzle-orm';
import {
  geographyPointFromCoordinates,
  latitudeFromGeography,
  longitudeFromGeography,
} from './geography-point';

describe('geographyPointFromCoordinates', () => {
  it('passes longitude before latitude into ST_MakePoint', () => {
    const longitude = 77.5946;
    const latitude = 12.9716;
    const fragment = geographyPointFromCoordinates(longitude, latitude);
    const serialized = JSON.stringify(fragment);
    const longitudeIndex = serialized.indexOf(String(longitude));
    const latitudeIndex = serialized.indexOf(String(latitude));

    expect(longitudeIndex).toBeGreaterThan(-1);
    expect(latitudeIndex).toBeGreaterThan(longitudeIndex);
  });
});

describe('latitudeFromGeography / longitudeFromGeography', () => {
  it('uses ST_Y for latitude and ST_X for longitude', () => {
    const column = sql`location`;

    expect(JSON.stringify(latitudeFromGeography(column))).toContain('ST_Y');
    expect(JSON.stringify(longitudeFromGeography(column))).toContain('ST_X');
    expect(JSON.stringify(latitudeFromGeography(column))).not.toContain('ST_X');
    expect(JSON.stringify(longitudeFromGeography(column))).not.toContain(
      'ST_Y',
    );
  });
});
