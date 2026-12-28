/** Which recording belongs to each name, as pack.css has the pictures. A name without one is silent. */
import music from '../assets/sounds/music.json' with { type: 'json' };

/** The music of each scene. */
const MUSIC: Record<string, keyof typeof music.loops> = {
  'kingdom-day': 'market-day',
  'kingdom-night': 'bards-tale',
  'kingdom-winter': 'bards-tale',
  'castle-hall': 'kings-feast',
  'castle-gate': 'kings-feast',
  'castle-garden': 'minstrel-dance',
  treasury: 'bards-tale',
  'day-village': 'rejoicing',
  'night-village': 'spooky-enchantment',
  tavern: 'old-tower-inn',
  dungeon: 'lonely-witch',
  'forest-camp': 'minstrel-dance',
};
const urlOf = (file: string): string =>
  new URL(`../assets/sounds/${file}.mp3`, import.meta.url).href;

export interface Music {
  url: string;
  /** The part to repeat, in seconds. What is around it lets the jump back fall anywhere near. */
  start: number;
  end: number;
}
export function musicOf(scene: string): Music | null {
  const name = MUSIC[scene];
  if (!name) return null;
  return { url: urlOf(name), start: music.margin, end: music.margin + music.loops[name] };
}

const SOUNDS = [
  'travel',
  'phase',
  'reveal',
  'celebrate',
  'defeat',
  'tick',
  'join',
  'success',
  'mistake',
];
export const soundOf = (name: string): string | null =>
  SOUNDS.includes(name) ? urlOf(name) : null;
