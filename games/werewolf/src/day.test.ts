import { describe, expect, test } from 'vitest';
import narration from './narration.json' with { type: 'json' };
import { deal } from './test-support/table.ts';

const player = (table: ReturnType<typeof deal>, seat: string) =>
  table.view(null).players.find((each) => each.seat === seat);

describe('discussion', () => {
  test('the lead can skip it or add a minute', () => {
    const table = deal(6);
    table.until('discussion');
    const { step } = table.state;
    table.send({ type: 'extendTimer', step, id: step, ms: 60_000 });
    expect(table.frame(null).timers[0]).toMatchObject({ remainingMs: 240_000, adjustable: true });
    table.send({ type: 'skipTimer', step, id: step });
    expect(table.phase).toBe('vote');
  });
});

describe('voting', () => {
  test('lasts 45 seconds, or until everyone has voted', () => {
    const table = deal(6);
    table.until('vote');
    table.advance(44_999);
    expect(table.phase).toBe('vote');
    table.advance(1);
    expect(table.phase).toBe('verdict');
    table.until('vote');
    for (const seat of table.state.seats) {
      expect(table.phase).toBe('vote');
      table.move(seat, 'vote', null);
    }
    expect(table.phase).toBe('verdict');
  });

  test('votes stay hidden until it closes, then all are shown', () => {
    const table = deal(6);
    table.until('vote');
    const [a, b] = table.state.seats;
    const [before, voted] = [
      (target: string | null) => {
        const other = deal(6);
        other.until('vote');
        other.move(a!, 'vote', target);
        return [null, ...other.state.seats.slice(1)].map((seat) => other.frame(seat));
      },
      table.view(null),
    ];
    expect(voted.votes).toBeNull();
    expect(before(b!)).toEqual(before(null));
    table.move(a!, 'vote', b!);
    table.move(b!, 'vote', null);
    expect(table.view(a!)).toMatchObject({ votes: null, turn: { answer: { seat: b } } });
    expect(table.view(null).progress).toEqual({ answered: 2, total: 6 });
    table.close();
    expect(table.view(null).votes).toEqual([
      { seat: a, vote: b },
      { seat: b, vote: null },
    ]);
  });

  test('the most votes removes a player', () => {
    const table = deal(6);
    table.until('vote');
    const [a, b, c, d, e] = table.state.seats;
    for (const [seat, vote] of [
      [a, c],
      [b, c],
      [c, a],
      [d, null],
      [e, b],
    ]) {
      table.move(seat!, 'vote', vote);
    }
    table.close();
    expect(table.view(null).news).toEqual([{ seat: c, cause: 'vote' }]);
    expect(table.dead()).toEqual([c]);
  });

  test.each([
    ['skip leading', ['p2', null, null, null, null, null], false],
    ['skip tying with a player', ['p2', 'p3', 'p2', null, null], false],
    ['no votes at all', [], false],
    ['one vote', ['p2'], true],
  ])('%s removes: %s', (_name, votes, removes) => {
    const table = deal(6);
    table.until('vote');
    votes.forEach((vote, i) => table.move(`p${i + 1}`, 'vote', vote));
    if (table.phase === 'vote') table.close();
    expect(table.dead()).toHaveLength(removes ? 1 : 0);
  });

  test('a tie with no skips removes nobody', () => {
    const table = deal(6);
    table.until('vote');
    table.move('p1', 'vote', 'p2');
    table.move('p2', 'vote', 'p1');
    table.close();
    expect(table.dead()).toEqual([]);
  });

  test('nobody can vote for themselves', () => {
    const table = deal(6);
    table.until('vote');
    table.move('p1', 'vote', 'p1');
    expect(table.view('p1').turn?.answer).toBeNull();
  });
});

describe('players who are out', () => {
  test('cannot vote or act', () => {
    const table = deal(8, { seers: 1 });
    const seer = table.one('seer');
    table.night({ kill: seer });
    for (const phase of ['vote', 'choices', 'responses'] as const) {
      table.until(phase);
      expect(table.view(seer).turn).toBeNull();
      const move = phase === 'vote' ? 'vote' : phase === 'choices' ? 'choose' : 'respond';
      expect(() => table.move(seer, move, 'p1')).toThrow('Refused as out');
      expect(table.view(null).progress?.total).toBe(7);
    }
  });

  test('see every role and night action, including tonight’s', () => {
    const table = deal(8, { seers: 1, doctors: 1 });
    const [victim, next] = table.all('villager');
    table.night({ kill: victim! });
    expect(table.view(victim!).players.every(({ role }) => role !== null)).toBe(true);
    table.until('choices');
    table.move(table.one('werewolf'), 'choose', next!);
    const { recap } = table.view(victim!);
    expect(recap?.nights[0]?.victim).toBe(victim);
    expect(recap?.nights[1]?.choices[table.one('werewolf')]).toEqual({ task: 'kill', seat: next });
    // The living see none of it.
    for (const seat of [null, next!]) expect(table.view(seat).recap).toBeNull();
  });

  test('still cannot see votes before they close', () => {
    const table = deal(8);
    table.night({ kill: table.one('villager') });
    const ghost = table.dead()[0]!;
    table.until('vote');
    const before = table.view(ghost).recap;
    table.move(table.one('werewolf'), 'vote', null);
    expect(table.view(ghost)).toMatchObject({ votes: null });
    expect(table.view(ghost).recap).toEqual(before);
  });
});

describe('Hunter', () => {
  test('killed at night, may take one player down', () => {
    const table = deal(8, { hunters: 1 });
    const [hunter, target] = [table.one('hunter'), table.one('villager')];
    table.night({ kill: hunter });
    table.close();
    expect(table.view(null)).toMatchObject({ phase: 'shot', shooter: hunter });
    table.move(hunter, 'shoot', target);
    expect(table.view(null).news).toEqual([
      { seat: hunter, cause: 'night' },
      { seat: target, cause: 'shot' },
    ]);
    expect(table.phase).toBe('discussion');
  });

  test('voted out, may take one player down before the next night', () => {
    const table = deal(8, { hunters: 1 });
    const [hunter, target] = [table.one('hunter'), table.one('villager')];
    table.voteOut(hunter);
    table.close();
    table.move(hunter, 'shoot', target);
    expect(table.dead().toSorted()).toEqual([hunter, target].toSorted());
    expect(table.phase).toBe('choices');
  });

  test('poisoned, may take one player down', () => {
    const table = deal(8, { hunters: 1, witches: 1 });
    table.night();
    table.night({ poison: table.one('hunter') });
    table.close();
    expect(table.view(null).shooter).toBe(table.one('hunter'));
  });

  test('shot by another Hunter, shoots too', () => {
    const table = deal(8, { hunters: 2 });
    const [a, b] = table.all('hunter');
    const target = table.one('villager');
    table.night({ kill: a! });
    table.close();
    table.move(a!, 'shoot', b!);
    expect(table.view(null)).toMatchObject({ phase: 'shot', shooter: b });
    table.move(b!, 'shoot', target);
    expect(table.dead().toSorted()).toEqual([a, b, target].toSorted());
  });

  test('two who die together shoot in turn', () => {
    const table = deal(8, { hunters: 2, witches: 1 });
    const [a, b] = table.all('hunter');
    table.night();
    table.night({ kill: a!, poison: b! });
    table.close();
    const first = table.view(null).shooter;
    table.move(first!, 'shoot', null);
    const second = table.view(null).shooter;
    expect([first, second].toSorted()).toEqual([a, b].toSorted());
    table.move(second!, 'shoot', null);
    expect(table.phase).toBe('discussion');
  });

  test('may hold fire, and loses the shot after 20 seconds', () => {
    const table = deal(8, { hunters: 1 });
    table.night({ kill: table.one('hunter') });
    table.close();
    table.advance(19_999);
    expect(table.phase).toBe('shot');
    table.advance(1);
    expect(table.phase).toBe('discussion');
    expect(table.dead()).toEqual([table.one('hunter')]);
  });

  test('does not see the roles until the shot is over', () => {
    const table = deal(8, { hunters: 1 });
    const hunter = table.one('hunter');
    table.night({ kill: hunter });
    const rolesSeen = () => table.view(hunter).players.filter(({ role }) => role !== null).length;
    expect(rolesSeen()).toBe(1);
    table.close();
    expect(rolesSeen()).toBe(1);
    expect(table.view(hunter).recap).toBeNull();
    table.move(hunter, 'shoot', null);
    expect(rolesSeen()).toBe(8);
  });

  test('nobody else can shoot', () => {
    const table = deal(8, { hunters: 1 });
    table.night({ kill: table.one('hunter') });
    table.close();
    table.move(table.one('werewolf'), 'shoot', table.one('villager'));
    expect(table.dead()).toEqual([table.one('hunter')]);
  });
});

describe('winning', () => {
  test('the village wins when no werewolves are left', () => {
    const table = deal(5);
    table.voteOut(table.one('werewolf'));
    table.close();
    expect(table.view(null)).toMatchObject({ phase: 'over', winner: 'village' });
  });

  test('the wolves win when they equal everyone else', () => {
    const table = deal(5, { werewolves: 2 });
    const wolves = table.all('werewolf');
    table.night({ kill: table.one('villager') });
    table.close();
    expect(table.view(null)).toMatchObject({ phase: 'over', winner: 'wolves' });
    expect(table.result).toMatchObject({ winners: wolves });
  });

  test('the village wins even if nobody survives', () => {
    // Down to a wolf, a Hunter and a Witch: poison for the Hunter, whose shot is the last act.
    const table = deal(4, { hunters: 1, witches: 1 });
    const [wolf, hunter, witch] = [table.one('werewolf'), table.one('hunter'), table.one('witch')];
    table.voteOut(table.one('villager'));
    table.night({ kill: witch, poison: hunter });
    table.close();
    table.move(hunter, 'shoot', wolf);
    expect(table.dead()).toHaveLength(4);
    expect(table.view(null).winner).toBe('village');
    expect(table.result).toMatchObject({ kind: 'teams', bonus: {} });
  });

  test('nobody has won until every Hunter shot is resolved', () => {
    const table = deal(4, { hunters: 1 });
    const [wolf, hunter] = [table.one('werewolf'), table.one('hunter')];
    table.night({ kill: table.one('villager') });
    table.voteOut(hunter);
    // One wolf and one villager are left, but the Hunter has yet to shoot.
    expect(table.view(null).winner).toBeNull();
    table.close();
    expect(table.phase).toBe('shot');
    table.move(hunter, 'shoot', wolf);
    expect(table.view(null).winner).toBe('village');
  });

  test('the winning side is paid dead or alive, with 1 more for survivors', () => {
    const table = deal(6, { seers: 1 });
    const seer = table.one('seer');
    table.night({ kill: seer });
    table.voteOut(table.one('werewolf'));
    table.close();
    const { result } = table;
    if (result?.kind !== 'teams') throw new Error('Not a team result');
    expect(result.winners.toSorted()).toEqual([seer, ...table.all('villager')].toSorted());
    expect(result.losers).toEqual(table.all('werewolf'));
    expect(result.bonus).toEqual(
      Object.fromEntries(table.all('villager').map((seat) => [seat, 1])),
    );
  });

  test('the end shows all roles and a recap with the decoy suspicions', () => {
    const table = deal(5);
    const [villager, other] = table.all('villager');
    table.until('choices');
    table.move(villager!, 'choose', other!);
    table.voteOut(table.one('werewolf'));
    table.close();
    for (const seat of [null, villager!]) {
      const view = table.view(seat);
      expect(view.players.every(({ role }) => role !== null)).toBe(true);
      expect(view.recap?.nights[0]?.choices[villager!]).toEqual({ task: 'suspect', seat: other });
      expect(view.recap?.days[0]?.removed).toBe(table.one('werewolf'));
    }
  });
});

describe('narration', () => {
  test('each phase has at least five different lines', () => {
    for (const lines of Object.values(narration)) {
      expect(new Set(lines).size).toBeGreaterThanOrEqual(5);
    }
  });

  test('app voice sends the line to be spoken; the others do not', () => {
    const voice = deal(5, {}, { narration: 'App voice' }).view(null);
    expect(voice.narration).toMatchObject({ mode: 'voice', ideas: [] });
    expect(voice.cues).toEqual([
      { id: 'roles-0-effect', kind: 'effect', name: 'phase' },
      { id: 'roles-0-line', kind: 'narration', text: voice.narration.text },
    ]);
    expect(deal(5, {}, { narration: 'Silent text' }).view(null)).toMatchObject({
      cues: [{ kind: 'effect' }],
      narration: { mode: 'text', ideas: [] },
    });
  });

  test('when the lead reads aloud there are two other ideas, and app voice is muted', () => {
    const { narration: line, cues } = deal(5, {}, { narration: 'Lead reads aloud' }).view(null);
    expect(new Set([line.text, ...line.ideas]).size).toBe(3);
    expect(cues.filter(({ kind }) => kind === 'narration')).toEqual([]);
  });

  test('everyone gets the same words, so they hold public information only', () => {
    const table = deal(
      8,
      { werewolves: 2, hunters: 1, witches: 1 },
      { narration: 'Lead reads aloud' },
    );
    table.night({ kill: table.one('hunter') });
    while (!table.result) {
      const { narration: told } = table.view(null);
      expect(told.text).not.toMatch(/[{}]/);
      for (const seat of table.state.seats) expect(table.view(seat).narration).toEqual(told);
      if (table.state.day > 2) break;
      table.close();
    }
  });

  test('deaths are told by name', () => {
    const table = deal(8, { witches: 1 });
    const [one, two] = table.all('villager');
    table.night();
    table.night({ kill: one!, poison: two! });
    const [a, b] = [one!, two!].toSorted().map((seat) => table.state.names[seat]!);
    expect(table.view(null).narration.text).toContain(`${a} and ${b}`);
  });
});

describe('leaving', () => {
  test('an away player keeps their seat and takes no action', () => {
    const table = deal(6);
    table.until('choices');
    table.send({ type: 'playerAway', seat: 'p1' });
    for (const seat of table.state.seats.slice(1)) {
      table.move(
        seat,
        'choose',
        table
          .view(seat)
          .turn!.choices.find((each) => !table.view(seat).turn!.cannot.includes(each))!,
      );
    }
    expect(table.phase).toBe('choices');
    table.close();
    expect(table.phase).toBe('responses');
    expect(player(table, 'p1')).toMatchObject({ alive: true, leaving: false });
  });

  test('a player removed at night dies at dawn', () => {
    const table = deal(8);
    const seat = table.one('villager');
    table.until('choices');
    table.remove(seat);
    expect(player(table, seat)).toMatchObject({ alive: true, leaving: true });
    table.until('dawn');
    expect(table.view(null).news).toEqual([{ seat, cause: 'left' }]);
  });

  test('a player removed by day dies at the vote result', () => {
    const table = deal(8);
    const seat = table.one('villager');
    table.until('discussion');
    table.remove(seat);
    table.until('vote');
    expect(player(table, seat)?.alive).toBe(true);
    table.close();
    expect(table.view(null).news).toEqual([{ seat, cause: 'left' }]);
  });

  test('a removed Hunter gets no shot', () => {
    const table = deal(8, { hunters: 1 });
    const hunter = table.one('hunter');
    table.until('choices');
    table.remove(hunter);
    table.until('dawn');
    table.close();
    expect(table.phase).toBe('discussion');

    // Not even when removed while everyone waits for it.
    const other = deal(8, { hunters: 1 });
    other.night({ kill: other.one('hunter') });
    other.close();
    expect(other.phase).toBe('shot');
    other.remove(other.one('hunter'));
    expect(other.phase).toBe('discussion');
  });

  test('nobody waits for, or picks, a player who was removed', () => {
    const table = deal(5);
    table.until('vote');
    for (const seat of ['p1', 'p2', 'p3', 'p4']) table.move(seat, 'vote', null);
    expect(table.phase).toBe('vote');
    table.remove('p5');
    expect(table.phase).toBe('verdict');

    const other = deal(5);
    other.until('vote');
    other.remove('p5');
    expect(other.view('p1').turn?.choices).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  test('if everyone leaves, the game still ends', () => {
    const table = deal(4);
    for (const seat of [...table.state.seats]) table.remove(seat);
    table.until('over');
    expect(table.view(null).winner).toBe('village');
  });
});
