// Bots for the tests, which play in several files so that they run at the same time.
import { checkGame, type CheckReport } from '@kingdom-party/sdk/testing';
import game from './index.ts';

/** What somebody would shout to have this button pressed. */
function orderText(name: string | null, label: string): string {
  if (name === null) return label;
  return /^\d$/.test(label) ? `Set the ${name} to ${label}` : `${label} the ${name}`;
}

/** Plays half of 400 games. Throws if anything goes wrong. */
export function playHalf(part: 0 | 1): CheckReport {
  // Bots shout too: each says its own order, and listens to the others.
  let shouted: Record<string, string> = {};
  let where = '';
  return checkGame({
    game,
    games: 200,
    seed: 1 + part * 200,
    players: { min: 2, max: 8 },
    configs: [{ potions: 1 }, { potions: 2, pace: 'Frantic' }],
    // Orders show by being carried out.
    hasSecrets: false,
    mayShare: () => true,
    bot({ view, seat, step, random }) {
      if (step !== where) [where, shouted] = [step, {}];
      if (view.phase !== 'brew') return null;
      if (view.order) shouted[seat] = view.order.text;
      const heard = Object.values(shouted);
      const moves = view.controls.flatMap(({ id, name, choices }) =>
        choices.map(({ value, label }) => ({
          order: orderText(name, label),
          data: { control: id, value },
        })),
      );
      if (random.next() < 0.03) return { move: 'use', data: random.pick(moves).data };
      const asked = moves.find(({ order }) => heard.includes(order));
      return asked ? { move: 'use', data: asked.data } : null;
    },
  });
}
