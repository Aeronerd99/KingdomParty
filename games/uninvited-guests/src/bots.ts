// Bots for the tests, which play in two files so that they run at the same time.
import { checkGame, type CheckReport } from '@kingdom-party/sdk/testing';
import game from './index.ts';

/** Plays half of 1,000 games. Throws if anything goes wrong. */
export function playHalf(part: 0 | 1): CheckReport {
  const seed = 1 + part * 500;
  const options = {
    game,
    // Everyone may see how many are ready.
    mayShare: ({ state }) => state.phase === 'arrive' || state.phase === 'feast',
    bot({ view, random }) {
      switch (view.phase) {
        case 'arrive':
          return view.yourReady ? null : { move: 'ready', data: true };
        case 'feast':
          // Mostly they talk, so that decrees and clues get their turn.
          if (random.next() < 0.9) return null;
          return random.next() < 0.3
            ? { move: 'ideas', data: true }
            : { move: 'ready', data: !view.yourReady };
        case 'vote':
          if (view.haveVoted) return null;
          return {
            move: 'vote',
            data: random.pick(view.mayTrust ? [null, ...view.choices] : view.choices),
          };
        case 'guess':
          return view.options && { move: 'guess', data: random.pick(view.options).value };
        default:
          return null;
      }
    },
  } satisfies Partial<Parameters<typeof checkGame<typeof game>>[0]>;
  const some = checkGame({
    ...options,
    games: 400,
    seed,
    players: { min: 4, max: 8 },
    configs: [{}, { rounds: 5, clues: true }, { rounds: 1, decrees: false }],
  });
  const crowded = checkGame({
    ...options,
    games: 100,
    seed: seed + 400,
    players: { min: 7, max: 8 },
    configs: [{ twoIntruders: true, clues: true }],
  });
  return {
    finished: some.finished + crowded.finished,
    secretsChecked: some.secretsChecked + crowded.secretsChecked,
  };
}
