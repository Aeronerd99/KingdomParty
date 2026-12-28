import { startTestGame } from '@kingdom-party/sdk/testing';
import { describe, expect, test } from 'vitest';
import game from './index.ts';
import { ROLES, sideOf, type Role } from './roles.ts';
import { deal } from './test-support/table.ts';

const begin = (players: number, config: object = {}, seed = 1) =>
  startTestGame({ game, players, config, seed });
const rolesIn = (players: number, config: object = {}, seed = 1) => {
  const roles = Object.values(begin(players, config, seed).state.roles);
  return Object.fromEntries(
    ROLES.map((role) => [role, roles.filter((each) => each === role).length]),
  ) as Record<Role, number>;
};
const custom = (counts: object) => ({ roleMix: 'Custom', custom: counts });

describe('role sets', () => {
  test.each([
    [4, { werewolf: 1, seer: 1, doctor: 1, hunter: 0, witch: 0, villager: 1 }],
    [5, { werewolf: 1, seer: 1, doctor: 1, hunter: 0, witch: 0, villager: 2 }],
    [6, { werewolf: 2, seer: 1, doctor: 1, hunter: 0, witch: 1, villager: 1 }],
    [7, { werewolf: 2, seer: 1, doctor: 1, hunter: 0, witch: 1, villager: 2 }],
    [8, { werewolf: 2, seer: 1, doctor: 1, hunter: 1, witch: 1, villager: 2 }],
  ])('Balanced for %i players is the set in the rules', (players, expected) => {
    expect(rolesIn(players)).toEqual(expected);
  });

  test('Balanced stays a legal mix up to 16 players', () => {
    for (let players = 9; players <= 16; players++) {
      const { werewolf, villager } = rolesIn(players);
      expect(werewolf * 2).toBeLessThan(players);
      expect(villager).toBeGreaterThanOrEqual(0);
    }
  });

  test('Custom uses the counts given, and villagers fill the rest', () => {
    const counts = { werewolves: 2, seers: 2, doctors: 0, hunters: 1, witches: 0 };
    expect(rolesIn(8, custom(counts))).toEqual({
      ...{ werewolf: 2, seer: 2, doctor: 0, hunter: 1, witch: 0, villager: 3 },
    });
  });

  test('Custom may have more than one of any role', () => {
    const counts = { werewolves: 2, seers: 2, doctors: 2, hunters: 2, witches: 2 };
    expect(rolesIn(10, custom(counts))).toMatchObject({ seer: 2, doctor: 2, hunter: 2, witch: 2 });
  });

  test('werewolves must be fewer than half the players', () => {
    expect(() => begin(4, custom({ werewolves: 2 }))).toThrow('2 is too many for 4 players');
    expect(() => begin(5, custom({ werewolves: 2 }))).not.toThrow();
  });

  test('there must be at least one werewolf', () => {
    expect(game.config.safeParse(custom({ werewolves: 0 })).success).toBe(false);
  });

  test('there cannot be more roles than players', () => {
    expect(() => begin(4, custom({ werewolves: 1, seers: 2, doctors: 2 }))).toThrow(
      '5 roles for 4 players',
    );
  });

  test('Random draws a legal mix, and not always the same one', () => {
    const drawn = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      const players = 4 + (seed % 5);
      const mix = rolesIn(players, { roleMix: 'Random' }, seed);
      expect(mix.werewolf).toBeGreaterThanOrEqual(1);
      expect(mix.werewolf * 2).toBeLessThan(players);
      drawn.add(JSON.stringify(mix));
    }
    expect(drawn.size).toBeGreaterThan(50);
  });

  test('roles are dealt at random', () => {
    const wolves = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) wolves.add(deal(4, {}, {}, seed).one('werewolf'));
    expect(wolves.size).toBe(4);
  });
});

describe('role reveal', () => {
  test('each player sees their own role and side', () => {
    const table = begin(8);
    for (const seat of table.state.seats) {
      const role = table.state.roles[seat]!;
      expect(table.view(seat).me).toEqual({ role, side: sideOf(role) });
    }
    expect(table.view(null).me).toBeNull();
  });

  test('werewolves know the other werewolves, and nobody else does', () => {
    const table = deal(8, { werewolves: 3, seers: 1 });
    const wolves = table.all('werewolf');
    const wolvesSeenBy = (seat: string | null) =>
      table
        .view(seat)
        .players.filter(({ role }) => role === 'werewolf')
        .map((player) => player.seat);
    for (const wolf of wolves) expect(wolvesSeenBy(wolf)).toEqual(wolves);
    for (const seat of [null, table.one('seer'), ...table.all('villager')]) {
      expect(wolvesSeenBy(seat)).toEqual([]);
    }
  });

  test('it gives way to the first night', () => {
    const table = begin(4);
    expect(table.view(null)).toMatchObject({ phase: 'roles', day: 0 });
    table.advance(30_000);
    expect(table.view(null)).toMatchObject({ phase: 'choices', day: 1 });
  });
});

describe('setup options', () => {
  test('the role list is shown by default', () => {
    expect(begin(4).view(null).roleList).toEqual([
      { role: 'werewolf', count: 1 },
      { role: 'villager', count: 1 },
      { role: 'seer', count: 1 },
      { role: 'doctor', count: 1 },
    ]);
  });

  test('with Random and the list hidden, nobody knows which powers are in play', () => {
    const table = begin(8, { roleMix: 'Random', showRoles: false });
    for (const seat of [null, ...table.state.seats]) {
      expect(table.view(seat).roleList).toBeNull();
    }
  });

  test('roles are revealed on death by default', () => {
    const table = deal(6);
    const [victim] = table.all('villager');
    table.night({ kill: victim! });
    expect(table.view(null).players.find(({ seat }) => seat === victim)?.role).toBe('villager');
  });

  test('roles can stay hidden on death, until the game is over', () => {
    const table = deal(5, {}, { revealOnDeath: false });
    const [victim, other] = table.all('villager');
    table.night({ kill: victim! });
    for (const seat of [null, other!, table.one('werewolf')]) {
      const seen = table.view(seat).players.find((player) => player.seat === victim);
      expect(seen).toMatchObject({ alive: false, role: null });
    }
    table.voteOut(table.one('werewolf'));
    table.close();
    expect(table.phase).toBe('over');
    expect(table.view(null).players.every(({ role }) => role !== null)).toBe(true);
  });

  test.each([
    [4, true],
    [5, true],
    [6, false],
    [7, false],
    [8, true],
  ])('with %i players, wolves killing on the first night is %s', (players, kills) => {
    const table = begin(players);
    table.advance(30_000);
    expect(table.view(null).quietNight).toBe(!kills);
  });

  test('the first night kill can be switched on or off', () => {
    for (const [firstNightKill, quiet] of [
      ['Yes', false],
      ['No', true],
    ] as const) {
      const table = begin(6, { firstNightKill });
      table.advance(30_000);
      expect(table.view(null).quietNight).toBe(quiet);
    }
  });

  test('discussion lasts 3 minutes, or from 1 to 10', () => {
    const length = (config: object) => {
      const table = deal(5, {}, config);
      table.until('discussion');
      return table.frame(null).timers[0]?.remainingMs;
    };
    expect(length({})).toBe(180_000);
    expect(length({ discussionMinutes: 1 })).toBe(60_000);
    expect(length({ discussionMinutes: 10 })).toBe(600_000);
    for (const discussionMinutes of [0, 11]) {
      expect(game.config.safeParse({ discussionMinutes }).success).toBe(false);
    }
  });
});
