// Bots for the tests, which play in several files so that they run at the same time.
import { checkGame, type CheckReport } from '@kingdom-party/sdk/testing';
import game from './index.ts';

/** Plays a quarter of 1,000 games. Throws if anything goes wrong. */
export function playQuarter(part: 0 | 1 | 2 | 3): CheckReport {
  return checkGame({
    game,
    games: 250,
    seed: 1 + part * 250,
    players: { min: 4, max: 8 },
    configs: [{ rounds: 1 }, { rounds: 2, readAloud: true }],
    bot({ view, random }) {
      if (view.phase === 'write') {
        const slot = view.yours?.findIndex(({ answer }) => answer === null) ?? -1;
        if (slot < 0) return null;
        return { move: 'write', data: { slot, text: random.pick(['zog', 'zag', 'zig?']) } };
      }
      if (view.phase !== 'judge' || !view.judging) return null;
      const { answers, matches, favorite } = view;
      const side = answers.findIndex((text, i) => text !== null && matches[i] === null);
      if (side >= 0) {
        const free = view.choices.map((_, role) => role).filter((role) => !matches.includes(role));
        return { move: 'match', data: { side, role: random.pick(free) } };
      }
      if (favorite === null && !answers.includes(null)) {
        return { move: 'favorite', data: random.int(0, 1) };
      }
      return null;
    },
  });
}
