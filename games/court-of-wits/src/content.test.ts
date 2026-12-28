import { describe, expect, test } from 'vitest';
import { PROMPTS } from './prompts.ts';
import { ROLES, avoidFor, saysRole } from './roles.ts';

describe('the roles', () => {
  test('there are 24, each with a word of its own to avoid', () => {
    expect(ROLES).toHaveLength(24);
    expect(new Set(ROLES.map(avoidFor)).size).toBe(24);
  });

  test('none is also a character that players can choose', () => {
    const roster =
      'knight mage bard rogue blacksmith jester squire monk orc elf assassin dwarf goblin vampire alchemist';
    for (const role of ROLES) expect(roster.split(' ')).not.toContain(avoidFor(role));
  });

  test.each([
    ['Nun', 'The NUN did it', true],
    ['Nun', 'my nun’s hat', true],
    ['Nun', 'All the nuns!', true],
    ['Nun', 'None of the above', false],
    ['Tax Collector', 'Is that tax-free?', false],
    ['Tax Collector', 'Ask the collector', true],
  ])('%s: “%s”', (name, text, expected) => {
    expect(
      saysRole(
        text,
        ROLES.find((role) => role.name === name)!,
      ),
    ).toBe(expected);
  });
});

describe('the prompts', () => {
  test('there are at least 150, all different and short', () => {
    expect(PROMPTS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(PROMPTS.map((prompt) => prompt.toLowerCase())).size).toBe(PROMPTS.length);
    for (const prompt of PROMPTS) expect(prompt.length, prompt).toBeLessThanOrEqual(90);
  });

  test('none names a role, which would suit one player more than the other', () => {
    const named = PROMPTS.filter((prompt) => ROLES.some((role) => saysRole(prompt, role)));
    expect(named).toEqual([]);
  });
});
