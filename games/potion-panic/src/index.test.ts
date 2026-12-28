import { startTestGame } from '@kingdom-party/sdk/testing';
import { describe, expect, test } from 'vitest';
import { CAULDRONS, ORDERS_EACH, orderMs, readyMs, shelfSize, SPARE_MISHAPS } from './constants.ts';
import game from './index.ts';
import { ITEMS, orderFor, POTIONS, valuesOf } from './items.ts';

const lobby = (players = 4, config: object = {}, seed = 1) =>
  startTestGame({ game, players, config, seed });
type Table = ReturnType<typeof lobby>;

/** Starts, and goes straight to the first potion. */
function begin(players = 4, config: object = {}, seed = 1): Table {
  const table = lobby(players, config, seed);
  table.advance(readyMs(1));
  return table;
}
const see = <Phase extends string>(table: Table, seat: string | null, phase: Phase) => {
  const view = table.view(seat);
  expect(view.phase).toBe(phase);
  return view as Extract<typeof view, { phase: Phase }>;
};
const orderOf = (table: Table, seat: string) =>
  table.state.orders.find((order) => order.seat === seat);
const controlOf = (table: Table, id: number) =>
  table.state.controls.find((control) => control.id === id)!;
/** Does what this player's order asks, on whoever's phone it is. */
function obey(table: Table, seat: string) {
  const { control, value } = orderOf(table, seat)!;
  const by = controlOf(table, control).seat;
  table.move(by, 'use', { control, value });
  return { by, control, value };
}
/** Uses something nobody has asked for lately. */
function stray(table: Table): void {
  const { orders, controls, recent } = table.state;
  const wanted = [...orders, ...Object.values(recent)].map(({ control }) => control);
  const free = controls.find(({ id }) => !wanted.includes(id))!;
  const value = valuesOf(ITEMS[free.item]!).find((each) => each !== free.value) ?? free.value;
  table.move(free.seat, 'use', { control: free.id, value });
}
function brew(table: Table): void {
  const { step } = table.state;
  while (table.state.step === step) obey(table, table.state.orders[0]!.seat);
}
/** Nobody does anything until the cauldron boils over. */
function neglect(table: Table): void {
  const { step } = table.state;
  while (table.state.step === step) table.advance(500);
}

describe('getting ready', () => {
  test('everyone sees their own shelf, and it cannot be used yet', () => {
    const table = lobby();
    const mine = see(table, 'p1', 'ready').controls;
    expect(mine).toHaveLength(shelfSize(1));
    const { id, value } = table.state.controls[0]!;
    const before = table.state;
    table.move('p1', 'use', { control: id, value });
    expect(table.state).toEqual(before);
    expect(see(table, null, 'ready').controls).toEqual([]);
  });

  test('no two things in the room are the same', () => {
    const table = lobby(10, { potions: 15 });
    for (let potion = 1; potion <= 6; potion++) {
      const items = table.state.controls.map(({ item }) => item);
      expect(items).toHaveLength(10 * shelfSize(potion));
      expect(new Set(items).size).toBe(items.length);
      table.advance(readyMs(potion));
      brew(table);
    }
  });
});

describe('orders', () => {
  test('everyone gets one, each for a different thing that is not yet so', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const table = begin(4, {}, seed);
      const { orders } = table.state;
      expect(orders.map(({ seat }) => seat).sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
      expect(new Set(orders.map(({ control }) => control)).size).toBe(4);
      for (const { control, value } of orders) {
        const { item, value: now } = controlOf(table, control);
        if (ITEMS[item]!.kind !== 'action') expect(value).not.toBe(now);
      }
    }
  });

  test('most are for somebody else', () => {
    let own = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const table = begin(4, {}, seed);
      own += table.state.orders.filter(
        ({ seat, control }) => controlOf(table, control).seat === seat,
      ).length;
    }
    expect(own / 800).toBeGreaterThan(0.03);
    expect(own / 800).toBeLessThan(0.2);
  });

  test('only its holder sees an order, and only its owner sees a shelf', () => {
    const table = begin();
    const text = see(table, 'p1', 'brew').order!.text;
    const { control, value } = orderOf(table, 'p1')!;
    expect(text).toBe(orderFor(ITEMS[controlOf(table, control).item]!, value));
    expect(see(table, null, 'brew')).toMatchObject({ order: null, controls: [] });

    // Changing an order that is not theirs changes nothing they receive.
    const orders = table.state.orders.map((order) =>
      order.seat === 'p1' ? { ...order, control: 99, value: 9 } : order,
    );
    for (const seat of ['p2', 'p3', 'p4']) {
      const viewer = { kind: 'player', seat } as const;
      expect(game.view({ ...table.state, orders }, viewer)).toEqual(table.view(seat));
      const ids = see(table, seat, 'brew').controls.map(({ id }) => id);
      expect(ids.map((id) => controlOf(table, id).seat)).toEqual(ids.map(() => seat));
    }
  });

  test('carrying one out moves the potion on, and its holder gets another', () => {
    const table = begin();
    const before = orderOf(table, 'p1')!;
    const { by } = obey(table, 'p1');
    const view = see(table, null, 'brew');
    expect(view.done).toBe(1);
    expect(view.news).toMatchObject({ kind: 'done', by });
    expect(table.state.helped[by]).toBe(1);
    const after = orderOf(table, 'p1')!;
    expect(after.id).not.toBe(before.id);
    expect(after.control).not.toBe(before.control);
  });

  test('every device shows the same outcome', () => {
    const table = begin();
    obey(table, 'p2');
    const outcome = (seat: string | null) => {
      const { news, done, mishaps } = see(table, seat, 'brew');
      return { news, done, mishaps };
    };
    for (const seat of ['p1', 'p2', 'p3', 'p4']) expect(outcome(seat)).toEqual(outcome(null));
  });

  test('each has its own deadline, and missing it is a mishap', () => {
    const table = begin();
    table.advance(5_000);
    obey(table, 'p1');
    const late = orderOf(table, 'p1')!.id;
    table.advance(orderMs('Normal', 1) - 5_000);
    const view = see(table, null, 'brew');
    expect(view.mishaps).toBe(3);
    expect(view.news?.kind).toBe('missed');
    expect(orderOf(table, 'p1')!.id).toBe(late);
    expect(table.state.orders).toHaveLength(4);
    table.advance(5_000);
    expect(see(table, null, 'brew').mishaps).toBe(4);
  });

  test('nobody can use what is on another shelf, or a value that does not exist', () => {
    const table = begin();
    const { control, value } = orderOf(table, 'p1')!;
    const owner = controlOf(table, control).seat;
    const other = table.state.seats.find((seat) => seat !== owner)!;
    const before = table.state;
    table.move(other, 'use', { control, value });
    // Dials start at 1, and nothing else goes up to 4.
    const isDial = ITEMS[controlOf(table, control).item]!.kind === 'dial';
    table.move(owner, 'use', { control, value: isDial ? 0 : 4 });
    table.move(owner, 'use', { control: 99, value });
    expect(table.state).toEqual(before);
  });
});

describe('tapping without being asked', () => {
  test('sets the potion back, but never below empty', () => {
    const table = begin();
    obey(table, 'p1');
    obey(table, 'p2');
    stray(table);
    expect(see(table, null, 'brew')).toMatchObject({ done: 1, news: { kind: 'stray' } });
    stray(table);
    stray(table);
    expect(see(table, null, 'brew')).toMatchObject({ done: 0, mishaps: 0 });
  });

  test('a second tap on the same thing costs nothing', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const table = begin(4, {}, seed);
      const { by, control, value } = obey(table, 'p1');
      if (table.state.orders.some((order) => order.control === control)) continue;
      table.move(by, 'use', { control, value });
      expect(see(table, null, 'brew').done).toBe(1);
    }
  });

  test('neither does a tap that comes just after the deadline', () => {
    const table = begin(4, {}, 3);
    obey(table, 'p2');
    const { control, value } = orderOf(table, 'p1')!;
    table.advance(orderMs('Normal', 1));
    expect(orderOf(table, 'p1')!.control).not.toBe(control);
    const { done } = see(table, null, 'brew');
    if (table.state.orders.some((order) => order.control === control)) return;
    table.move(controlOf(table, control).seat, 'use', { control, value });
    expect(see(table, null, 'brew').done).toBe(done);
    expect(controlOf(table, control).value).toBe(value);
  });
});

describe('sounds', () => {
  const sounds = (table: Table, seat: string | null = null) =>
    table.view(seat).cues.filter(({ kind }) => kind === 'sound');

  test('a finished order, a stray tap and a missed order can each be heard, once', () => {
    const table = begin();
    expect(sounds(table)).toEqual([]);
    const heard = new Set<string>();
    const next = (name: string) => {
      const [sound, ...more] = sounds(table);
      expect(sound).toMatchObject({ name });
      expect(more).toEqual([]);
      expect(heard).not.toContain(sound!.id);
      heard.add(sound!.id);
    };
    for (let i = 0; i < 3; i++) {
      obey(table, 'p1');
      next('success');
    }
    stray(table);
    next('mistake');
    stray(table);
    next('mistake');
    obey(table, 'p1');
    next('success');
    const { mishaps } = table.state;
    while (table.state.mishaps === mishaps) table.advance(500);
    next('mistake');
  });
  test('they are the same on every device', () => {
    const table = begin();
    obey(table, 'p1');
    for (const seat of table.state.seats) expect(sounds(table, seat)).toEqual(sounds(table));
  });
});

describe('potions', () => {
  test('enough orders finish one, and the next has new shelves and is faster', () => {
    const table = begin(4, { potions: 3 });
    expect(see(table, null, 'brew').goal).toBe(4 * ORDERS_EACH);
    const before = table.state.controls;
    brew(table);
    const view = see(table, null, 'ready');
    expect(view).toMatchObject({ potion: 2, last: 'brewed', name: POTIONS[1] });
    expect(table.state.controls).not.toEqual(before);
    table.advance(readyMs(2));
    expect(see(table, null, 'brew')).toMatchObject({ done: 0, mishaps: 0, news: null });
    const [timer] = table.session.timers;
    expect(timer!.remainingMs).toBe(orderMs('Normal', 2));
    expect(orderMs('Normal', 2)).toBeLessThan(orderMs('Normal', 1));
  });

  test('too many mishaps cost a cauldron, and the same potion starts over', () => {
    const table = begin();
    expect(see(table, null, 'brew').allowed).toBe(4 + SPARE_MISHAPS);
    neglect(table);
    const view = see(table, null, 'ready');
    expect(view).toMatchObject({ potion: 1, last: 'boiled', cauldrons: CAULDRONS - 1 });
    expect(table.session.result).toBeNull();
  });

  test('all lose with the last cauldron', () => {
    const table = begin(3);
    table.runTimers();
    expect(see(table, 'p1', 'over')).toMatchObject({ won: false, brewed: 0, cauldrons: 0 });
    expect(table.session.result).toEqual({
      kind: 'teams',
      winners: [],
      losers: ['p1', 'p2', 'p3'],
    });
  });

  test('all win with the last potion', () => {
    const table = lobby(3, { potions: 2 });
    for (const potion of [1, 2]) {
      table.advance(readyMs(potion));
      brew(table);
    }
    const view = see(table, null, 'over');
    expect(view).toMatchObject({ won: true, brewed: 2 });
    expect(view.helped.reduce((sum, { orders }) => sum + orders, 0)).toBe(2 * 3 * ORDERS_EACH);
    expect(table.session.result).toEqual({
      kind: 'teams',
      winners: ['p1', 'p2', 'p3'],
      losers: [],
    });
  });

  test('a tap for the last potion cannot land in the next', () => {
    const table = begin();
    const { step } = table.state;
    brew(table);
    const move = { type: 'move', seat: 'p1', step, move: 'use' } as const;
    expect(() => table.send({ ...move, data: { control: 0, value: 0 } })).toThrow('wrong-step');
  });
});

describe('phones that sleep and players who leave', () => {
  const awake = (table: Table, gone: string) => {
    const { orders } = table.state;
    expect(orders.some(({ seat }) => seat === gone)).toBe(false);
    expect(orders.some(({ control }) => controlOf(table, control).seat === gone)).toBe(false);
    expect(new Set(orders.map(({ seat }) => seat)).size).toBe(orders.length);
  };

  test('nothing is asked of somebody who is away, and they are not to blame', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const table = begin(4, {}, seed);
      table.send({ type: 'playerAway', seat: 'p2' });
      expect(table.state.orders).toHaveLength(3);
      awake(table, 'p2');
      expect(see(table, null, 'brew').mishaps).toBe(0);
      obey(table, 'p1');
      awake(table, 'p2');
      table.send({ type: 'playerBack', seat: 'p2' });
      expect(orderOf(table, 'p2')).toBeDefined();
    }
  });

  test('orders that still make sense keep their time', () => {
    const table = begin(4, {}, 2);
    table.advance(3_000);
    const kept = table.state.orders.filter(
      ({ seat, control }) => seat !== 'p2' && controlOf(table, control).seat !== 'p2',
    );
    table.send({ type: 'playerAway', seat: 'p2' });
    expect(table.state.orders).toEqual(expect.arrayContaining(kept));
    const times = new Map(table.session.timers.map(({ id, remainingMs }) => [id, remainingMs]));
    for (const { id } of kept) expect(times.get(`order-${id}`)).toBe(9_000);
  });

  test('the game goes on, and ends, with everyone away', () => {
    const table = begin(3);
    for (const seat of ['p1', 'p2', 'p3']) table.send({ type: 'playerAway', seat });
    expect(table.state.orders).toHaveLength(3);
    table.runTimers();
    expect(table.session.result).not.toBeNull();
  });

  test('a player who leaves takes their shelf and their share of the work', () => {
    const table = begin(4);
    table.send({ type: 'removePlayer', seat: 'p3' });
    awake(table, 'p3');
    expect(table.state.controls.some(({ seat }) => seat === 'p3')).toBe(false);
    expect(see(table, null, 'brew')).toMatchObject({
      goal: 3 * ORDERS_EACH,
      allowed: 4 + SPARE_MISHAPS,
    });
    expect(see(table, 'p3', 'brew')).toMatchObject({ order: null, controls: [] });
  });

  test('that can finish the potion', () => {
    const table = begin(3);
    for (let i = 0; i < 2 * ORDERS_EACH; i++) obey(table, table.state.orders[0]!.seat);
    table.send({ type: 'removePlayer', seat: 'p3' });
    expect(see(table, null, 'ready').potion).toBe(2);
  });

  test('one player alone cannot go on', () => {
    const table = begin(2);
    table.send({ type: 'removePlayer', seat: 'p1' });
    expect(table.session.result).toEqual({ kind: 'teams', winners: [], losers: ['p2'] });
  });
});

describe('content', () => {
  test('every order can be told from every other', () => {
    const orders = ITEMS.flatMap((item) => valuesOf(item).map((value) => orderFor(item, value)));
    expect(new Set(orders.map((order) => order.toLowerCase())).size).toBe(orders.length);
    for (const order of orders) expect(order.length, order).toBeLessThanOrEqual(30);
  });
  test('there is enough for the largest party, and a name for every potion', () => {
    expect(ITEMS.length).toBeGreaterThanOrEqual(game.manifest.players.max * shelfSize(99));
    expect(POTIONS).toHaveLength(15);
    expect(game.config.safeParse({ potions: 16 }).success).toBe(false);
  });
});
