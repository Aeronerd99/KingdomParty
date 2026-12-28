// What the rules and the screens both need. Holds no secrets.
export const MAX_LENGTH = 100;
export const POINTS = {
  /** For each judge who likes your answer best and recognizes your role. */
  inCharacter: 3,
  /** For each judge who likes it best without recognizing the role. */
  favorite: 1,
  /** For a judge, for each answer matched to its role. */
  match: 1,
  /** For each judge who recognizes your role when nobody answered against you. */
  unopposed: 2,
};
