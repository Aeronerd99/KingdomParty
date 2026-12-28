// Bots for the tests, which play in four files so that they run at the same time.
import { checkGame, type CheckReport } from '@kingdom-party/sdk/testing';
import game from './index.ts';

/** Plays a quarter of 1,000 games. Throws if anything goes wrong. */
export function playQuarter(part: 0 | 1 | 2 | 3): CheckReport {
  const seed = 1 + part * 250;
  const options = {
    game,
    bot({ view, random }) {
      switch (view.phase) {
        case 'count':
          return view.yours === null
            ? { move: 'number', data: random.int(0, Math.min(view.most, 20)) }
            : null;
        case 'guess':
          return view.yours === null ? { move: 'guess', data: random.int(0, 2000) } : null;
        case 'bet': {
          if (view.yours) return null;
          const banner = () => random.int(0, view.banners.length - 1);
          const first = random.int(0, Math.min(10, view.gold));
          const second = random.int(0, Math.min(10, view.gold) - first);
          const left = view.gold - first - second;
          const stake =
            view.mayStake && left > 0 && random.next() < 0.5
              ? { banner: banner(), gold: random.int(1, left) }
              : null;
          return {
            move: 'bet',
            data: {
              on: [first, second]
                .filter((gold) => gold > 0)
                .map((gold) => ({ banner: banner(), gold })),
              stake,
            },
          };
        }
        default:
          return null;
      }
    },
  } satisfies Partial<Parameters<typeof checkGame<typeof game>>[0]>;
  const some = checkGame({
    ...options,
    games: 175,
    seed,
    players: { min: 4, max: 8 },
    configs: [{}, { questions: 9 }, { questions: 5, doubleOrNothing: false }],
  });
  const forged = checkGame({
    ...options,
    games: 75,
    seed: seed + 175,
    players: { min: 5, max: 8 },
    configs: [{ forger: true }],
  });
  return {
    finished: some.finished + forged.finished,
    secretsChecked: some.secretsChecked + forged.secretsChecked,
  };
}
