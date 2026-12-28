import { expect, test } from 'vitest';
import { leadersOf } from './leaders.ts';

const party = (...points: number[]) =>
  points.map((each, i) => ({ seat: `s${i + 1}`, points: each }));

test.each([
  ['nobody before the first points', party(0, 0), []],
  ['nobody in an empty party', party(), []],
  ['whoever has the most', party(5, 12, 7), ['s2']],
  ['everyone who shares the most', party(5, 3, 5), ['s1', 's3']],
])('the crown goes to %s', (_, players, expected) => {
  expect([...leadersOf(players)]).toEqual(expected);
});
