import { describe, expect, test } from 'vitest';
import { isTruth, sameIdea, tidy } from './meanings.ts';
import { WORDS } from './words.ts';

describe('the word list', () => {
  test('has at least 200 different words', () => {
    expect(new Set(WORDS.map(({ word }) => word)).size).toBe(WORDS.length);
    expect(WORDS.length).toBeGreaterThanOrEqual(200);
  });

  test('recognizes every real meaning, and never takes it for another word’s', () => {
    const wrong = WORDS.flatMap((entry) =>
      WORDS.filter(({ meaning }) => isTruth(meaning, entry) !== (meaning === entry.meaning)).map(
        ({ meaning }) => `${entry.word}: ${meaning}`,
      ),
    );
    expect(wrong).toEqual([]);
  });

  test('has no two meanings alike, since other words’ meanings fill the gaps', () => {
    const alike = WORDS.flatMap((one, i) =>
      WORDS.slice(i + 1)
        .filter((two) => sameIdea(one.meaning, two.meaning))
        .map((two) => `${one.word}, ${two.word}`),
    );
    expect(alike).toEqual([]);
  });

  test('gives nothing away by its style', () => {
    for (const { word, kind, meaning } of WORDS) {
      expect(meaning.length, word).toBeLessThanOrEqual(90);
      expect(tidy(tidy(meaning)), word).toBe(tidy(meaning));
      if (kind === 'verb') expect(meaning, word).toMatch(/^to /);
    }
  });
});

describe('comparing meanings', () => {
  const entry = (word: string) => WORDS.find((each) => each.word === word)!;

  test.each([
    ['bumbershoot', 'Umbrella!'],
    ['petrichor', 'that nice scent after it rains'],
    ['clowder', 'lots of cats'],
    ['planchette', 'a thing used in a SEANCE'],
    ['prie-dieu', 'somewhere to pray'],
  ])('%s: “%s” counts as the real meaning', (word, text) => {
    expect(isTruth(text, entry(word))).toBe(true);
  });

  test.each([
    ['bumbershoot', 'a plant that grows in the shade'],
    ['clowder', 'a way to catch cattle'],
    ['petrichor', 'a dance for rain'],
  ])('%s: “%s” does not', (word, text) => {
    expect(isTruth(text, entry(word))).toBe(false);
  });

  test('small words, order, plurals, capitals and accents do not make a new idea', () => {
    expect(sameIdea('A hat for a horse', 'the horse’s hats')).toBe(true);
    expect(sameIdea('café', 'CAFE.')).toBe(true);
    expect(sameIdea('a hat for a horse', 'a hat for a cow')).toBe(false);
    expect(sameIdea('???', '!!!')).toBe(false);
    expect(sameIdea('???', '???')).toBe(true);
  });

  test('every answer is shown in one style', () => {
    expect(tidy('  a   small hat. ')).toBe('A small hat');
    expect(tidy('A SMALL HAT!!')).toBe('A small hat');
    expect(tidy('“a small hat”')).toBe('A small hat');
    expect(tidy('???')).toBe('???');
  });
});
