import type { Cue } from '@kingdom-party/sdk';
import { Button } from '@kingdom-party/ui';
import { useEffect, useRef, useState } from 'react';
import { simulatedPhone, storage } from './device.ts';
import { duckMusic } from './sound.ts';

const KEY = `kp-voice-${simulatedPhone ?? ''}`;
/** Lasts until the page closes. A reloaded page may not speak before it is tapped again. */
let speaking = false;
/** Kept here because some browsers fall silent once an utterance is cleaned up. */
let queue: SpeechSynthesisUtterance[] = [];

function hush(): void {
  queue = [];
  duckMusic(false);
  window.speechSynthesis?.cancel();
}

/** Says this after whatever is still being said. */
function speak(text: string, onFail: () => void): void {
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en';
  utterance.onend = () => {
    if (utterance === queue.at(-1)) duckMusic(false);
  };
  utterance.onerror = ({ error }) => {
    // Being cut off by the next step, or by the off button, is not a failure.
    if (error !== 'canceled' && error !== 'interrupted') onFail();
  };
  queue.push(utterance);
  duckMusic(true);
  speechSynthesis.speak(utterance);
}

/**
 * Turns this device into the voice of games that narrate. The people in the room pick
 * the device, and browsers insist on a tap before a page may speak.
 */
export function Voice({ cues }: { cues: readonly Cue[] }) {
  const [on, setOn] = useState(speaking);
  const [failed, setFailed] = useState(false);
  const lines = cues.filter((cue) => cue.kind === 'narration');
  /** The lines of the view now on screen that have been handed to the voice. */
  const spoken = useRef<string[]>([]);

  const fail = () => {
    hush();
    speaking = false;
    setOn(false);
    setFailed(true);
  };
  const sayAll = () => {
    hush();
    spoken.current = lines.map(({ id }) => id);
    for (const { text } of lines) speak(text, fail);
  };
  useEffect(() => {
    if (!on || lines.length === 0) return;
    const fresh = lines.filter(({ id }) => !spoken.current.includes(id));
    if (fresh.length === lines.length) return sayAll();
    // More was added to what is being said, so it waits its turn.
    spoken.current = lines.map(({ id }) => id);
    for (const { text } of fresh) speak(text, fail);
  });
  // Leaving the game must not leave a voice behind.
  useEffect(() => hush, []);

  if (lines.length === 0) return null;
  if (!('speechSynthesis' in window)) {
    return <p>This browser cannot read aloud. Use another device as the voice.</p>;
  }
  const toggle = () => {
    speaking = !on;
    setOn(speaking);
    setFailed(false);
    storage.set(KEY, speaking ? 'on' : 'off');
    // Straight away, because the tap is what allows it.
    if (speaking) sayAll();
    else hush();
  };
  // The voice was here before the page was reloaded, so people are waiting for it.
  const lost = !on && storage.get(KEY) === 'on';
  return (
    <section className="controls" aria-label="Voice">
      <Button look={lost ? 'main' : 'plain'} onClick={toggle}>
        {on ? 'Stop the voice' : lost ? 'Turn the voice back on' : 'Read aloud on this device'}
      </Button>
      {on && <Button onClick={sayAll}>Say it again</Button>}
      {failed && <p role="alert">This device could not read aloud. Try another one.</p>}
    </section>
  );
}
