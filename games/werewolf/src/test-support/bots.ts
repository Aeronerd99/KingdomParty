// Players who choose at random, for the bot tests and the balance report.
import type { Bot } from '@kingdom-party/sdk/testing';
import type game from '../index.ts';

export const randomBot: Bot<typeof game> = ({ view: { turn, phase }, random }) => {
  if (!turn || turn.answer) return null;
  const options = turn.choices.filter((seat) => !turn.cannot.includes(seat));
  const seat = options.length > 0 ? random.pick(options) : null;
  switch (phase) {
    case 'choices':
      return seat ? { move: 'choose', data: seat } : null;
    case 'responses': {
      const answers = ['pass', ...(turn.canHeal ? ['heal'] : []), ...(seat ? [{ seat }] : [])];
      return { move: 'respond', data: random.pick(answers) };
    }
    case 'vote':
      return { move: 'vote', data: random.next() < 0.1 ? null : seat };
    case 'shot':
      return { move: 'shoot', data: random.next() < 0.2 ? null : seat };
    default:
      return null;
  }
};
