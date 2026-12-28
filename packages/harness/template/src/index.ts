// The rules. Everyone secretly picks a side, and the bigger side wins.
import { defineGame, z } from '@kingdom-party/sdk';

export const SIDES = ['sun', 'moon'] as const;
type Side = (typeof SIDES)[number];

interface State {
  step: 'pick' | 'reveal' | 'over';
  pickMs: number;
  seats: string[];
  picks: Record<string, Side>;
}

export type View =
  | { phase: 'pick'; picked: number; players: number; yourPick: Side | null }
  | { phase: 'reveal'; sides: Record<Side, string[]>; winner: Side | null };

const pickersOf = (state: State, side: Side) =>
  state.seats.filter((seat) => state.picks[seat] === side);

function findWinner(state: State): Side | null {
  const [sun, moon] = [pickersOf(state, 'sun').length, pickersOf(state, 'moon').length];
  if (sun === moon) return null;
  return sun > moon ? 'sun' : 'moon';
}

function revealIfReady(state: State): State {
  const ready = state.seats.every((seat) => state.picks[seat]);
  return ready ? { ...state, step: 'reveal' } : state;
}

export default defineGame({
  manifest: {
    id: 'my-game',
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 2, max: 16 },
    display: 'optional',
    theme: 'tavern',
    summary: 'Pick a side. The bigger side wins.',
    minutes: 1,
  },

  config: z.object({
    pickSeconds: z.int().min(5).max(120).default(30).describe('Seconds to pick'),
  }),

  moves: { pick: z.enum(SIDES) },

  setup: (_ctx, config, players): State => ({
    step: 'pick',
    pickMs: config.pickSeconds * 1000,
    seats: players.map((player) => player.seat),
    picks: {},
  }),

  reduce(state, event): State {
    switch (event.type) {
      case 'move':
        if (state.step !== 'pick') return state;
        return revealIfReady({ ...state, picks: { ...state.picks, [event.seat]: event.data } });
      case 'timer':
        return { ...state, step: state.step === 'pick' ? 'reveal' : 'over' };
      case 'command': {
        const { command } = event;
        if (command.name !== 'removePlayer') return state;
        const left = { ...state, seats: state.seats.filter((seat) => seat !== command.seat) };
        return state.step === 'pick' ? revealIfReady(left) : left;
      }
      default:
        return state;
    }
  },

  timers(state) {
    if (state.step === 'over') return [];
    const durationMs = state.step === 'pick' ? state.pickMs : 10_000;
    return [{ id: state.step, durationMs, adjustable: true }];
  },

  view(state, viewer): View {
    if (state.step === 'pick') {
      return {
        phase: 'pick',
        picked: state.seats.filter((seat) => state.picks[seat]).length,
        players: state.seats.length,
        yourPick: viewer.kind === 'player' ? (state.picks[viewer.seat] ?? null) : null,
      };
    }
    return {
      phase: 'reveal',
      sides: { sun: pickersOf(state, 'sun'), moon: pickersOf(state, 'moon') },
      winner: findWinner(state),
    };
  },

  result(state) {
    if (state.step !== 'over') return null;
    const winners = pickersOf(state, findWinner(state) ?? 'sun');
    return {
      kind: 'teams',
      winners: findWinner(state) ? winners : [],
      losers: state.seats.filter((seat) => !findWinner(state) || !winners.includes(seat)),
    };
  },
});
