// The smallest possible game: everyone secretly picks a number, and the lowest
// number picked by exactly one player wins.
import { defineGame, z } from '@kingdom-party/sdk';

interface State {
  step: 'pick' | 'reveal' | 'over';
  highest: number;
  pickMs: number;
  seats: string[];
  picks: Record<string, number>;
}

export type View =
  | { phase: 'pick'; highest: number; picked: number; players: number; yourPick: number | null }
  | { phase: 'reveal'; picks: { seat: string; pick: number | null }[]; winner: string | null };

function findWinner({ seats, picks }: State): string | null {
  const unique = seats
    .filter((seat) => seats.filter((other) => picks[other] === picks[seat]).length === 1)
    .flatMap((seat) => (picks[seat] === undefined ? [] : [{ seat, pick: picks[seat] }]));
  return unique.sort((a, b) => a.pick - b.pick)[0]?.seat ?? null;
}

function revealIfReady(state: State): State {
  const ready = state.seats.every((seat) => state.picks[seat] !== undefined);
  return ready ? { ...state, step: 'reveal' } : state;
}

export default defineGame({
  manifest: {
    id: 'reference',
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 2, max: 16 },
    display: 'optional',
    theme: 'castle-hall',
    summary: 'Pick the lowest number that nobody else picks.',
    minutes: 1,
  },

  config: z.object({
    highest: z.int().min(2).max(100).default(10).describe('Highest number allowed'),
    pickSeconds: z.int().min(5).max(120).default(30).describe('Seconds to pick'),
  }),

  moves: { pick: z.int().min(1) },

  setup: (_ctx, config, players): State => ({
    step: 'pick',
    highest: config.highest,
    pickMs: config.pickSeconds * 1000,
    seats: players.map((player) => player.seat),
    picks: {},
  }),

  reduce(state, event): State {
    switch (event.type) {
      case 'move':
        if (state.step !== 'pick' || event.data > state.highest) return state;
        return revealIfReady({ ...state, picks: { ...state.picks, [event.seat]: event.data } });
      case 'timer':
        return { ...state, step: event.id === 'pick' ? 'reveal' : 'over' };
      case 'command': {
        const { command } = event;
        if (command.name !== 'removePlayer' || state.step !== 'pick') return state;
        const seats = state.seats.filter((seat) => seat !== command.seat);
        return revealIfReady({ ...state, seats });
      }
      default:
        return state;
    }
  },

  timers(state) {
    if (state.step === 'pick') {
      return [{ id: 'pick', durationMs: state.pickMs, adjustable: true }];
    }
    return state.step === 'reveal' ? [{ id: 'reveal', durationMs: 10_000, adjustable: true }] : [];
  },

  view(state, viewer): View {
    if (state.step === 'pick') {
      return {
        phase: 'pick',
        highest: state.highest,
        picked: state.seats.filter((seat) => state.picks[seat] !== undefined).length,
        players: state.seats.length,
        yourPick: viewer.kind === 'player' ? (state.picks[viewer.seat] ?? null) : null,
      };
    }
    return {
      phase: 'reveal',
      picks: state.seats.map((seat) => ({ seat, pick: state.picks[seat] ?? null })),
      winner: findWinner(state),
    };
  },

  result(state) {
    if (state.step !== 'over') return null;
    const winner = findWinner(state);
    return {
      kind: 'ranked',
      ranks: state.seats.map((seat) => ({ seat, rank: seat === winner ? 1 : 2 })),
    };
  },
});
