// What the rules and the screens both need. Holds no secrets.
export const POINTS = {
  /** For a vote against an uninvited guest, or for trusting everyone when all were invited. */
  rightVote: 2,
  /** For each invited guest, if the table as a whole got it right. */
  rightTable: 1,
  /** For an uninvited guest who was not thrown out. */
  escape: 4,
  /** For an uninvited guest who was, but could name the place. */
  namedPlace: 2,
  /** For the Fool, if thrown out. */
  foolThrown: 4,
};
/** The fewest players for the option with two intruders. */
export const TWO_INTRUDERS_FROM = 7;
