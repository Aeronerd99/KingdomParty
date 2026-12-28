/** Orders the party must carry out for one potion, for each player. */
export const ORDERS_EACH = 6;
/** A cauldron boils over at this many mishaps, plus one for each player. */
export const SPARE_MISHAPS = 2;
/** Boiling over costs one. The game is lost with the last. */
export const CAULDRONS = 3;

/** How many things each player has on their shelf: one more after every second potion. */
export const shelfSize = (potion: number) => Math.min(6, 3 + Math.floor((potion - 1) / 2));

/** How long an order for the first potion lasts. */
export const PACES = { Relaxed: 16_000, Normal: 12_000, Frantic: 9_000 };
export type Pace = keyof typeof PACES;
const FASTER = 0.88;
const SHORTEST_MS = 4_000;
export const orderMs = (pace: Pace, potion: number) =>
  Math.max(SHORTEST_MS, Math.round(PACES[pace] * FASTER ** (potion - 1)));

/** Time to look over a new shelf. Longer the first time. */
export const readyMs = (potion: number) => (potion === 1 ? 15_000 : 8_000);
