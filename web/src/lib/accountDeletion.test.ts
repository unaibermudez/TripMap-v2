import { describe, expect, it } from 'vitest';
import { emailMatches } from '@/lib/accountDeletion';

describe('emailMatches', () => {
  it('ignora mayúsculas y espacios alrededor', () => {
    expect(emailMatches('  Ana@Example.com ', 'ana@example.com')).toBe(true);
  });

  it('no acepta otro email ni uno vacío', () => {
    expect(emailMatches('otra@example.com', 'ana@example.com')).toBe(false);
    expect(emailMatches('', 'ana@example.com')).toBe(false);
  });
});
