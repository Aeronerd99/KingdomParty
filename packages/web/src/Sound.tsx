import { Button } from '@kingdom-party/ui';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useRoom } from './device.ts';
import { openSound, playSound, setSound, soundState, subscribeSound } from './sound.ts';

/**
 * Lets the people in the room pick the device that plays music and sounds. Offered on shared
 * screens and the lead’s phone, and off at first, because browsers insist on a tap.
 */
export function Sound() {
  const { on, waiting, music, effects } = useSyncExternalStore(subscribeSound, soundState);
  useEffect(openSound, []);
  useArrivals();
  if (!on || waiting) {
    return (
      <section className="sound" aria-label="Sound">
        <Button look={waiting ? 'main' : 'plain'} onClick={() => setSound({ on: true })}>
          {waiting ? 'Turn the sound back on' : 'Play sound on this device'}
        </Button>
      </section>
    );
  }
  return (
    <section className="sound" aria-label="Sound">
      <details>
        <summary>Sound</summary>
        <Volume label="Music" value={music} onChange={(value) => setSound({ music: value })} />
        <Volume
          label="Effects"
          value={effects}
          onChange={(value) => {
            setSound({ effects: value });
            playSound('success');
          }}
        />
        <Button onClick={() => setSound({ on: false })}>Turn the sound off</Button>
      </details>
    </section>
  );
}

interface VolumeProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
}
function Volume({ label, value, onChange }: VolumeProps) {
  return (
    <label className="volume">
      {label}
      <input
        type="range"
        min={0}
        max={100}
        step={10}
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </label>
  );
}

/** Somebody has come in. */
function useArrivals(): void {
  const { length } = useRoom().state.party.players;
  const last = useRef(length);
  useEffect(() => {
    if (length > last.current) playSound('join');
    last.current = length;
  }, [length]);
}
