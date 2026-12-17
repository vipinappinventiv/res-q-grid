import { sql } from 'drizzle-orm';
import {
  buildOrganizationSearchKeysetPredicate,
  organizationSearchKeysetContinues,
} from './organization-search-keyset';

describe('organization-search-keyset', () => {
  it('continues when rank_score is strictly lower', () => {
    expect(
      organizationSearchKeysetContinues({
        candidateRankScore: 99,
        candidateOrganizationId: '00000000-0000-0000-0000-000000000001',
        lastRankScore: 100,
        lastOrganizationId: 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      }),
    ).toBe(true);
  });

  it('does not continue when rank_score is higher', () => {
    expect(
      organizationSearchKeysetContinues({
        candidateRankScore: 101,
        candidateOrganizationId: '00000000-0000-0000-0000-000000000001',
        lastRankScore: 100,
        lastOrganizationId: '00000000-0000-0000-0000-000000000001',
      }),
    ).toBe(false);
  });

  it('on equal score continues only for greater organization_id', () => {
    const lastId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const nextId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    expect(
      organizationSearchKeysetContinues({
        candidateRankScore: 50,
        candidateOrganizationId: nextId,
        lastRankScore: 50,
        lastOrganizationId: lastId,
      }),
    ).toBe(true);

    expect(
      organizationSearchKeysetContinues({
        candidateRankScore: 50,
        candidateOrganizationId: lastId,
        lastRankScore: 50,
        lastOrganizationId: nextId,
      }),
    ).toBe(false);
  });

  it('builds the mixed-direction SQL predicate (not a tuple comparison)', () => {
    const predicate = buildOrganizationSearchKeysetPredicate({
      lastRankScore: 12.345678,
      lastOrganizationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    });

    const rendered = predicate.toQuery({
      escapeName: (name) => `"${name}"`,
      escapeParam: (index) => `$${index}`,
    });

    expect(rendered.sql).toContain('rank_score < $');
    expect(rendered.sql).toContain('rank_score = $');
    expect(rendered.sql).toContain('organization_id > $');
    expect(rendered.sql).toMatch(/OR/i);
    expect(rendered.sql).not.toMatch(
      /\(\s*rank_score\s*,\s*organization_id\s*\)\s*</,
    );
  });

  it('accepts custom column expressions', () => {
    const predicate = buildOrganizationSearchKeysetPredicate({
      lastRankScore: 1,
      lastOrganizationId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      rankScoreColumn: sql`scored.rank_score`,
      organizationIdColumn: sql`scored.organization_id`,
    });

    const rendered = predicate.toQuery({
      escapeName: (name) => `"${name}"`,
      escapeParam: (index) => `$${index}`,
    });

    expect(rendered.sql).toContain('scored.rank_score');
    expect(rendered.sql).toContain('scored.organization_id');
  });
});
