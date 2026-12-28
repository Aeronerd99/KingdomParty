import { expect, test } from 'vitest';
import { FACTS } from './facts.ts';
import { TABLE } from './table.ts';

const ONES =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

/** The ways in which an article may write a number. */
function written(value: number): string[] {
  const forms = [String(value), value.toLocaleString('en-US')];
  if (value < 20) forms.push(ONES[value]!);
  else if (value < 100) {
    const ten = TENS[Math.floor(value / 10) - 2]!;
    forms.push(value % 10 === 0 ? ten : `${ten}-${ONES[value % 10]}`);
  }
  if (value === 100) forms.push('hundred');
  if (value >= 1e6) forms.push(`${value / 1e6} million`);
  return forms;
}

test('there are at least 300 facts and 120 questions about the table, all different', () => {
  expect(FACTS.length).toBeGreaterThanOrEqual(300);
  expect(TABLE.length).toBeGreaterThanOrEqual(120);
  const questions = [...FACTS, ...TABLE].map(([question]) => question);
  expect(new Set(questions).size).toBe(questions.length);
  for (const question of questions) expect(question).toMatch(/^[A-Z].{10,130}$/);
});

test('every fact has a whole answer, a source, and a quote that holds the answer', () => {
  for (const [question, answer, article, revision, quote] of FACTS) {
    expect(Number.isInteger(answer) && answer > 0, question).toBe(true);
    expect(article.length, question).toBeGreaterThan(2);
    expect(revision, question).toBeGreaterThan(1e6);
    const words = quote.toLowerCase();
    const holds = written(answer).some((form) =>
      new RegExp(`(?<![\\w.,])${form}(?!\\w|[.,]\\d)`).test(words),
    );
    expect(holds, `${question} ${quote}`).toBe(true);
  }
});

test('no question gives its own answer away', () => {
  for (const [question, answer] of FACTS) {
    expect(question.match(/\d[\d,]*/g) ?? [], question).not.toContain(String(answer));
  }
});

test('years are asked for as years, so that they are written without a comma', () => {
  for (const [question] of FACTS) {
    if (/what year/i.test(question)) expect(question).toMatch(/^In what year/);
  }
});

test('everyone may give a number for the table, and none is out of bounds', () => {
  for (const [question, most] of TABLE) {
    expect(most, question).toBeGreaterThanOrEqual(5);
    expect(most, question).toBeLessThanOrEqual(1000);
  }
});
