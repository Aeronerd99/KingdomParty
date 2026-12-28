// Plays whole games and, at every moment, changes what a viewer must not know.
// If the viewer's screen changes too, a secret has leaked.
import type { Viewer } from '@kingdom-party/sdk';
import { createRandom, startTestGame } from '@kingdom-party/sdk/testing';
import { expect, test } from 'vitest';
import game, { type State } from './index.ts';
import { randomBot } from './test-support/bots.ts';

const seen = (state: State, viewer: Viewer) => JSON.stringify(game.view(state, viewer));

function viewerFor(state: State, seat: string | null): Viewer {
  if (seat === null) return { kind: 'public' };
  return { kind: game.out!(state).includes(seat) ? 'out' : 'player', seat };
}

/** Whether the rules let this viewer work out something about that player's role. */
function mayKnow(state: State, viewer: Viewer, seat: string): boolean {
  if (viewer.kind === 'out' || state.phase === 'over') return true;
  // A Hunter with an arrow on the string is known to all.
  if (state.shooters.includes(seat)) return true;
  if (state.settings.revealOnDeath && state.deaths.some((death) => death.seat === seat))
    return true;
  if (viewer.kind === 'public') return false;
  const mine = game.view(state, viewer);
  return (
    viewer.seat === seat ||
    mine.findings.some((finding) => finding.seat === seat) ||
    mine.players.some((player) => player.seat === seat && player.role !== null)
  );
}

function checkRoles(state: State, viewer: Viewer): number {
  let checked = 0;
  const hidden = state.seats.filter((seat) => !mayKnow(state, viewer, seat));
  const before = seen(state, viewer);
  for (const a of hidden) {
    for (const b of hidden) {
      if (a >= b || state.roles[a] === state.roles[b]) continue;
      const swapped = { ...state.roles, [a]: state.roles[b]!, [b]: state.roles[a]! };
      expect(seen({ ...state, roles: swapped }, viewer)).toBe(before);
      checked++;
    }
  }
  return checked;
}

/** What others did at night, and why someone died, are secret until the end. */
function checkActions(state: State, viewer: Viewer): void {
  if (viewer.kind === 'out' || state.phase === 'over') return;
  const mine = viewer.kind === 'player' ? viewer.seat : null;
  const role = mine && state.roles[mine];
  const tonight = state.phase === 'choices' || state.phase === 'responses';
  const nights = state.nights.map((night, index) => {
    const current = tonight && index === state.nights.length - 1;
    const scramble = (answers: State['votes'], shared: boolean) =>
      Object.fromEntries(
        Object.entries(answers).map(([seat, answer]) =>
          seat === mine || (shared && answer.task === 'kill')
            ? [seat, answer]
            : [seat, { task: 'suspect' as const, seat: 'somebody' }],
        ),
      );
    return {
      choices: scramble(night.choices, current && role === 'werewolf'),
      responses: scramble(night.responses, false),
      victim: current && role === 'witch' ? night.victim : 'somebody',
    };
  });
  const deaths = state.deaths.map((death) => ({
    ...death,
    cause: death.cause === 'wolves' ? ('poison' as const) : death.cause,
  }));
  const votes = Object.fromEntries(
    Object.entries(state.votes).map(([seat, answer]) => [
      seat,
      seat === mine ? answer : { ...answer, seat: 'somebody' },
    ]),
  );
  expect(seen({ ...state, nights, deaths, votes }, viewer)).toBe(seen(state, viewer));
}

test.each([
  ['Balanced', true],
  ['Balanced', false],
  ['Random', true],
  ['Random', false],
] as const)(
  'no view reveals a hidden role or action (%s, roles revealed on death: %s)',
  (roleMix, revealOnDeath) => {
    let checked = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const players = 4 + (seed % 5);
      const config = { roleMix, revealOnDeath, narration: 'Lead reads aloud' };
      const table = startTestGame({ game, players, config, seed });
      const random = createRandom(seed);
      while (!table.session.result) {
        for (const seat of [null, ...table.state.seats]) {
          const viewer = viewerFor(table.state, seat);
          checked += checkRoles(table.state, viewer);
          checkActions(table.state, viewer);
        }
        const { step } = table.state;
        const mover = table.state.seats
          .filter((seat) => viewerFor(table.state, seat).kind === 'player')
          .map((seat) => ({
            seat,
            move: randomBot({ view: table.view(seat), seat, step, random }),
          }))
          .find(({ move }) => move !== null);
        if (mover?.move) table.move(mover.seat, mover.move.move, mover.move.data);
        else table.advance(table.session.timers[0]!.remainingMs);
      }
    }
    expect(checked).toBeGreaterThan(10_000);
  },
  300_000,
);
