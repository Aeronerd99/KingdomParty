import { describe, expect, test } from 'vitest';
import { PAIR_COUNT, PLACES, twinOf, WANDERERS } from './places.ts';
import { DECREES, QUESTIONS } from './talk.ts';

const different = (list: string[]) =>
  expect(new Set(list.map((each) => each.toLowerCase())).size).toBe(list.length);

describe('the places', () => {
  test('there are 24, in pairs that point at each other', () => {
    expect(PLACES).toHaveLength(24);
    expect(PAIR_COUNT).toBe(12);
    different(PLACES.map(({ name }) => name));
    PLACES.forEach((_, place) => {
      expect(twinOf(place)).not.toBe(place);
      expect(twinOf(twinOf(place))).toBe(place);
    });
  });

  test('each has five guests of its own, all different', () => {
    for (const { guests } of PLACES) expect(guests).toHaveLength(5);
    different([...PLACES.flatMap(({ guests }) => guests), ...WANDERERS]);
    expect(WANDERERS.length).toBeGreaterThanOrEqual(10);
  });

  test('no guest is also a character that players can choose', () => {
    const roster =
      /\b(knight|mage|bard|rogue|blacksmith|jester|squire|monk|orc|elf|elve|assassin|dwarf|dwarve|goblin|vampire|alchemist)s?\b/i;
    for (const guest of [...PLACES.flatMap(({ guests }) => guests), ...WANDERERS]) {
      expect(guest).not.toMatch(roster);
    }
  });
});

describe('the talk', () => {
  test('there are at least 40 questions and 24 decrees, all different and short', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(40);
    expect(DECREES.length).toBeGreaterThanOrEqual(24);
    different(QUESTIONS);
    different(DECREES);
    for (const text of [...QUESTIONS, ...DECREES]) expect(text.length).toBeLessThanOrEqual(70);
  });

  test('none names a place', () => {
    const words = PLACES.flatMap(({ name }) => name.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
    for (const text of [...QUESTIONS, ...DECREES]) {
      const said = text.toLowerCase().match(/\p{L}+/gu) ?? [];
      expect(said.filter((word) => words.includes(word))).toEqual([]);
    }
  });
});
