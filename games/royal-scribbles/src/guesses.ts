import { WORDS } from './words.ts';

/** Leaves only what matters: no capitals, accents, punctuation, spaces, article or plural. */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .replace(/^(a|an|the) +/, '')
    .replace(/ /g, '')
    .replace(/s$/, '');
}
const KNOWN = new Set(WORDS.flat().map(plain));

/** Whether a guess names the word. Small spelling mistakes are forgiven. */
export function isRight(guess: string, card: number): boolean {
  const said = plain(guess);
  if (said === '') return false;
  const answers = WORDS[card]!.map(plain);
  if (answers.includes(said)) return true;
  // A horse is not a misspelled house.
  if (KNOWN.has(said)) return false;
  return answers.some((answer) => {
    const allowed = answer.length >= 9 ? 2 : answer.length >= 5 ? 1 : 0;
    return allowed > 0 && mistakes(said, answer) <= allowed;
  });
}

/** How many letters must be added, dropped, changed or swapped with a neighbor. */
function mistakes(from: string, to: string): number {
  let older: number[] = [];
  let previous = Array.from({ length: to.length + 1 }, (_, i) => i);
  for (let i = 1; i <= from.length; i++) {
    const row = [i];
    for (let j = 1; j <= to.length; j++) {
      const same = from[i - 1] === to[j - 1];
      let best = Math.min(row[j - 1]! + 1, previous[j]! + 1, previous[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1]) {
        best = Math.min(best, older[j - 2]! + 1);
      }
      row.push(best);
    }
    [older, previous] = [previous, row];
  }
  return previous[to.length]!;
}
