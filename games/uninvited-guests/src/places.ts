// Where a feast can be, and who might be there. Places come in pairs that are easily mistaken
// for each other: the Lost Guest is told of the other one. No guest is also a character from
// the lobby, or a player's own picture would seem to say something.
export interface Place {
  name: string;
  guests: string[];
}

const PAIRS: [Place, Place][] = [
  [
    {
      name: 'The Monastery',
      guests: [
        'the abbot who snores',
        'a novice hiding from chores',
        'the keeper of the bees',
        'the scribe with cramped hands',
        'the cellar master, a little tipsy',
      ],
    },
    {
      name: 'The Cathedral',
      guests: [
        'the bishop with the tallest hat',
        'the bell ringer, slightly deaf',
        'a choir singer who lost their voice',
        'the stonecutter who is still not finished',
        'the seller of holy relics',
      ],
    },
  ],
  [
    {
      name: 'The Dungeon',
      guests: [
        'the jailer who lost the keys',
        'a prisoner who likes it here',
        'the executioner on a day off',
        'the one who feeds the rats',
        'a visitor who took a wrong turn',
      ],
    },
    {
      name: 'The Haunted Crypt',
      guests: [
        'a ghost who hates noise',
        'the gravedigger',
        'a grave robber, politely dressed',
        'the last of an old noble family',
        'a skeleton with stage fright',
      ],
    },
  ],
  [
    {
      name: 'The Pirate Ship',
      guests: [
        'the captain with a borrowed parrot',
        'the lookout who is afraid of heights',
        'the cook with one recipe',
        'a stowaway',
        'a hostage enjoying the trip',
      ],
    },
    {
      name: 'The Viking Longship',
      guests: [
        'the chieftain with a braided beard',
        'the rower who sits at the back',
        'the drummer who sets the pace',
        'a shield-maiden on her first raid',
        'the poet who sings of every battle',
      ],
    },
  ],
  [
    {
      name: 'The Throne Room',
      guests: [
        'the queen, already bored',
        'the adviser who whispers',
        'an ambassador with a strange gift',
        'the guard who may not laugh',
        'the painter of royal portraits',
      ],
    },
    {
      name: 'The Courthouse',
      guests: [
        'the judge with a cold',
        'a witness who saw nothing',
        'the accused, and it was only one goose',
        'the clerk who writes everything down',
        'a lawyer paid by the word',
      ],
    },
  ],
  [
    {
      name: 'The Village Tavern',
      guests: [
        'the landlord who waters the ale',
        'a regular with their own chair',
        'the one who always starts the fight',
        'a card player on a losing streak',
        'the server who hears every secret',
      ],
    },
    {
      name: 'The Royal Kitchens',
      guests: [
        'the head cook with a temper',
        'the one who turns the spit',
        'the pastry maker with a secret',
        'the dishwasher who dreams of more',
        'the hunter who brought the boar',
      ],
    },
  ],
  [
    {
      name: 'The Dragon’s Cave',
      guests: [
        'the dragon, on best behavior',
        'a princess who does not need rescuing',
        'the one who counts the gold',
        'a hero who came to fight and stayed for dinner',
        'the egg sitter',
      ],
    },
    {
      name: 'The Dwarven Mine',
      guests: [
        'the foreman with a singed beard',
        'the one who carries the lantern',
        'the cart driver with no brakes',
        'a gem cutter with shaky hands',
        'the canary’s best friend',
      ],
    },
  ],
  [
    {
      name: 'The Enchanted Forest',
      guests: [
        'the fairy who grants small wishes',
        'a talking fox',
        'the witch from the crooked cottage',
        'a prince who is still partly frog',
        'a tree spirit with a grudge',
      ],
    },
    {
      name: 'The Royal Hunt',
      guests: [
        'the duke who never hits anything',
        'the keeper of the hounds',
        'the falconer with a scratched arm',
        'the horn blower',
        'a poacher pretending to help',
      ],
    },
  ],
  [
    {
      name: 'The Wizard’s Tower',
      guests: [
        'the wizard who forgets the words',
        'an apprentice on their first day',
        'the talking cat',
        'a broom with opinions',
        'the neighbor who came to complain',
      ],
    },
    {
      name: 'The Alchemist’s Workshop',
      guests: [
        'the experimenter with no eyebrows',
        'the assistant who tastes everything',
        'an investor who wants the gold now',
        'the glassblower',
        'the leech supplier',
      ],
    },
  ],
  [
    {
      name: 'The Jousting Tournament',
      guests: [
        'the champion with a sore back',
        'the one who polishes the armor',
        'a noble dropping handkerchiefs',
        'the bookmaker',
        'the bone setter, very busy today',
      ],
    },
    {
      name: 'The Village Fair',
      guests: [
        'the pie-eating champion',
        'the puppeteer',
        'the owner of the biggest turnip',
        'the juggler who dropped one',
        'the one who guards the greased pig',
      ],
    },
  ],
  [
    {
      name: 'The Market Square',
      guests: [
        'the fishmonger with the loud voice',
        'the potter whose jugs all leak',
        'a customer who only haggles',
        'the inspector of weights',
        'the seller of slightly used shoes',
      ],
    },
    {
      name: 'The Harbor',
      guests: [
        'the harbor master with a long list',
        'the net mender',
        'a passenger who missed the boat',
        'the smuggler nobody mentions',
        'the lighthouse keeper on a rare visit',
      ],
    },
  ],
  [
    {
      name: 'The Royal Stables',
      guests: [
        'the stable master who trusts only horses',
        'the one with the shovel',
        'the saddle maker',
        'the carriage driver, always late',
        'a rider who fell off this morning',
      ],
    },
    {
      name: 'The Pig Farm',
      guests: [
        'the farmer who names every pig',
        'the farmer’s disappointed heir',
        'a sausage maker, unwelcome',
        'the swineherd with a flute',
        'the neighbor with the better pigs',
      ],
    },
  ],
  [
    {
      name: 'The Plague Hospital',
      guests: [
        'the doctor in the beak mask',
        'a patient who feels fine',
        'the leech collector',
        'the nurse who has seen worse',
        'the one who paints crosses on doors',
      ],
    },
    {
      name: 'The Bathhouse',
      guests: [
        'the attendant with too few towels',
        'a baron who comes once a year',
        'the one who heats the water',
        'the barber who also pulls teeth',
        'a bather who cannot find their clothes',
      ],
    },
  ],
];

/** The two of a pair follow each other. */
export const PLACES: Place[] = PAIRS.flat();
export const PAIR_COUNT = PAIRS.length;
/** The place that is easily mistaken for this one. */
export const twinOf = (place: number): number => (place % 2 === 0 ? place + 1 : place - 1);

/** Guests who could turn up anywhere. An intruder is always one of them, and never the only one. */
export const WANDERERS: string[] = [
  'a pilgrim with sore feet',
  'a minstrel who knows three songs',
  'the tax collector',
  'a distant royal cousin',
  'the rat catcher',
  'a fortune teller with bad news',
  'the food taster, still alive',
  'a retired hero with long stories',
  'the village gossip',
  'a messenger who forgot the message',
  'a runaway bride',
  'an inspector of chimneys',
  'a matchmaker looking for work',
  'a noble in a very bad disguise',
];
