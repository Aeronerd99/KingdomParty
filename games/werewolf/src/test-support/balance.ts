// Simulates the Balanced role sets, for the balance report and its test.
import type { Random } from '@kingdom-party/sdk';
import { createRandom, testPlayers } from '@kingdom-party/sdk/testing';
import game, { type State, type View } from '../index.ts';
import type { Side } from '../roles.ts';
import { randomBot } from './bots.ts';

/** The village's share of wins in RULES.md, in percent. */
export const PLANNED = [
  [4, 48],
  [5, 51],
  [6, 56],
  [7, 54],
  [8, 50],
] as const;

/** Acts at random, but the Seer checks someone new and the Witch wastes no potion. */
function act(view: View, seat: string, step: string, random: Random) {
  const { turn } = view;
  if (!turn) return null;
  const others = turn.choices.filter((each) => !turn.cannot.includes(each));
  if (turn.task === 'see') {
    const known = new Set(view.findings.map((finding) => finding.seat));
    const unknown = others.filter((each) => !known.has(each));
    if (unknown.length > 0) return { move: 'choose', data: random.pick(unknown) };
  }
  if (turn.canHeal) return { move: 'respond', data: 'heal' };
  if (turn.task === 'poison') return { move: 'respond', data: { seat: random.pick(others) } };
  return randomBot({ view, seat, step, random });
}

/**
 * One game, without the engine because that is much faster. The village votes as one:
 * for a living wolf that a living Seer has found, or else for anyone at random.
 */
function simulate(players: number, seed: number): Side {
  const random = createRandom(seed);
  const ctx = { now: 0, random };
  const seats = testPlayers(players).map(({ seat }) => seat);
  let state: State = game.setup(ctx, game.config.parse({}), testPlayers(players));
  const viewOf = (seat: string) => game.view(state, { kind: 'player', seat });

  while (!state.winner) {
    const { step, phase } = state;
    const out = game.out!(state);
    const awake = random.shuffle(seats.filter((seat) => !out.includes(seat)));
    if (phase === 'vote') {
      const findings = awake.flatMap((seat) => viewOf(seat).findings);
      const found = findings.find(({ seat, wolf }) => wolf && awake.includes(seat));
      const target = found?.seat ?? random.pick(awake);
      for (const seat of awake) {
        const data = seat === target ? null : target;
        state = game.reduce(state, { type: 'move', seat, move: 'vote', data }, ctx);
      }
      continue;
    }
    for (const seat of awake) {
      if (state.step !== step) break;
      const move = act(viewOf(seat), seat, step, random);
      if (move) state = game.reduce(state, { type: 'move', seat, ...move } as never, ctx);
    }
    if (state.step === step) state = game.reduce(state, { type: 'timer', id: step }, ctx);
  }
  return state.winner;
}

/** How often the village wins, in percent. */
export function villageWins(players: number, games: number): number {
  let wins = 0;
  for (let seed = 1; seed <= games; seed++) if (simulate(players, seed) === 'village') wins++;
  return (100 * wins) / games;
}
