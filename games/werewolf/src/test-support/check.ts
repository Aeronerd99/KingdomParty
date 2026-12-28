import { checkGame } from '@kingdom-party/sdk/testing';
import { expect, test } from 'vitest';
import game from '../index.ts';
import { mixProblem, type Mix } from '../roles.ts';
import { randomBot } from './bots.ts';

/** Every legal mix for this many players. */
export function legalMixes(players: number): Mix[] {
  const upTo = Array.from({ length: players + 1 }, (_, i) => i);
  return upTo
    .flatMap((werewolf) =>
      upTo.flatMap((seer) =>
        upTo.flatMap((doctor) =>
          upTo.flatMap((hunter) =>
            upTo.map((witch) => {
              const villager = players - werewolf - seer - doctor - hunter - witch;
              return { werewolf, villager, seer, doctor, hunter, witch };
            }),
          ),
        ),
      ),
    )
    .filter((mix) => mixProblem(mix, players) === null);
}

/** The other settings, varied out of step with each other. */
const settings = (i: number) => ({
  revealOnDeath: i % 2 === 0,
  showRoles: i % 3 === 0,
  firstNightKill: ['By number of players', 'Yes', 'No'][i % 3],
  narration: ['Silent text', 'App voice', 'Lead reads aloud'][(i % 5) % 3],
  discussionMinutes: 1 + (i % 10),
});

/**
 * One part of the 10,000 bot games. They are split into files because Vitest runs
 * files side by side. Every legal mix is played, as well as Balanced and Random.
 */
export function playBots(players: number, part: number, parts: number, total = 2000): void {
  test(`bots finish ${total / parts} games of ${players}, part ${part} of ${parts}`, () => {
    const mixes = legalMixes(players).map((mix) => ({
      roleMix: 'Custom',
      custom: {
        werewolves: mix.werewolf,
        seers: mix.seer,
        doctors: mix.doctor,
        hunters: mix.hunter,
        witches: mix.witch,
      },
    }));
    const configs = [{ roleMix: 'Balanced' }, { roleMix: 'Random' }, ...mixes];
    const games = total / parts;
    const first = (part - 1) * games;
    expect(total).toBeGreaterThanOrEqual(configs.length);
    const report = checkGame({
      game,
      games,
      seed: first + 1,
      players: { min: players, max: players },
      configs: Array.from({ length: games }, (_, i) => ({
        ...settings(first + i),
        ...configs[(first + i) % configs.length],
      })),
      bot: randomBot,
      // Werewolves see each other's picks, and those who are out see everything.
      mayShare: ({ state, seat, viewer }) =>
        viewer.kind === 'out' ||
        (viewer.kind === 'player' &&
          state.phase === 'choices' &&
          state.roles[seat] === 'werewolf' &&
          state.roles[viewer.seat] === 'werewolf'),
    });
    expect(report.finished).toBe(games);
    expect(report.secretsChecked).toBeGreaterThan(games);
  }, 300_000);
}
