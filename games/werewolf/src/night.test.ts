import { describe, expect, test } from 'vitest';
import { deal } from './test-support/table.ts';

/** Everything a value is made of but its contents: keys and kinds. Lists by their items. */
function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) return 'list';
  if (value === null || typeof value !== 'object') return 'value';
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, shapeOf(each)]));
}

describe('night choices', () => {
  test('everyone alive picks a player, and a villager is asked whom they suspect', () => {
    const table = deal(7, { werewolves: 1, seers: 1, doctors: 1, hunters: 1, witches: 1 });
    table.until('choices');
    const asked = (['werewolf', 'seer', 'doctor', 'hunter', 'witch', 'villager'] as const).map(
      (role) => table.view(table.one(role)).turn?.task,
    );
    expect(asked).toEqual(['kill', 'see', 'protect', 'suspect', 'suspect', 'suspect']);
  });

  test('all living players get screens of the same shape, with the same names, in both steps', () => {
    const table = deal(8, { werewolves: 2, seers: 1, doctors: 1, hunters: 1, witches: 1 });
    for (const phase of ['choices', 'responses'] as const) {
      table.until(phase);
      const views = table.state.seats.map((seat) => table.view(seat));
      for (const view of views) {
        expect(shapeOf(view)).toEqual(shapeOf(views[0]));
        expect(view.turn?.choices).toEqual(table.state.seats);
        expect(view.narration).toEqual(views[0]!.narration);
      }
    }
  });

  test('wolves see each other’s picks', () => {
    const table = deal(8, { werewolves: 2 });
    table.until('choices');
    const [a, b] = table.all('werewolf');
    const target = table.one('villager');
    table.move(a!, 'choose', target);
    expect(table.view(b!).pack).toEqual(
      [
        { seat: a, choice: target },
        { seat: b, choice: null },
      ].sort((x, y) => x.seat!.localeCompare(y.seat!)),
    );
    expect(table.view(target).pack).toEqual([]);
  });

  test('the most-picked victim is chosen', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const table = deal(8, { werewolves: 3 }, {}, seed);
      table.until('choices');
      const [a, b, c] = table.all('werewolf');
      const [one, two] = table.all('villager');
      table.move(a!, 'choose', one!);
      table.move(b!, 'choose', two!);
      table.move(c!, 'choose', two!);
      table.until('dawn');
      expect(table.dead()).toEqual([two]);
    }
  });

  test('a tie between wolves is broken at random', () => {
    const victims = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const table = deal(8, { werewolves: 2 }, {}, seed);
      table.until('choices');
      const villagers = table.all('villager');
      table.all('werewolf').forEach((wolf, i) => table.move(wolf, 'choose', villagers[i]!));
      table.until('dawn');
      expect(table.dead()).toHaveLength(1);
      victims.add(villagers.indexOf(table.dead()[0]!));
    }
    expect(victims).toEqual(new Set([0, 1]));
  });

  test('wolves cannot attack a wolf', () => {
    const table = deal(8, { werewolves: 2 });
    table.until('choices');
    const [a, b] = table.all('werewolf');
    expect(table.view(a!).turn?.cannot.toSorted()).toEqual([a, b].toSorted());
    table.move(a!, 'choose', b!);
    expect(table.view(a!).turn?.answer).toBeNull();
  });

  test('no answer means no action', () => {
    const table = deal(8, { werewolves: 2, seers: 1, doctors: 1, witches: 1 });
    table.night();
    expect(table.dead()).toEqual([]);
    expect(table.view(table.one('seer')).findings).toEqual([]);
  });

  test('without a first night kill, wolves are asked what villagers are', () => {
    const table = deal(8, { werewolves: 2 }, { firstNightKill: 'No' });
    table.until('choices');
    const wolf = table.one('werewolf');
    expect(table.view(wolf)).toMatchObject({
      quietNight: true,
      pack: [],
      turn: { task: 'suspect' },
    });
    table.move(wolf, 'choose', table.one('villager'));
    table.until('dawn');
    expect(table.dead()).toEqual([]);
    table.until('choices');
    expect(table.view(wolf)).toMatchObject({ quietNight: false, turn: { task: 'kill' } });
  });

  test('a choice can change until the step ends', () => {
    const table = deal(8);
    table.until('choices');
    const [one, two] = table.all('villager');
    table.move(table.one('werewolf'), 'choose', one!);
    table.move(table.one('werewolf'), 'choose', two!);
    table.until('dawn');
    expect(table.dead()).toEqual([two]);
  });
});

describe('the steps of a night', () => {
  test('choices last 30 seconds and responses 20', () => {
    const table = deal(8);
    table.until('choices');
    table.advance(29_999);
    expect(table.phase).toBe('choices');
    table.advance(1);
    expect(table.phase).toBe('responses');
    table.advance(19_999);
    expect(table.phase).toBe('responses');
    table.advance(1);
    expect(table.phase).toBe('dawn');
  });

  test('a step ends as soon as everyone has answered', () => {
    const table = deal(5);
    table.until('choices');
    const wolf = table.one('werewolf');
    for (const seat of table.state.seats) {
      expect(table.phase).toBe('choices');
      table.move(seat, 'choose', table.all('villager').find((each) => each !== seat) ?? wolf);
    }
    expect(table.phase).toBe('responses');
    for (const seat of table.state.seats) {
      expect(table.phase).toBe('responses');
      table.move(seat, 'respond', 'pass');
    }
    expect(table.phase).toBe('dawn');
  });

  test('both steps run even with no Witch, and take just as long', () => {
    const lengths = [{ witches: 0 }, { witches: 1 }].map((cast) => {
      const table = deal(8, cast);
      return (['choices', 'responses'] as const).map((phase) => {
        table.until(phase);
        return table.frame(null).timers;
      });
    });
    expect(lengths[0]).toEqual(lengths[1]);
  });

  test('displays show how many have answered, never who', () => {
    const after = (index: number) => {
      const table = deal(8);
      table.until('choices');
      const seat = table.all('villager')[index]!;
      table.move(seat, 'choose', table.one('werewolf'));
      return table.frame(null);
    };
    expect(after(0).view).toMatchObject({ progress: { answered: 1, total: 8 } });
    expect(after(1)).toEqual(after(0));
  });
});

describe('Seer', () => {
  test('learns in the second step whether one player is a werewolf', () => {
    const table = deal(6, { seers: 1 });
    table.until('choices');
    const [seer, wolf] = [table.one('seer'), table.one('werewolf')];
    table.move(seer, 'choose', wolf);
    expect(table.view(seer).findings).toEqual([]);
    table.close();
    expect(table.view(seer).findings).toEqual([{ night: 1, seat: wolf, wolf: true }]);
    table.until('dawn');
    table.night({ see: table.one('villager') });
    expect(table.view(seer).findings).toEqual([
      { night: 1, seat: wolf, wolf: true },
      { night: 2, seat: table.one('villager'), wolf: false },
    ]);
  });

  test('is told nothing more than wolf or not', () => {
    const table = deal(6, { seers: 1, doctors: 1 });
    table.night({ see: table.one('doctor') });
    const seen = table.view(table.one('seer'));
    expect(seen.findings).toEqual([{ night: 1, seat: table.one('doctor'), wolf: false }]);
    expect(seen.players.find(({ seat }) => seat === table.one('doctor'))?.role).toBeNull();
  });

  test('each of two Seers sees only their own findings', () => {
    const table = deal(8, { seers: 2 });
    table.until('choices');
    const [a, b] = table.all('seer');
    table.move(a!, 'choose', table.one('werewolf'));
    table.close();
    expect(table.view(a!).findings).toHaveLength(1);
    expect(table.view(b!).findings).toEqual([]);
  });
});

describe('Doctor', () => {
  test('protection stops the wolves', () => {
    const table = deal(6, { doctors: 1 });
    const victim = table.one('villager');
    table.night({ kill: victim, protect: victim });
    expect(table.dead()).toEqual([]);
  });

  test('may protect themselves', () => {
    const table = deal(6, { doctors: 1 });
    const doctor = table.one('doctor');
    table.night({ kill: doctor, protect: doctor });
    expect(table.dead()).toEqual([]);
  });

  test('may not protect the same player twice in a row, but may again later', () => {
    const table = deal(6, { doctors: 1 });
    const [one, two] = table.all('villager');
    const doctor = table.one('doctor');
    table.night({ protect: one! });
    table.until('choices');
    expect(table.view(doctor).turn?.cannot).toEqual([one]);
    table.move(doctor, 'choose', one!);
    expect(table.view(doctor).turn?.answer).toBeNull();
    table.night({ protect: two! });
    table.night({ protect: one!, kill: one! });
    expect(table.dead()).toEqual([]);
  });
});

describe('Witch', () => {
  test('sees the wolves’ victim, and nobody else does', () => {
    const table = deal(7, { witches: 1, seers: 1 });
    const victim = table.one('villager');
    table.until('choices');
    table.move(table.one('werewolf'), 'choose', victim);
    table.close();
    for (const seat of table.state.seats) {
      expect(table.view(seat).turn?.victim).toBe(seat === table.one('witch') ? victim : null);
    }
  });

  test('healing stops the wolves, once per game', () => {
    const table = deal(7, { witches: 1 });
    const [one, two] = table.all('villager');
    table.night({ kill: one!, heal: true });
    expect(table.dead()).toEqual([]);
    table.night({ kill: two!, heal: true });
    expect(table.dead()).toEqual([two]);
  });

  test('may heal themselves', () => {
    const table = deal(7, { witches: 1 });
    table.night({ kill: table.one('witch'), heal: true });
    expect(table.dead()).toEqual([]);
  });

  test('has nothing to heal when nobody is attacked, and keeps the potion', () => {
    const table = deal(7, { witches: 1 });
    table.until('responses');
    const witch = table.one('witch');
    expect(table.view(witch).turn?.canHeal).toBe(false);
    table.move(witch, 'respond', 'heal');
    expect(table.view(witch).turn?.answer).toBeNull();
    const victim = table.one('villager');
    table.night({ kill: victim, heal: true });
    expect(table.dead()).toEqual([]);
  });

  test('poison kills, once per game', () => {
    const table = deal(8, { witches: 1 });
    const [one, two] = table.all('villager');
    table.night();
    table.night({ poison: one! });
    expect(table.dead()).toEqual([one]);
    // After that they are asked the harmless question.
    table.night({ poison: two! });
    expect(table.dead()).toEqual([one]);
  });

  test('there is no poison on the first night', () => {
    const table = deal(8, { witches: 1 });
    table.until('responses');
    expect(table.view(table.one('witch')).turn?.task).toBe('trust');
    table.move(table.one('witch'), 'respond', { seat: table.one('villager') });
    table.until('dawn');
    expect(table.dead()).toEqual([]);
  });

  test('uses at most one potion a night: the last answer counts', () => {
    const table = deal(8, { witches: 1 });
    const [one, two] = table.all('villager');
    table.night();
    table.night({ kill: one!, heal: true, poison: two! });
    expect(table.dead().toSorted()).toEqual([one, two].toSorted());
    // The healing was taken back, so it is still there.
    const third = table.all('villager')[2]!;
    table.night({ kill: third, heal: true });
    expect(table.dead()).not.toContain(third);
  });

  test('only a Witch can heal or poison', () => {
    const table = deal(8, { witches: 1 });
    const [victim, other] = table.all('villager');
    table.night();
    table.until('choices');
    table.move(table.one('werewolf'), 'choose', victim!);
    table.close();
    table.move(other!, 'respond', 'heal');
    expect(table.view(other!).turn?.answer).toBeNull();
    table.move(other!, 'respond', { seat: table.one('witch') });
    table.close();
    expect(table.dead()).toEqual([victim]);
  });

  test('everyone else gets a second harmless question', () => {
    const table = deal(8, { witches: 1, seers: 1, doctors: 1, hunters: 1 });
    table.until('responses');
    for (const role of ['werewolf', 'seer', 'doctor', 'hunter', 'villager'] as const) {
      expect(table.view(table.one(role)).turn?.task).toBe('trust');
    }
  });
});

describe('dawn', () => {
  test('nothing stops poison', () => {
    const table = deal(8, { witches: 1, doctors: 1 });
    const target = table.one('villager');
    table.night();
    table.night({ protect: target, poison: target });
    expect(table.dead()).toEqual([target]);
  });

  test('a player who dies that night still completes their action', () => {
    const table = deal(8, { witches: 1, doctors: 1, seers: 1 });
    const [doctor, witch, villager] = [
      table.one('doctor'),
      table.one('witch'),
      table.one('villager'),
    ];
    table.night();
    // The wolves attack the Witch, whose poison still reaches the Doctor,
    // whose protection still works that night.
    table.night({ kill: witch, protect: villager, poison: doctor });
    expect(table.dead().toSorted()).toEqual([doctor, witch].toSorted());

    const other = deal(8, { witches: 1, doctors: 1 });
    other.night();
    other.night({
      kill: other.one('villager'),
      protect: other.one('villager'),
      poison: other.one('doctor'),
    });
    expect(other.dead()).toEqual([other.one('doctor')]);
  });

  test('deaths are announced without their cause', () => {
    const table = deal(8, { witches: 1 });
    const [one, two] = table.all('villager');
    table.night();
    table.night({ kill: one!, poison: two! });
    expect(table.view(null).news).toEqual(
      [one, two].toSorted().map((seat) => ({ seat, cause: 'night' })),
    );
    expect(table.view(table.one('werewolf')).recap).toBeNull();
  });

  test('discussion follows, still showing the news', () => {
    const table = deal(8);
    const victim = table.one('villager');
    table.night({ kill: victim });
    table.close();
    expect(table.view(null)).toMatchObject({
      phase: 'discussion',
      news: [{ seat: victim, cause: 'night' }],
    });
  });
});
