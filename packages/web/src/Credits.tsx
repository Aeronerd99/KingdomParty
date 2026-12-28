import { useState } from 'react';
import { gameName, useRoom } from './device.ts';

/** Who made the art, music and sounds. Its licenses ask for this to be easy to find in the app. */
export function Credits() {
  const { games } = useRoom().library;
  const [text, setText] = useState<string | null>(null);
  const load = async () => {
    const [{ default: art }, { default: sounds }] = await Promise.all([
      import('@kingdom-party/ui/CREDITS.md?raw'),
      import('@kingdom-party/ui/sounds/CREDITS.md?raw'),
    ]);
    const own = await Promise.all(
      games.map(({ id, client }) => gameCredits(gameName(games, id), client)),
    );
    setText([art, sounds, ...own].filter(Boolean).join('\n\n'));
  };
  return (
    <details onToggle={(event) => event.currentTarget.open && text === null && void load()}>
      <summary>Art and sound credits</summary>
      <pre className="credits">{text ?? 'Loading…'}</pre>
    </details>
  );
}

/** A game may have a CREDITS.md in its assets. */
async function gameCredits(name: string, client: string | null): Promise<string> {
  if (!client) return '';
  try {
    const reply = await fetch(client.replace(/client\.js$/, 'assets/CREDITS.md'));
    return reply.ok ? `${name}\n\n${await reply.text()}` : '';
  } catch {
    return `${name}: the credits did not load.`;
  }
}
