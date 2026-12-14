import { getTableConfig } from 'drizzle-orm/pg-core';
import { users } from './users';

describe('users Super Admin uniqueness', () => {
  it('defines a partial unique index for a single SUPER_ADMIN', () => {
    const config = getTableConfig(users);
    const index = config.indexes.find(
      (entry) => entry.config.name === 'users_single_super_admin_idx',
    );

    expect(index).toBeDefined();
    expect(index?.config.unique).toBe(true);
    expect(sqlChunksInclude(index?.config.where, 'SUPER_ADMIN')).toBe(true);
  });
});

function sqlChunksInclude(value: unknown, needle: string): boolean {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('queryChunks' in value)
  ) {
    return false;
  }

  const chunks = (value as { queryChunks: unknown[] }).queryChunks;
  return chunks.some((chunk) => {
    if (typeof chunk === 'string') {
      return chunk.includes(needle);
    }

    if (Array.isArray(chunk)) {
      return chunk.some(
        (part) => typeof part === 'string' && part.includes(needle),
      );
    }

    if (
      typeof chunk === 'object' &&
      chunk !== null &&
      'value' in chunk &&
      Array.isArray(chunk.value)
    ) {
      return (chunk as { value: unknown[] }).value.some(
        (part) => typeof part === 'string' && part.includes(needle),
      );
    }

    return false;
  });
}
