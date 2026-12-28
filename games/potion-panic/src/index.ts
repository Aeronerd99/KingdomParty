// Everyone runs part of a laboratory, and shouts the orders that are for somebody else's part.
import { defineGame, z, type Context, type Cue } from '@kingdom-party/sdk';
import {
  CAULDRONS,
  ORDERS_EACH,
  orderMs,
  readyMs,
  shelfSize,
  SPARE_MISHAPS,
  type Pace,
} from './constants.ts';
import { DIAL_MAX, ITEMS, orderFor, POTIONS, valuesOf, type Item } from './items.ts';

/** One thing on a player's shelf. */
interface Control {
  id: number;
  seat: string;
  /** Its position in the list of items. */
  item: number;
  value: number;
}
interface Wish {
  control: number;
  value: number;
}
/** A wish shown to one player, for a thing that may be on any shelf. */
interface Order extends Wish {
  id: number;
  seat: string;
}

/** The latest thing that happened. "by" acted, or held the order that was missed. */
export interface News {
  /** Tells it from the one before, in the same brew. */
  count: number;
  kind: 'done' | 'missed' | 'stray';
  by: string;
  text: string;
}
type Phase = 'ready' | 'brew' | 'over';

interface State {
  step: string;
  phase: Phase;
  pace: Pace;
  potion: number;
  potions: number;
  /** Counts every try, so that each has its own steps. */
  attempt: number;
  last: 'none' | 'brewed' | 'boiled';
  cauldrons: number;
  seats: string[];
  away: string[];
  controls: Control[];
  orders: Order[];
  nextOrder: number;
  /** Each player's order before this one. Doing it late, or twice, does no harm. */
  recent: Record<string, Wish>;
  done: number;
  goal: number;
  mishaps: number;
  allowed: number;
  news: News | null;
  /** Orders each player carried out, for anyone. */
  helped: Record<string, number>;
  won: boolean;
}

export interface ShelfItem {
  id: number;
  /** Null for something that is only pressed, whose one choice says it all. */
  name: string | null;
  value: number;
  choices: readonly { value: number; label: string }[];
}

export type View = {
  potion: number;
  potions: number;
  name: string;
  cauldrons: number;
  /** This player's shelf. */
  controls: ShelfItem[];
  cues: Cue[];
} & (
  | { phase: 'ready'; last: State['last'] }
  | {
      phase: 'brew';
      order: { timer: string; text: string } | null;
      done: number;
      goal: number;
      mishaps: number;
      allowed: number;
      news: News | null;
    }
  | { phase: 'over'; won: boolean; brewed: number; helped: { seat: string; orders: number }[] }
);

/** How often an order is for its holder's own shelf. */
const OWN_SHELF = 0.1;

const itemOf = ({ item }: Control) => ITEMS[item]!;
const timerOf = ({ id }: Order) => `order-${id}`;

// --- Potions ---

/** New shelves for everyone, and a moment to look at them. */
function prepare(state: State, ctx: Context): State {
  const attempt = state.attempt + 1;
  const items = ctx.random.shuffle(ITEMS.map((_, item) => item));
  const size = shelfSize(state.potion);
  const controls = state.seats.flatMap((seat, i) =>
    items.slice(i * size, (i + 1) * size).map((item, j): Control => ({
      id: i * size + j,
      seat,
      item,
      value: ctx.random.pick(valuesOf(ITEMS[item]!)),
    })),
  );
  return {
    ...state,
    step: `try-${attempt}-ready`,
    phase: 'ready',
    attempt,
    controls,
    orders: [],
    recent: {},
    done: 0,
    goal: state.seats.length * ORDERS_EACH,
    mishaps: 0,
    allowed: state.seats.length + SPARE_MISHAPS,
    news: null,
  };
}

const finish = (state: State, won: boolean): State => ({
  ...state,
  step: 'over',
  phase: 'over',
  orders: [],
  won,
});

/** Ends the potion if it is finished or has boiled over. Otherwise sees to everyone's orders. */
function settle(state: State, ctx: Context): State {
  if (state.phase !== 'brew') return state;
  if (state.done >= state.goal) {
    if (state.potion >= state.potions) return finish(state, true);
    return prepare({ ...state, potion: state.potion + 1, last: 'brewed' }, ctx);
  }
  if (state.mishaps >= state.allowed) {
    const boiled: State = { ...state, cauldrons: state.cauldrons - 1, last: 'boiled' };
    return boiled.cauldrons === 0 ? finish(boiled, false) : prepare(boiled, ctx);
  }
  return giveOrders(state, ctx);
}

/** Everyone who is here holds one order, for a thing that somebody here can use. */
function giveOrders(state: State, ctx: Context): State {
  const here = state.seats.filter((seat) => !state.away.includes(seat));
  // With nobody here, time simply runs out.
  const active = here.length > 0 ? here : state.seats;
  const usable = state.controls.filter(({ seat }) => active.includes(seat));
  const orders = state.orders.filter(
    ({ seat, control }) => active.includes(seat) && usable.some(({ id }) => id === control),
  );
  let { nextOrder } = state;
  for (const seat of active) {
    if (orders.some((order) => order.seat === seat)) continue;
    const free = usable.filter(
      ({ id }) =>
        id !== state.recent[seat]?.control && !orders.some(({ control }) => control === id),
    );
    const own = free.filter((control) => control.seat === seat);
    const others = free.filter((control) => control.seat !== seat);
    const wantsOwn = ctx.random.next() < OWN_SHELF;
    const from = others.length === 0 || (wantsOwn && own.length > 0) ? own : others;
    if (from.length === 0) continue;
    const control = ctx.random.pick(from);
    const values = valuesOf(itemOf(control));
    const changes = values.filter((value) => value !== control.value);
    const value = ctx.random.pick(changes.length > 0 ? changes : values);
    orders.push({ id: nextOrder++, seat, control: control.id, value });
  }
  return { ...state, orders, nextOrder };
}

// --- What players do, and fail to do ---

const newsAfter = ({ news }: State, kind: News['kind'], by: string, text: string): News => ({
  count: (news?.count ?? 0) + 1,
  kind,
  by,
  text,
});

/** Takes an order off the list, and remembers it so that a late tap does no harm. */
function close(state: State, { id, seat, control, value }: Order): State {
  return {
    ...state,
    orders: state.orders.filter((order) => order.id !== id),
    recent: { ...state.recent, [seat]: { control, value } },
  };
}

function operate(state: State, by: string, wish: Wish, ctx: Context): State {
  const control = state.controls.find(({ id }) => id === wish.control);
  if (state.phase !== 'brew' || control?.seat !== by) return state;
  const item = itemOf(control);
  const { value } = wish;
  if (!valuesOf(item).includes(value)) return state;
  // It is so already, as with a double tap.
  if (item.kind !== 'action' && value === control.value) return state;

  const used: State = {
    ...state,
    controls: state.controls.map((each) => (each === control ? { ...each, value } : each)),
  };
  const same = (other: Wish) => other.control === control.id && other.value === value;
  const text = orderFor(item, value);
  const order = state.orders.find(same);
  if (order) {
    const helped = { ...state.helped, [by]: (state.helped[by] ?? 0) + 1 };
    const news = newsAfter(state, 'done', by, text);
    return settle({ ...close(used, order), done: state.done + 1, helped, news }, ctx);
  }
  if (Object.values(state.recent).some(same)) return used;
  // Otherwise the quickest way to win would be to press everything.
  return { ...used, done: Math.max(0, state.done - 1), news: newsAfter(state, 'stray', by, text) };
}

function miss(state: State, timer: string, ctx: Context): State {
  const order = state.orders.find((each) => timerOf(each) === timer);
  if (!order) return state;
  const control = state.controls.find(({ id }) => id === order.control)!;
  const text = orderFor(itemOf(control), order.value);
  const news = newsAfter(state, 'missed', order.seat, text);
  return settle({ ...close(state, order), mishaps: state.mishaps + 1, news }, ctx);
}

function removePlayer(state: State, seat: string, ctx: Context): State {
  const others = (each: string) => each !== seat;
  const left: State = {
    ...state,
    seats: state.seats.filter(others),
    away: state.away.filter(others),
    controls: state.controls.filter((control) => control.seat !== seat),
    goal: state.goal - ORDERS_EACH,
  };
  return left.seats.length < 2 ? finish(left, false) : settle(left, ctx);
}

// --- What everyone sees ---

const labelOf = (item: Item, value: number) => {
  if (item.kind === 'action') return item.order;
  return item.kind === 'switch' ? item.verbs[value]! : String(value);
};
/** What each item offers, in the order of the list. */
const CHOICES = ITEMS.map((item) =>
  valuesOf(item).map((value) => ({ value, label: labelOf(item, value) })),
);

function shelfOf({ controls }: State, seat: string): ShelfItem[] {
  return controls
    .filter((control) => control.seat === seat)
    .map((control) => {
      const item = itemOf(control);
      return {
        id: control.id,
        name: item.kind === 'action' ? null : item.name,
        value: control.value,
        choices: CHOICES[control.item]!,
      };
    });
}

export default defineGame({
  manifest: {
    id: 'potion-panic',
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 2, max: 10 },
    display: 'optional',
    theme: 'dungeon',
    summary: 'Brew together: shout your orders, and do what the others shout.',
    minutes: 10,
  },

  config: z.object({
    pace: z.enum(['Relaxed', 'Normal', 'Frantic']).default('Normal').meta({
      description: 'How long an order lasts. Every potion is faster than the one before.',
    }),
    potions: z.int().min(1).max(POTIONS.length).default(8).meta({ title: 'Potions to brew' }),
  }),

  moves: {
    use: z.object({ control: z.int().min(0), value: z.int().min(0).max(DIAL_MAX) }),
  },

  setup(ctx, config, players): State {
    const seats = players.map(({ seat }) => seat);
    return prepare(
      {
        step: '',
        phase: 'ready',
        pace: config.pace,
        potion: 1,
        potions: config.potions,
        attempt: 0,
        last: 'none',
        cauldrons: CAULDRONS,
        seats,
        away: [],
        controls: [],
        orders: [],
        nextOrder: 1,
        recent: {},
        done: 0,
        goal: 0,
        mishaps: 0,
        allowed: 0,
        news: null,
        helped: {},
        won: false,
      },
      ctx,
    );
  },

  reduce(state, event, ctx): State {
    if (state.phase === 'over') return state;
    switch (event.type) {
      case 'move':
        return operate(state, event.seat, event.data, ctx);
      case 'timer':
        return state.phase === 'ready'
          ? settle({ ...state, step: `try-${state.attempt}-brew`, phase: 'brew' }, ctx)
          : miss(state, event.id, ctx);
      case 'playerAway':
        return settle({ ...state, away: [...new Set([...state.away, event.seat])] }, ctx);
      case 'playerBack':
        return settle({ ...state, away: state.away.filter((seat) => seat !== event.seat) }, ctx);
      case 'command':
        return event.command.name === 'removePlayer'
          ? removePlayer(state, event.command.seat, ctx)
          : state;
      default:
        return state;
    }
  },

  timers(state) {
    const { phase, step, potion, pace, orders } = state;
    if (phase === 'ready') return [{ id: step, durationMs: readyMs(potion), adjustable: true }];
    return orders.map((order) => ({ id: timerOf(order), durationMs: orderMs(pace, potion) }));
  },

  view(state, viewer): View {
    const { phase, step, potion, potions, cauldrons, orders, news } = state;
    const seat = viewer.kind === 'player' ? viewer.seat : null;
    const effect = phase === 'over' && state.won ? 'celebrate' : 'phase';
    const shared = {
      potion,
      potions,
      name: POTIONS[potion - 1]!,
      cauldrons,
      controls: seat === null ? [] : shelfOf(state, seat),
      cues: [
        { id: step, kind: 'effect', name: effect },
        ...(news
          ? [
              {
                id: `${step}-news-${news.count}`,
                kind: 'sound' as const,
                name: news.kind === 'done' ? 'success' : 'mistake',
              },
            ]
          : []),
      ] satisfies Cue[],
    };
    switch (phase) {
      case 'ready':
        return { ...shared, phase, last: state.last };
      case 'brew': {
        const order = orders.find((each) => each.seat === seat);
        const control = state.controls.find(({ id }) => id === order?.control);
        const { done, goal, mishaps, allowed } = state;
        return {
          ...shared,
          phase,
          order:
            order && control
              ? { timer: timerOf(order), text: orderFor(itemOf(control), order.value) }
              : null,
          done,
          goal,
          mishaps,
          allowed,
          news,
        };
      }
      case 'over':
        return {
          ...shared,
          phase,
          won: state.won,
          brewed: state.won ? potion : potion - 1,
          helped: state.seats
            .map((each) => ({ seat: each, orders: state.helped[each] ?? 0 }))
            .sort((a, b) => b.orders - a.orders),
        };
    }
  },

  result({ phase, won, seats }) {
    if (phase !== 'over') return null;
    return { kind: 'teams', winners: won ? seats : [], losers: won ? [] : seats };
  },
});
