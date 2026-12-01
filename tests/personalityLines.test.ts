import { describe, expect, it } from 'vitest';
import { pickPersonalityLine } from '../src/data/personalityLines';

describe('personalityLines', () => {
  it('returns non-empty lines and avoids repeating the exact same line back-to-back', () => {
    const constantRng = () => 0;
    const first = pickPersonalityLine('click', constantRng);
    const second = pickPersonalityLine('click', constantRng);

    expect(first.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    expect(second).not.toBe(first);
  });
});
