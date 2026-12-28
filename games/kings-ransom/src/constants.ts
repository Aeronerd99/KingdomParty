// What the rules and the screens both need. Holds no secrets.
/** Gold that everyone starts with. */
export const START = 20;
/** Everyone pays this into the pot for each question. Whoever writes the winning guess gets it. */
export const ANTE = 2;
/** Nobody starts a question with less: the king makes up the rest, so that nobody is out. */
export const FLOOR = 5;
/** The most gold that a player may bet on one question, on this many banners. */
export const MOST_BET = 10;
export const MOST_BANNERS = 2;
/** For a Forger, if most of the others' gold is on wrong banners. That is common, so it is little. */
export const FORGED = 5;
/** What "lower than all of these" pays for each gold bet, besides the bet itself. */
export const LOW_ODDS = 6;
/** The fewest players for the option with a Forger. */
export const FORGER_FROM = 5;
/** Fewer answers than this about the table would give somebody's number away. */
export const FEWEST_NUMBERS = 3;
export const HIGHEST_GUESS = 999_999_999;

/** Years have no comma. */
export const inWords = (value: number, year = false) =>
  year ? String(value) : value.toLocaleString('en-US');
