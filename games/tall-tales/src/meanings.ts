// Comparing and tidying what players write.
import type { Entry } from './words.ts';

const SMALL_WORDS = new Set(
  'a an the of to for in on at by with and or is it its that which who someone something when s'.split(
    ' ',
  ),
);

/** Lower-case words, without accents or punctuation. */
const wordsIn = (text: string): string[] =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether the text says what the word really means. */
export function isTruth(text: string, { key }: Pick<Entry, 'key'>): boolean {
  const words = wordsIn(text);
  const says = (choice: string) =>
    choice.endsWith('.')
      ? words.includes(choice.slice(0, -1))
      : words.some((word) => word.startsWith(choice));
  return key.split(' ').every((group) => group.split('|').some(says));
}

/** Whether two answers say the same thing, apart from small words, order and plurals. */
export const sameIdea = (one: string, two: string) => ideaOf(one) === ideaOf(two);

function ideaOf(text: string): string {
  const words = wordsIn(text)
    .filter((word) => !SMALL_WORDS.has(word))
    .map((word) => (word.length > 3 ? word.replace(/s$/, '') : word));
  // Nothing but small words or symbols: compare it as it was written.
  return words.length > 0 ? [...new Set(words)].sort().join(' ') : text.trim().toLowerCase();
}

/** One style for every answer, so that nobody is known by their capitals or full stops. */
export function tidy(text: string): string {
  const spaced = text.replace(/\s+/g, ' ').trim();
  const bare = spaced.replace(/^["'“”‘’\s]+|["'“”‘’.!?,;:…\s]+$/gu, '') || spaced;
  const calm = bare.length > 3 && bare === bare.toUpperCase() ? bare.toLowerCase() : bare;
  return calm.charAt(0).toUpperCase() + calm.slice(1);
}
