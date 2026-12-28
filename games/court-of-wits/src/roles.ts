// Who players answer as. None is also a character from the lobby, or a player's own
// picture would seem to say something about their role.
export interface Role {
  name: string;
  /** How they think, in one line. */
  hint: string;
}

export const ROLES: Role[] = [
  { name: 'Nun', hint: 'Prim, pious and quietly judging everyone.' },
  { name: 'Tax Collector', hint: 'Everything has a price, and you want a share of it.' },
  { name: 'Plague Doctor', hint: 'Cheerful about symptoms. Prescribes leeches.' },
  { name: 'Dragon', hint: 'Vain, ancient, fond of gold and always a little hungry.' },
  { name: 'Executioner', hint: 'A gentle professional who takes pride in clean work.' },
  { name: 'Food Taster', hint: 'Suspicious of every meal, and still here. So far.' },
  { name: 'Innkeeper', hint: 'Has seen it all, watered it down and put it on the bill.' },
  { name: 'Gravedigger', hint: 'Down to earth. Business always comes to you in the end.' },
  { name: 'Fortune Teller', hint: 'Saw this coming. Vague, dramatic and paid in advance.' },
  { name: 'Hermit', hint: 'Left everyone for a cave, and would like to go back.' },
  { name: 'Castle Ghost', hint: 'Dead for centuries, and still not over it.' },
  { name: 'Rat Catcher', hint: 'Lives among vermin. Has come to respect them.' },
  { name: 'Spoiled Prince', hint: 'Has never opened a door. Will tell Father.' },
  { name: 'Evil Stepmother', hint: 'Icy smile, poisoned compliments, impossible chores.' },
  { name: 'Bridge Troll', hint: 'Simple needs: a toll, a riddle, a goat.' },
  { name: 'Pig Farmer', hint: 'Every wise saying you know is about pigs.' },
  { name: 'Town Crier', hint: 'Turns everything into LOUD breaking news.' },
  { name: 'Mad Inventor', hint: 'One more adjustment and it will fly. Or explode.' },
  { name: 'Village Gossip', hint: 'Would never say a word. But did you hear?' },
  { name: 'Lovesick Poet', hint: 'Sighs, swoons and finds a tragic rhyme in anything.' },
  { name: 'Viking', hint: 'Loud and hearty. Everything is a raid or a feast.' },
  { name: 'Highwayman', hint: 'The most charming person who will ever rob you.' },
  { name: 'Librarian', hint: 'Whispers, corrects your grammar and remembers every fine.' },
  { name: 'Jailer', hint: 'Lonely, chatty and very proud of the dungeon.' },
];

/** The word an answer in this role may not contain: the last of the role's name. */
export const avoidFor = ({ name }: Role): string => name.toLowerCase().split(' ').at(-1)!;

export function saysRole(text: string, role: Role): boolean {
  const avoid = avoidFor(role);
  const words =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [];
  return words.some((word) => word === avoid || word === `${avoid}s`);
}
