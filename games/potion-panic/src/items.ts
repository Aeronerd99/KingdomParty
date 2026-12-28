// What may stand on a shelf. Names must sound different when shouted across a room.

/** Something to press. The text is both the button and the order. */
interface Action {
  kind: 'action';
  order: string;
}
/** Something in one of two states, each named by the verb that causes it. */
interface Switch {
  kind: 'switch';
  name: string;
  verbs: readonly [string, string];
}
/** Something set from 1 to 4. */
interface Dial {
  kind: 'dial';
  name: string;
}
export type Item = Action | Switch | Dial;

export const DIAL_MAX = 4;

const actions = [
  'Stir the cauldron',
  'Tickle the toad',
  'Add newt whiskers',
  'Shake the pixie dust',
  'Sneeze politely',
  'Crush the beetles',
  'Drop in a sock',
  'Whisper to the mushroom',
  'Poke the slime',
  'Juice the turnip',
  'Ring the dinner bell',
  'Compliment the skull',
  'Pluck the phoenix',
  'Grate some moon cheese',
  'Pour the dragon drool',
  'Slap the jelly',
  'Count the spiders',
  'Burp the bottle',
  'Sprinkle the glitter',
  'Wake the gargoyle',
  'Peel the onion',
  'Squeeze the sponge',
  'Feed the furnace imp',
  'Zap the pickle',
];

const switches: [string, string, string][] = [
  ['bellows', 'Open', 'Shut'],
  ['crystal ball', 'Cover', 'Uncover'],
  ['candles', 'Light', 'Snuff'],
  ['magic carpet', 'Roll up', 'Unroll'],
  ['trapdoor', 'Lock', 'Unlock'],
  ['pet raven', 'Free', 'Cage'],
  ['hourglass', 'Tip', 'Straighten'],
  ['drawbridge', 'Raise', 'Lower'],
  ['velvet curtain', 'Draw', 'Part'],
  ['barrel', 'Plug', 'Unplug'],
  ['enchanted broom', 'Start', 'Stop'],
  ['ghost', 'Scare', 'Soothe'],
  ['spell book', 'Close', 'Read'],
  ['golden goose', 'Chill', 'Warm'],
  ['music box', 'Wind', 'Silence'],
  ['wizard hat', 'Wear', 'Remove'],
  ['chimney', 'Block', 'Clear'],
  ['giant snail', 'Hurry', 'Slow'],
  ['lute', 'Tune', 'Untune'],
  ['treasure chest', 'Bury', 'Dig up'],
];

const dials = [
  'flame',
  'bubble rate',
  'toad volume',
  'wobble',
  'stench',
  'frost valve',
  'thunder jar',
  'goblin wheel',
  'sparkle knob',
  'swamp pump',
  'gravity',
  'unicorn lever',
  'vinegar tap',
  'echo horn',
  'lightning rod',
  'dungeon draft',
  'honey spout',
  'comet gauge',
  'cinnamon mill',
  'troll scale',
];

export const ITEMS: readonly Item[] = [
  ...actions.map((order): Item => ({ kind: 'action', order })),
  ...switches.map(([name, ...verbs]): Item => ({ kind: 'switch', name, verbs })),
  ...dials.map((name): Item => ({ kind: 'dial', name })),
];

/** The values an item can have. An action has only one, which it never leaves. */
export function valuesOf({ kind }: Item): readonly number[] {
  return VALUES[kind];
}
const VALUES: Record<Item['kind'], readonly number[]> = {
  action: [0],
  switch: [0, 1],
  dial: Array.from({ length: DIAL_MAX }, (_, i) => i + 1),
};

/** What to shout so that somebody gives the item this value. */
export function orderFor(item: Item, value: number): string {
  if (item.kind === 'action') return item.order;
  if (item.kind === 'dial') return `Set the ${item.name} to ${value}`;
  return `${item.verbs[value]} the ${item.name}`;
}

export const POTIONS = [
  'Giggle Juice',
  'Essence of Tuesday',
  'Liquid Courage',
  'Invisible Ink Soup',
  'Troll Shampoo',
  'Elixir of Mild Fame',
  'Bottled Thunder',
  'Extract of Royal Sneeze',
  'Dragon Decaf',
  'Tonic of Tiny Hats',
  'Love Potion Number Ten',
  'Syrup of Second Thoughts',
  'Draught of Dramatic Exits',
  'Moonlight Gravy',
  'The Grand Finale',
];
