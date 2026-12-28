import { useLayoutEffect, useRef } from 'react';
import { useRoom } from './device.ts';

/** In pixels of art. Whoever is new passes this far behind the others. */
const BEHIND = 26;
const SPEED_PER_SECOND = 100;
/** Two people who join at once come through one after the other. */
const APART_MS = 500;

/**
 * Lets whoever joins walk into the line-up on the shared screen, from the place that the scene
 * names with --gate, while the others make room. Everyone already here when the page opens just
 * stands there. Draws nothing itself.
 */
export function Arrivals() {
  const { players } = useRoom().state.party;
  /** Where everyone stood last time. Null until the page has been seen once. */
  const places = useRef<Map<HTMLElement, number> | null>(null);
  const nextAt = useRef(0);

  useLayoutEffect(() => {
    const before = places.current;
    const now = standing();
    places.current = now;
    if (!before || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [person, left] of now) {
      const was = before.get(person);
      if (was === undefined) {
        const start = Math.max(performance.now(), nextAt.current);
        nextAt.current = start + APART_MS;
        walkIn(person, start - performance.now());
      } else if (was !== left) {
        makeRoom(person, was - left);
      }
    }
  }, [players]);
  useLayoutEffect(() => {
    const measure = () => {
      places.current = standing();
    };
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return null;
}

/** Everyone in the line-up, and how far from the left they stand once they have arrived. */
function standing(): Map<HTMLElement, number> {
  const people = document.querySelectorAll<HTMLElement>('.lobby .kp-lineup > li');
  return new Map(Array.from(people, (person) => [person, person.offsetLeft]));
}

type Point = [x: number, y: number];
const at = ([x, y]: Point) => `translate(${x}px, ${y}px)`;
const sceneNumber = (name: string) =>
  Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));

function walkIn(person: HTMLElement, delay: number): void {
  const sprite = person.querySelector<HTMLElement>('.kp-sprite');
  const [zoom, gate] = [sceneNumber('--zoom'), sceneNumber('--gate')];
  if (!sprite || !(zoom > 0) || !(gate > 0)) return;
  const { left, width, bottom } = sprite.getBoundingClientRect();
  const x = Math.round(document.documentElement.clientWidth / 2 - (left + width / 2));
  const lane = -BEHIND * zoom;
  const start = Math.min(window.innerHeight - gate * zoom - bottom, lane);
  void walk(person, sprite, zoom, delay, [
    [x, start],
    [x, lane],
    [0, lane],
    [0, 0],
  ]);
}

/** Goes from point to point, facing the way it goes, and stands still at the last. */
async function walk(
  person: HTMLElement,
  sprite: HTMLElement,
  zoom: number,
  delay: number,
  points: Point[],
): Promise<void> {
  person.classList.add('arriving');
  try {
    // Out of sight until it is this one's turn.
    await person.animate({ opacity: [0, 0] }, delay).finished;
    for (const [i, to] of points.entries()) {
      const from = points[i - 1];
      if (!from) continue;
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      const steps = Math.round(Math.hypot(dx, dy) / zoom);
      if (steps === 0) continue;
      face(sprite, dx);
      const duration = (steps / SPEED_PER_SECOND) * 1000;
      // One pixel of art at a time, like the scene it walks through.
      const easing = `steps(${steps})`;
      await person.animate({ transform: [at(from), at(to)] }, { duration, easing }).finished;
    }
  } catch {
    // They left before they arrived.
  } finally {
    person.classList.remove('arriving');
    sprite.classList.remove('kp-walk', 'kp-right', 'kp-left');
  }
}

function face(sprite: HTMLElement, dx: number): void {
  sprite.classList.add('kp-walk');
  sprite.classList.toggle('kp-right', dx > 0);
  sprite.classList.toggle('kp-left', dx < 0);
}

/** A step aside. It adds to a walk still under way, which then ends in the new place. */
function makeRoom(person: HTMLElement, from: number): void {
  const sprite = person.querySelector<HTMLElement>('.kp-sprite');
  const arriving = person.classList.contains('arriving');
  if (sprite && !arriving) face(sprite, -from);
  const aside = person.animate(
    { transform: [at([from, 0]), at([0, 0])] },
    { duration: 450, composite: 'add' },
  );
  const stop = () => {
    if (!person.classList.contains('arriving')) {
      sprite?.classList.remove('kp-walk', 'kp-right', 'kp-left');
    }
  };
  aside.finished.then(stop, stop);
}
