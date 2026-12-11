import { normalizeEmail, normalizeFullName, normalizePhone } from './normalize';

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Ada@Example.COM ')).toBe('ada@example.com');
  });
});

describe('normalizePhone', () => {
  it('keeps a valid E.164 number', () => {
    expect(normalizePhone('+14155552671')).toBe('+14155552671');
  });

  it('strips separators and converts a 00 prefix', () => {
    expect(normalizePhone('00 1 (415) 555-2671')).toBe('+14155552671');
  });

  it('rejects numbers that are not E.164', () => {
    expect(() => normalizePhone('4155552671')).toThrow('INVALID_PHONE');
    expect(() => normalizePhone('+0123')).toThrow('INVALID_PHONE');
  });
});

describe('normalizeFullName', () => {
  it('trims and collapses internal whitespace', () => {
    expect(normalizeFullName('  Ada   Lovelace  ')).toBe('Ada Lovelace');
  });
});
