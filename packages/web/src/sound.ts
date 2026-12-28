import { musicOf, soundOf, type Music } from '@kingdom-party/ui/sounds';
import { storage } from './device.ts';

/** By page, since a host page and a display in one browser should not both play. */
const KEY = `kp-sound-${location.pathname}`;
const FADE_SECONDS = 1;
/** How much of the music is left while something is being said. */
const DUCKED = 0.25;
/** A sound this long takes the place of the music. */
const LONG_SECONDS = 5;

export interface SoundState {
  /** Whether people chose this device to play sound. */
  on: boolean;
  /** Chosen, but the browser wants a tap first, as after a reload. */
  waiting: boolean;
  /** From 0 to 100. */
  music: number;
  effects: number;
}

function recall(): SoundState {
  const start: SoundState = { on: false, waiting: false, music: 50, effects: 70 };
  try {
    const { on, music, effects } = JSON.parse(storage.get(KEY) ?? '{}') as Partial<SoundState>;
    if (typeof music === 'number') start.music = music;
    if (typeof effects === 'number') start.effects = effects;
    return { ...start, on: on === true, waiting: on === true };
  } catch {
    return start;
  }
}

let state = recall();
const listeners = new Set<() => void>();
export const soundState = () => state;
export function subscribeSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function update(change: Partial<SoundState>): void {
  state = { ...state, ...change };
  const { on, music, effects } = state;
  storage.set(KEY, JSON.stringify({ on, music, effects }));
  for (const listener of listeners) listener();
}

interface Mixer {
  context: AudioContext;
  music: GainNode;
  /** Lowers the music for the voice, whatever its volume. */
  duck: GainNode;
  effects: GainNode;
}
let mixer: Mixer | null = null;
/** Whether the control is on the page. A phone that is no longer the lead’s falls silent. */
let present = false;
let ducked = false;
let playing: { url: string; stop: () => void } | null = null;

/** Hearing is not linear: half way should sound half as loud. */
const gainOf = (volume: number) => (volume / 100) ** 2;

function openMixer(): Mixer {
  const context = new AudioContext();
  const [music, duck, effects] = [context.createGain(), context.createGain(), context.createGain()];
  music.connect(duck).connect(context.destination);
  effects.connect(context.destination);
  duck.gain.value = ducked ? DUCKED : 1;
  context.onstatechange = () => update({ waiting: state.on && context.state !== 'running' });
  return { context, music, duck, effects };
}

/** Brings what is heard in line with what was chosen. */
function apply(): void {
  if (!state.on || !present) {
    playing?.stop();
    playing = null;
    void mixer?.context.suspend();
    return;
  }
  mixer ??= openMixer();
  mixer.music.gain.value = gainOf(state.music);
  mixer.effects.gain.value = gainOf(state.effects);
  // Refused or left waiting until a tap. The state change above tells the page.
  mixer.context.resume().catch(() => undefined);
  playMusic(mixer);
}

const loaded = new Map<string, Promise<AudioBuffer>>();
async function load({ context }: Mixer, url: string): Promise<AudioBuffer> {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(`${url}: ${reply.status}`);
  return context.decodeAudioData(await reply.arrayBuffer());
}

function playMusic(mixer: Mixer): void {
  const wanted = musicOf(document.documentElement.dataset.scene ?? '');
  if (playing?.url === wanted?.url) return;
  playing?.stop();
  playing = wanted && { url: wanted.url, stop: startLoop(mixer, wanted) };
}

/** Fades a loop in once it has arrived. Returns how to fade it out again. */
function startLoop(mixer: Mixer, { url, start, end }: Music): () => void {
  const { context } = mixer;
  const gain = context.createGain();
  gain.gain.value = 0;
  gain.connect(mixer.music);
  let source: AudioBufferSourceNode | null = null;
  let stopped = false;
  const fadeTo = (volume: number) => {
    const now = context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(volume, now + FADE_SECONDS);
  };
  load(mixer, url)
    .then((buffer) => {
      if (stopped) return;
      source = context.createBufferSource();
      Object.assign(source, { buffer, loop: true, loopStart: start, loopEnd: end });
      source.connect(gain);
      fadeTo(1);
      source.start(0, start);
    })
    .catch(() => {
      // Silence, until the scene changes or the sound is switched on again.
      if (playing?.url === url) playing = null;
    });
  return () => {
    stopped = true;
    if (!source) return;
    fadeTo(0);
    source.stop(context.currentTime + FADE_SECONDS);
  };
}

/** Plays a sound by name, if this device was chosen. One without a recording is silent. */
export function playSound(name: string): void {
  const url = soundOf(name);
  const player = mixer;
  if (!url || !player || !state.on || !present || player.context.state !== 'running') return;
  let buffer = loaded.get(url);
  if (!buffer) {
    buffer = load(player, url);
    buffer.catch(() => loaded.delete(url));
    loaded.set(url, buffer);
  }
  buffer.then(
    (ready) => {
      const source = player.context.createBufferSource();
      source.buffer = ready;
      source.connect(player.effects);
      source.start();
      if (ready.duration < LONG_SECONDS) return;
      // A tune of its own, which would clash with the music.
      player.duck.gain.setTargetAtTime(0, player.context.currentTime, 0.1);
      source.onended = () => duckMusic(ducked);
    },
    () => undefined,
  );
}

/** Lowers the music while this device speaks. */
export function duckMusic(on: boolean): void {
  ducked = on;
  mixer?.duck.gain.setTargetAtTime(on ? DUCKED : 1, mixer.context.currentTime, 0.15);
}

/** Call this from a tap, which is what allows a page to make a sound. */
export function setSound(change: Partial<Pick<SoundState, 'on' | 'music' | 'effects'>>): void {
  update({ ...change, ...(change.on === false && { waiting: false }) });
  apply();
}

/** Makes this page a player of sound, if it is chosen. Returns how to stop. */
export function openSound(): () => void {
  present = true;
  apply();
  const scenes = new MutationObserver(apply);
  scenes.observe(document.documentElement, { attributeFilter: ['data-scene'] });
  // After a reload, any tap will do. So will coming back to a phone that was locked.
  const retry = () => state.waiting && apply();
  const tick = () => playSound('tick');
  window.addEventListener('kp-tick', tick);
  document.addEventListener('pointerup', retry);
  document.addEventListener('keydown', retry);
  document.addEventListener('visibilitychange', retry);
  return () => {
    present = false;
    scenes.disconnect();
    window.removeEventListener('kp-tick', tick);
    document.removeEventListener('pointerup', retry);
    document.removeEventListener('keydown', retry);
    document.removeEventListener('visibilitychange', retry);
    apply();
  };
}
